import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import { call, loginAs, makeTestApp, seedUser } from './helpers';

// 08/12/2026 é terça-feira.
const DAY = '2026-12-08';

let app: FastifyInstance;
let db: Db;
let admin: string;
let julya: string;
let semCaixa: string;
let appointmentId: string;

beforeEach(async () => {
  ({ app, db } = await makeTestApp());
  await seedUser(db, { name: 'Loren', email: 'loren@browtique.test', role: 'admin' });
  await seedUser(db, { name: 'Julya', email: 'julya@browtique.test', screens: ['financeiro', 'agenda'] });
  await seedUser(db, { name: 'Raissa', email: 'raissa@browtique.test', screens: ['agenda'] });
  admin = await loginAs(app, 'loren@browtique.test');
  julya = await loginAs(app, 'julya@browtique.test');
  semCaixa = await loginAs(app, 'raissa@browtique.test');

  const design = (await call(app, 'POST', '/api/services', admin, { name: 'Design', durationMin: 40, priceCents: 6500 })).json();
  const yara = (await call(app, 'POST', '/api/professionals', admin, { name: 'Yara', serviceIds: [design.id] })).json();
  await call(app, 'PUT', '/api/hours/studio', admin, [{ weekday: 2, start: '09:00', end: '19:00' }]);
  await call(app, 'PUT', `/api/professionals/${yara.id}/hours`, admin, [{ weekday: 2, start: '09:00', end: '18:00' }]);
  const ana = (
    await call(app, 'POST', '/api/clients', admin, { name: 'Ana', phone: '32991181088', birthDate: '1990-05-10' })
  ).json();
  appointmentId = (
    await call(app, 'POST', '/api/appointments', admin, {
      clientId: ana.id,
      professionalId: yara.id,
      serviceId: design.id,
      date: DAY,
      time: '10:00',
    })
  ).json().id;
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const pay = (cookie: string, body: Record<string, unknown>) => call(app, 'POST', '/api/finance/payments', cookie, body);
const spend = (cookie: string, body: Record<string, unknown>) => call(app, 'POST', '/api/finance/expenses', cookie, body);
const summary = (cookie: string, from = DAY, to = DAY) =>
  call(app, 'GET', `/api/finance/summary?from=${from}&to=${to}`, cookie);

describe('recebimentos', () => {
  it('recebe por um atendimento e o atendimento mostra o total pago', async () => {
    const res = await pay(julya, { appointmentId, amountCents: 4000, method: 'pix', date: DAY });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      amountCents: 4000,
      method: 'pix',
      description: 'Design',
      client: { name: 'Ana' },
      appointment: { start: '10:00', service: 'Design', professional: 'Yara' },
    });
    await pay(julya, { appointmentId, amountCents: 2500, method: 'dinheiro', date: DAY });

    const agenda = await call(app, 'GET', `/api/appointments?from=${DAY}&to=${DAY}`, julya);
    expect(agenda.json()[0]).toMatchObject({ priceCents: 6500, paidCents: 6500 });
  });

  it('não recebe por atendimento cancelado', async () => {
    await call(app, 'PATCH', `/api/appointments/${appointmentId}`, admin, { status: 'cancelado' });
    const res = await pay(julya, { appointmentId, amountCents: 6500, method: 'pix', date: DAY });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toBe('Não dá para receber por um atendimento cancelado.');
  });

  it('recebimento avulso precisa de descrição', async () => {
    const res = await pay(julya, { amountCents: 9000, method: 'credito', date: DAY, description: 'Sérum de sobrancelha' });
    expect(res.json()).toMatchObject({ description: 'Sérum de sobrancelha', client: null, appointment: null });
  });
});

