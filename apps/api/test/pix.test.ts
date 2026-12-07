import type { Charge } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import type { createSimulatorProvider } from '../src/modules/whatsapp/provider';
import { call, loginAs, makeTestApp, seedUser } from './helpers';

const TUESDAY = '2026-12-08';

let app: FastifyInstance;
let db: Db;
let sim: ReturnType<typeof createSimulatorProvider>;
let admin: string;
let julya: string;
let semWhats: string;

const PIX = { keyType: 'telefone', key: '(32) 99999-0000', receiverName: 'Loren Freitas', city: 'Juiz de Fora', sendConfirmation: true };

beforeEach(async () => {
  const made = await makeTestApp();
  ({ app, db } = made);
  sim = made.whatsapp;
  await seedUser(db, { name: 'Loren', email: 'loren@browtique.test', role: 'admin' });
  await seedUser(db, { name: 'Julya', email: 'julya@browtique.test', screens: ['whatsapp'] });
  await seedUser(db, { name: 'Raissa', email: 'raissa@browtique.test', screens: ['agenda'] });
  admin = await loginAs(app, 'loren@browtique.test');
  julya = await loginAs(app, 'julya@browtique.test');
  semWhats = await loginAs(app, 'raissa@browtique.test');
});
afterEach(async () => {
  await app.close();
  await db.close();
});

async function conversation() {
  await app.inject({
    method: 'POST',
    url: '/api/whatsapp/webhook/segredo-de-teste',
    payload: [{ kind: 'message', phone: '5532991181088', contactName: 'Ana do Insta', providerMessageId: 'IN1', text: 'Quanto fica?' }],
  });
  return (await call(app, 'GET', '/api/whatsapp/conversations', julya)).json()[0].id as string;
}

describe('chave Pix', () => {
  it('só a admin configura; chave inválida é recusada', async () => {
    expect((await call(app, 'PUT', '/api/settings/pix', julya, PIX)).statusCode).toBe(403);
    const bad = await call(app, 'PUT', '/api/settings/pix', admin, { ...PIX, keyType: 'cpf', key: '123' });
    expect(bad.statusCode).toBe(400);
    const ok = await call(app, 'PUT', '/api/settings/pix', admin, PIX);
    expect(ok.json()).toMatchObject({ key: '+5532999990000', keyType: 'telefone' });
    expect((await call(app, 'GET', '/api/settings/pix', admin)).json().key).toBe('+5532999990000');
  });

  it('sem chave cadastrada, não cobra e explica onde cadastrar', async () => {
    const id = await conversation();
    expect((await call(app, 'GET', `/api/whatsapp/conversations/${id}/charge-options`, julya)).json().pixConfigured).toBe(false);
    const res = await call(app, 'POST', `/api/whatsapp/conversations/${id}/charges`, julya, { amountCents: 6000, description: 'Design' });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain('Chave Pix');
  });
});

