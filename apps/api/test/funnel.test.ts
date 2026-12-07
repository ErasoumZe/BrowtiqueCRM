import type { Deal, Funnel, FunnelBoard } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import { call, loginAs, makeTestApp, seedUser } from './helpers';

// 08/12/2026 é uma terça-feira.
const TUESDAY = '2026-12-08';

let app: FastifyInstance;
let db: Db;
let admin: string;
let julya: string;
let semFunil: string;

beforeEach(async () => {
  ({ app, db } = await makeTestApp());
  await seedUser(db, { name: 'Loren', email: 'loren@browtique.test', role: 'admin' });
  await seedUser(db, { name: 'Julya', email: 'julya@browtique.test', screens: ['funil', 'whatsapp', 'agenda', 'financeiro'] });
  await seedUser(db, { name: 'Raissa', email: 'raissa@browtique.test', screens: ['agenda'] });
  admin = await loginAs(app, 'loren@browtique.test');
  julya = await loginAs(app, 'julya@browtique.test');
  semFunil = await loginAs(app, 'raissa@browtique.test');
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const funnels = async () => (await call(app, 'GET', '/api/funnels', julya)).json() as Funnel[];
const boardOf = async (id: string) => (await call(app, 'GET', `/api/funnels/${id}/board`, julya)).json() as FunnelBoard;
const stageNamed = (f: Funnel, name: string) => f.stages.find((s) => s.name === name)!;

describe('funil', () => {
  it('nasce com o funil padrão e as 8 etapas', async () => {
    const [f] = await funnels();
    expect(f).toMatchObject({ name: 'Atendimento', isDefault: true });
    expect(f!.stages.map((s) => s.name)).toEqual([
      'Novo contato',
      'Em conversa',
      'Orçamento enviado',
      '1º follow-up',
      '2º follow-up',
      'Agendada',
      'Atendida',
      'Perdida',
    ]);
  });

  it('cria cartão, move entre etapas, edita e guarda o histórico', async () => {
    const [f] = await funnels();
    const created = await call(app, 'POST', `/api/funnels/${f!.id}/deals`, julya, { phone: '(32) 99118-1088', name: 'Ana' });
    expect(created.statusCode).toBe(201);
    const deal = created.json() as Deal;
    expect(deal).toMatchObject({ phone: '+5532991181088', name: 'Ana', stageId: stageNamed(f!, 'Novo contato').id });

    const dup = await call(app, 'POST', `/api/funnels/${f!.id}/deals`, julya, { phone: '32991181088' });
    expect(dup.statusCode).toBe(409);

    const orc = stageNamed(f!, 'Orçamento enviado');
    const moved = await call(app, 'POST', `/api/deals/${deal.id}/move`, julya, { stageId: orc.id });
    expect(moved.json().stageId).toBe(orc.id);

    const edited = await call(app, 'PATCH', `/api/deals/${deal.id}`, julya, { valueCents: 60000, notes: 'Quer micro' });
    expect(edited.json()).toMatchObject({ valueCents: 60000, notes: 'Quer micro' });

    const history = (await call(app, 'GET', `/api/deals/${deal.id}/history`, julya)).json();
    expect(history.map((h: { toStage: string; reason: string }) => [h.toStage, h.reason])).toEqual([
      ['Orçamento enviado', 'manual'],
      ['Novo contato', 'criado'],
    ]);
    expect(history[0].by).toBe('Julya');
  });

  it('busca no quadro por nome e telefone', async () => {
    const [f] = await funnels();
    await call(app, 'POST', `/api/funnels/${f!.id}/deals`, julya, { phone: '32991181088', name: 'Ana' });
    await call(app, 'POST', `/api/funnels/${f!.id}/deals`, julya, { phone: '32988887777', name: 'Bia' });
    expect((await call(app, 'GET', `/api/funnels/${f!.id}/board?q=bia`, julya)).json().deals).toHaveLength(1);
    expect((await call(app, 'GET', `/api/funnels/${f!.id}/board?q=1088`, julya)).json().deals).toHaveLength(1);
  });

  it('etapas: cria, renomeia, reordena e exclui movendo os cartões', async () => {
    const [f] = await funnels();
    const withNew = (await call(app, 'POST', `/api/funnels/${f!.id}/stages`, julya, { name: 'Avaliação', color: 'azul' })).json() as Funnel;
    const nova = stageNamed(withNew, 'Avaliação');
    expect(nova.position).toBe(8);

    const ids = withNew.stages.map((s) => s.id);
    const reordered = (await call(app, 'PUT', `/api/funnels/${f!.id}/stages/order`, julya, { ids: [nova.id, ...ids.filter((i) => i !== nova.id)] }))
      .json() as Funnel;
    expect(reordered.stages[0]!.name).toBe('Avaliação');

    const deal = (await call(app, 'POST', `/api/funnels/${f!.id}/deals`, julya, { phone: '32991181088', stageId: nova.id })).json();
    const refused = await call(app, 'DELETE', `/api/funnel-stages/${nova.id}`, julya);
    expect(refused.statusCode).toBe(400);
    const target = stageNamed(f!, 'Em conversa');
    await call(app, 'DELETE', `/api/funnel-stages/${nova.id}?moveTo=${target.id}`, julya);
    expect((await call(app, 'GET', `/api/deals/${deal.id}`, julya)).json().stageId).toBe(target.id);
  });

  it('funil novo nasce com as etapas padrão; o padrão não pode ser excluído', async () => {
    const created = (await call(app, 'POST', '/api/funnels', julya, { name: 'Micropigmentação' })).json() as Funnel;
    expect(created.stages).toHaveLength(8);
    const [padrao] = await funnels();
    expect((await call(app, 'DELETE', `/api/funnels/${padrao!.id}`, julya)).statusCode).toBe(400);
    expect((await call(app, 'DELETE', `/api/funnels/${created.id}`, julya)).statusCode).toBe(200);
  });

  it('exige a tela Funil', async () => {
    expect((await call(app, 'GET', '/api/funnels', semFunil)).statusCode).toBe(403);
  });
});

describe('movimento automático', () => {
  it('quem escreve pela primeira vez no WhatsApp entra em "Novo contato"', async () => {
    const send = (id: string, text: string) =>
      app.inject({
        method: 'POST',
        url: '/api/whatsapp/webhook/segredo-de-teste',
        payload: [{ kind: 'message', phone: '5532991181088', contactName: 'Ana do Insta', providerMessageId: id, text }],
      });
    await send('M1', 'Oi');
    await send('M2', 'Quanto custa?');
    const [f] = await funnels();
    const { deals } = await boardOf(f!.id);
    expect(deals).toHaveLength(1);
    expect(deals[0]).toMatchObject({ name: 'Ana do Insta', stageId: stageNamed(f!, 'Novo contato').id, lastMessagePreview: 'Quanto custa?' });
  });

  it('horário marcado leva para "Agendada" e pagamento leva para "Atendida"', async () => {
    const designId = (await call(app, 'POST', '/api/services', admin, { name: 'Design', durationMin: 40, priceCents: 6000 })).json().id;
    const yaraId = (await call(app, 'POST', '/api/professionals', admin, { name: 'Yara', serviceIds: [designId] })).json().id;
    await call(app, 'PUT', '/api/hours/studio', admin, [{ weekday: 2, start: '09:00', end: '19:00' }]);
    await call(app, 'PUT', `/api/professionals/${yaraId}/hours`, admin, [{ weekday: 2, start: '09:00', end: '18:00' }]);
    const anaId = (await call(app, 'POST', '/api/clients', admin, { name: 'Ana Souza', phone: '32991181088', birthDate: '1990-05-10' })).json().id;

    const [f] = await funnels();
    const deal = (await call(app, 'POST', `/api/funnels/${f!.id}/deals`, julya, { phone: '32991181088' })).json() as Deal;
    expect(deal.client).toMatchObject({ name: 'Ana Souza' });

    const appt = await call(app, 'POST', '/api/appointments', julya, {
      clientId: anaId,
      professionalId: yaraId,
      serviceId: designId,
      date: TUESDAY,
      time: '10:00',
    });
    expect(appt.statusCode).toBe(201);
    let now = (await call(app, 'GET', `/api/deals/${deal.id}`, julya)).json() as Deal;
    expect(now).toMatchObject({ stageId: stageNamed(f!, 'Agendada').id, service: { name: 'Design' } });

    const paid = await call(app, 'POST', '/api/finance/payments', julya, {
      appointmentId: appt.json().id,
      amountCents: 6000,
      method: 'pix',
      date: TUESDAY,
    });
    expect(paid.statusCode).toBe(201);
    now = (await call(app, 'GET', `/api/deals/${deal.id}`, julya)).json() as Deal;
    expect(now.stageId).toBe(stageNamed(f!, 'Atendida').id);

    const history = (await call(app, 'GET', `/api/deals/${deal.id}/history`, julya)).json();
    expect(history.map((h: { reason: string }) => h.reason)).toEqual(['caixa', 'agenda', 'criado']);
  });

  it('sem cartão, marcar horário cria o cartão já em "Agendada"', async () => {
    const designId = (await call(app, 'POST', '/api/services', admin, { name: 'Design', durationMin: 40, priceCents: 6000 })).json().id;
    const yaraId = (await call(app, 'POST', '/api/professionals', admin, { name: 'Yara', serviceIds: [designId] })).json().id;
    await call(app, 'PUT', '/api/hours/studio', admin, [{ weekday: 2, start: '09:00', end: '19:00' }]);
    await call(app, 'PUT', `/api/professionals/${yaraId}/hours`, admin, [{ weekday: 2, start: '09:00', end: '18:00' }]);
    await call(app, 'POST', '/api/appointments', julya, {
      newClient: { name: 'Bia Lima', phone: '32988887777', birthDate: '1995-01-01' },
      professionalId: yaraId,
      serviceId: designId,
      date: TUESDAY,
      time: '11:00',
    });
    const [f] = await funnels();
    const { deals } = await boardOf(f!.id);
    expect(deals).toEqual([expect.objectContaining({ name: 'Bia Lima', stageId: stageNamed(f!, 'Agendada').id })]);
  });
});

describe('relatório', () => {
  it('conta por etapa, conversão e valor', async () => {
    const [f] = await funnels();
    const novo = stageNamed(f!, 'Novo contato');
    const orc = stageNamed(f!, 'Orçamento enviado');
    const ganha = stageNamed(f!, 'Atendida');
    for (const phone of ['32991181088', '32988887777', '32977776666', '32966665555']) {
      await call(app, 'POST', `/api/funnels/${f!.id}/deals`, julya, { phone });
    }
    const { deals } = await boardOf(f!.id);
    await call(app, 'POST', `/api/deals/${deals[0]!.id}/move`, julya, { stageId: orc.id });
    await call(app, 'POST', `/api/deals/${deals[1]!.id}/move`, julya, { stageId: orc.id });
    await call(app, 'POST', `/api/deals/${deals[1]!.id}/move`, julya, { stageId: ganha.id });
    await call(app, 'PATCH', `/api/deals/${deals[1]!.id}`, julya, { valueCents: 6000 });

    const report = (await call(app, 'GET', `/api/funnels/${f!.id}/report`, julya)).json();
    const row = (id: string) => report.stages.find((s: { stageId: string }) => s.stageId === id);
    expect(row(novo.id)).toMatchObject({ current: 2, reached: 4 });
    expect(row(orc.id)).toMatchObject({ current: 1, reached: 2 });
    expect(row(ganha.id)).toMatchObject({ current: 1, reached: 1, valueCents: 6000 });
    expect(report).toMatchObject({ entered: 4, won: 1, wonValueCents: 6000 });
  });
});