describe('resumo do caixa', () => {
  it('soma entradas, saídas, saldo e formas de pagamento no período', async () => {
    await pay(julya, { appointmentId, amountCents: 6500, method: 'pix', date: DAY });
    await pay(julya, { amountCents: 3000, method: 'dinheiro', date: DAY, description: 'Henna avulsa' });
    await pay(julya, { amountCents: 1000, method: 'pix', date: '2026-12-09', description: 'Outro dia' });
    await spend(julya, { description: 'Linha e pinças', category: 'produtos', amountCents: 2000, method: 'debito', date: DAY });

    const res = await summary(julya);
    expect(res.json()).toMatchObject({
      from: DAY,
      to: DAY,
      incomeCents: 9500,
      expenseCents: 2000,
      balanceCents: 7500,
      incomeByMethod: { pix: 6500, dinheiro: 3000, debito: 0, credito: 0 },
    });
    expect(res.json().payments).toHaveLength(2);
    expect(res.json().expenses[0]).toMatchObject({ category: 'produtos', description: 'Linha e pinças' });

    const mes = await summary(julya, '2026-12-01', '2026-12-31');
    expect(mes.json().incomeCents).toBe(10500);
  });

  it('limita o período a 92 dias', async () => {
    const res = await summary(julya, '2026-01-01', '2026-12-31');
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toBe('Período máximo de 92 dias.');
  });
});

describe('comissões', () => {
  async function setup() {
    const lamination = (
      await call(app, 'POST', '/api/services', admin, {
        name: 'Brow lamination',
        durationMin: 60,
        priceCents: 12000,
        commissionPct: 40,
      })
    ).json();
    const pros = (await call(app, 'GET', '/api/professionals', admin)).json();
    const yara = pros.find((p: { name: string }) => p.name === 'Yara');
    await call(app, 'PATCH', `/api/professionals/${yara.id}`, admin, {
      serviceIds: [...yara.serviceIds, lamination.id],
    });
    const loren = (
      await call(app, 'POST', '/api/professionals', admin, {
        name: 'Loren',
        serviceIds: [lamination.id],
        earnsCommission: false,
      })
    ).json();
    await call(app, 'PUT', `/api/professionals/${loren.id}/hours`, admin, [{ weekday: 2, start: '09:00', end: '18:00' }]);
    const clientId = (await call(app, 'GET', '/api/clients', admin)).json().items[0].id;
    const book = async (professionalId: string, serviceId: string, time: string) =>
      (
        await call(app, 'POST', '/api/appointments', admin, { clientId, professionalId, serviceId, date: DAY, time })
      ).json().id as string;
    return { lamination, yara, loren, book };
  }

  it('calcula por profissional com a % do serviço e ignora quem não recebe comissão', async () => {
    const { lamination, yara, loren, book } = await setup();
    const yaraLamination = await book(yara.id, lamination.id, '14:00');
    const lorenLamination = await book(loren.id, lamination.id, '14:00');

    await pay(julya, { appointmentId, amountCents: 6500, method: 'pix', date: DAY });
    await pay(julya, { appointmentId: yaraLamination, amountCents: 12000, method: 'credito', date: DAY });
    await pay(julya, { appointmentId: lorenLamination, amountCents: 12000, method: 'pix', date: DAY });
    await pay(julya, { amountCents: 9000, method: 'pix', date: DAY, description: 'Sérum' });

    const res = await call(app, 'GET', `/api/finance/commissions?from=${DAY}&to=${DAY}`, julya);
    expect(res.statusCode).toBe(200);
    expect(res.json().totalCommissionCents).toBe(3250 + 4800);
    expect(res.json().rows).toHaveLength(1);
    expect(res.json().rows[0]).toMatchObject({
      professional: { name: 'Yara' },
      receivedCents: 18500,
      commissionCents: 8050,
    });
    expect(res.json().rows[0].items.map((i: { service: string; pct: number }) => [i.service, i.pct])).toEqual([
      ['Design', 50],
      ['Brow lamination', 40],
    ]);
  });

  it('mudar a % depois não altera o que já foi pago', async () => {
    await pay(julya, { appointmentId, amountCents: 6500, method: 'pix', date: DAY });
    const design = (await call(app, 'GET', '/api/services', admin)).json()[0];
    await call(app, 'PATCH', `/api/services/${design.id}`, admin, { commissionPct: 30 });
    const res = await call(app, 'GET', `/api/finance/commissions?from=${DAY}&to=${DAY}`, julya);
    expect(res.json().rows[0].commissionCents).toBe(3250);
  });

  it('exige a tela Caixa', async () => {
    expect((await call(app, 'GET', `/api/finance/commissions?from=${DAY}&to=${DAY}`, semCaixa)).statusCode).toBe(403);
  });
});