describe('cobrança pelo chat', () => {
  it('manda o QR Code e o copia e cola; ao marcar recebido, lança no caixa e agradece', async () => {
    await call(app, 'PUT', '/api/settings/pix', admin, PIX);
    const id = await conversation();
    const res = await call(app, 'POST', `/api/whatsapp/conversations/${id}/charges`, julya, { amountCents: 6000, description: 'Design de sobrancelha' });
    expect(res.statusCode).toBe(201);
    const charge = res.json() as Charge;
    expect(charge).toMatchObject({ status: 'pendente', amountCents: 6000, createdBy: { name: 'Julya' } });
    expect(charge.brCode).toMatch(/^000201/);
    expect(charge.brCode).toContain('+5532999990000');
    expect(charge.brCode).toContain('540560.00');

    // 1) imagem do QR com a explicação; 2) só o código, para copiar.
    expect(sim.sent).toHaveLength(2);
    expect(sim.sent[0]).toMatchObject({ media: { kind: 'imagem', mime: 'image/png' } });
    expect(sim.sent[0]!.text).toContain('Olá, Ana!');
    expect(sim.sent[0]!.text).toContain('R$ 60,00');
    expect(sim.sent[1]!.text).toBe(charge.brCode);

    expect((await call(app, 'GET', '/api/charges', julya)).json()).toHaveLength(1);

    const paid = await call(app, 'POST', `/api/charges/${charge.id}/paid`, julya, {});
    expect(paid.json()).toMatchObject({ status: 'paga', paidBy: { name: 'Julya' } });
    expect(sim.sent.at(-1)!.text).toContain('Pagamento confirmado ✅');

    const { rows } = await db.query<{ amount_cents: number; method: string; description: string }>(
      'SELECT amount_cents, method, description FROM payments',
    );
    expect(rows).toEqual([{ amount_cents: 6000, method: 'pix', description: 'Pix pelo WhatsApp: Design de sobrancelha' }]);

    // Não lança duas vezes.
    expect((await call(app, 'POST', `/api/charges/${charge.id}/paid`, julya, {})).statusCode).toBe(400);
    expect((await call(app, 'GET', '/api/charges', julya)).json()).toEqual([]);
  });

  it('cobra um atendimento da agenda: mostra nas opções e, pago, abate do atendimento', async () => {
    await call(app, 'PUT', '/api/settings/pix', admin, PIX);
    const designId = (await call(app, 'POST', '/api/services', admin, { name: 'Design', durationMin: 40, priceCents: 6000 })).json().id;
    const yaraId = (await call(app, 'POST', '/api/professionals', admin, { name: 'Yara', serviceIds: [designId] })).json().id;
    await call(app, 'PUT', '/api/hours/studio', admin, [{ weekday: 2, start: '09:00', end: '19:00' }]);
    await call(app, 'PUT', `/api/professionals/${yaraId}/hours`, admin, [{ weekday: 2, start: '09:00', end: '18:00' }]);
    const anaId = (await call(app, 'POST', '/api/clients', admin, { name: 'Ana Souza', phone: '32991181088', birthDate: '1990-05-10' })).json().id;
    const appt = (
      await call(app, 'POST', '/api/appointments', admin, { clientId: anaId, professionalId: yaraId, serviceId: designId, date: TUESDAY, time: '10:00' })
    ).json();
    const id = await conversation();

    const options = (await call(app, 'GET', `/api/whatsapp/conversations/${id}/charge-options`, julya)).json();
    expect(options).toMatchObject({ pixConfigured: true, appointments: [{ id: appt.id, service: 'Design', priceCents: 6000, paidCents: 0 }] });
    expect(options.services).toEqual([{ id: designId, name: 'Design', priceCents: 6000 }]);

    const charge = (
      await call(app, 'POST', `/api/whatsapp/conversations/${id}/charges`, julya, { amountCents: 6000, description: 'Design', appointmentId: appt.id })
    ).json();
    expect(sim.sent[0]!.text).toContain('(08/12 às 10:00)');
    await call(app, 'POST', `/api/charges/${charge.id}/paid`, julya, {});
    const after = (await call(app, 'GET', `/api/whatsapp/conversations/${id}/charge-options`, julya)).json();
    expect(after.appointments).toEqual([]); // já pago
  });

  it('atendimento de outra cliente é recusado; cancelar tira da lista', async () => {
    await call(app, 'PUT', '/api/settings/pix', admin, PIX);
    const id = await conversation();
    const fake = await call(app, 'POST', `/api/whatsapp/conversations/${id}/charges`, julya, {
      amountCents: 6000,
      description: 'Design',
      appointmentId: '00000000-0000-4000-8000-000000000000',
    });
    expect(fake.statusCode).toBe(400);
    const charge = (await call(app, 'POST', `/api/whatsapp/conversations/${id}/charges`, julya, { amountCents: 6000, description: 'Design' })).json();
    expect((await call(app, 'POST', `/api/charges/${charge.id}/cancel`, julya, {})).json().status).toBe('cancelada');
    expect((await call(app, 'GET', `/api/whatsapp/conversations/${id}/charges`, julya)).json()[0].status).toBe('cancelada');
  });

  it('exige a tela WhatsApp para cobrar', async () => {
    await call(app, 'PUT', '/api/settings/pix', admin, PIX);
    const id = await conversation();
    expect((await call(app, 'POST', `/api/whatsapp/conversations/${id}/charges`, semWhats, { amountCents: 6000, description: 'x y' })).statusCode).toBe(403);
  });
});