describe('acerto do mês', () => {
  const FROM = '2026-12-01';
  const TO = '2026-12-31';
  const report = () => call(app, 'GET', `/api/finance/commissions?from=${FROM}&to=${TO}`, julya);

  it('lança o repasse como despesa, não deixa lançar duas vezes e lança só a diferença depois', async () => {
    await pay(julya, { appointmentId, amountCents: 4000, method: 'pix', date: DAY });
    const yaraId = (await report()).json().rows[0].professional.id;
    const payout = (body: Record<string, unknown> = {}) =>
      call(app, 'POST', '/api/finance/payouts', admin, {
        professionalId: yaraId,
        from: FROM,
        to: TO,
        method: 'pix',
        date: '2026-12-31',
        ...body,
      });

    const first = await payout();
    expect(first.statusCode).toBe(201);
    expect(first.json()).toMatchObject({ category: 'pessoal', amountCents: 2000, description: 'Repasse Yara · 01/12 a 31/12' });
    expect((await report()).json().rows[0]).toMatchObject({ commissionCents: 2000, settledCents: 2000 });

    const again = await payout();
    expect(again.statusCode).toBe(400);
    expect(again.json().message).toBe('Nada a repassar para Yara neste período.');

    // Pagamento depois do acerto: lança só a diferença.
    await pay(julya, { appointmentId, amountCents: 2500, method: 'dinheiro', date: DAY });
    expect((await payout()).json().amountCents).toBe(1250);

    const caixa = (await summary(julya, FROM, TO)).json();
    expect(caixa.expenseCents).toBe(3250);
  });

  it('apagar a despesa do repasse desfaz o acerto', async () => {
    await pay(julya, { appointmentId, amountCents: 6500, method: 'pix', date: DAY });
    const yaraId = (await report()).json().rows[0].professional.id;
    const expense = (
      await call(app, 'POST', '/api/finance/payouts', admin, { professionalId: yaraId, from: FROM, to: TO, method: 'pix', date: TO })
    ).json();
    await call(app, 'DELETE', `/api/finance/expenses/${expense.id}`, admin);
    expect((await report()).json().rows[0].settledCents).toBe(0);
  });

  it('só a admin faz o acerto', async () => {
    const res = await call(app, 'POST', '/api/finance/payouts', julya, {
      professionalId: '3f1c2a4e-8b6d-4c2a-9f1e-2b3c4d5e6f70',
      from: FROM,
      to: TO,
      method: 'pix',
      date: TO,
    });
    expect(res.statusCode).toBe(403);
  });
});

describe('permissões e exclusão', () => {
  it('exige a tela Caixa', async () => {
    expect((await summary(semCaixa)).statusCode).toBe(403);
    expect((await pay(semCaixa, { amountCents: 100, method: 'pix', date: DAY, description: 'teste' })).statusCode).toBe(403);
  });

  it('só a admin exclui lançamentos, e fica na auditoria', async () => {
    const p = (await pay(julya, { amountCents: 100, method: 'pix', date: DAY, description: 'Errado' })).json();
    const e = (await spend(julya, { description: 'Errada', category: 'outros', amountCents: 100, method: 'pix', date: DAY })).json();
    expect((await call(app, 'DELETE', `/api/finance/payments/${p.id}`, julya)).statusCode).toBe(403);
    expect((await call(app, 'DELETE', `/api/finance/payments/${p.id}`, admin)).statusCode).toBe(200);
    expect((await call(app, 'DELETE', `/api/finance/expenses/${e.id}`, admin)).statusCode).toBe(200);
    expect((await summary(julya)).json()).toMatchObject({ incomeCents: 0, expenseCents: 0 });

    const { rows } = await db.query<{ action: string }>(
      `SELECT action FROM audit_log WHERE action LIKE 'finance.%' ORDER BY id`,
    );
    expect(rows.map((r) => r.action)).toEqual([
      'finance.payment_created',
      'finance.expense_created',
      'finance.payment_deleted',
      'finance.expense_deleted',
    ]);
  });
});
