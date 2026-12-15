import { isOptIn, isOptOut, type Campaign, type CampaignRecipient } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Ctx } from '../src/context';
import type { Db } from '../src/db/db';
import { sendCampaignNext } from '../src/modules/campaigns/campaigns.service';
import type { createSimulatorProvider } from '../src/modules/whatsapp/provider';
import { call, loginAs, makeTestApp, seedUser, testConfig } from './helpers';

let app: FastifyInstance;
let db: Db;
let sim: ReturnType<typeof createSimulatorProvider>;
let ctx: Ctx;
let admin: string;
let julya: string;
const at = (time: string) => new Date(`2026-12-07T${time}:00-03:00`);

beforeEach(async () => {
  const made = await makeTestApp();
  ({ app, db } = made);
  sim = made.whatsapp;
  ctx = { db, config: testConfig, storage: made.storage, whatsapp: made.whatsapp, events: made.events, ai: null, mailer: null };
  await seedUser(db, { name: 'Loren', email: 'loren@browtique.test', role: 'admin' });
  await seedUser(db, { name: 'Julya', email: 'julya@browtique.test', screens: ['whatsapp'] });
  admin = await loginAs(app, 'loren@browtique.test');
  julya = await loginAs(app, 'julya@browtique.test');
  await call(app, 'POST', '/api/clients', admin, { name: 'Ana Souza', phone: '32991181088', birthDate: '1990-12-10' });
  await call(app, 'POST', '/api/clients', admin, { name: 'Bia Lima', phone: '32988887777', birthDate: '1995-03-02' });
  await call(app, 'POST', '/api/clients', admin, { name: 'Carla Dias', phone: '32977776666', birthDate: '1992-12-25' });
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const base = { text: 'Oi #primeiroNome! Dezembro tem novidade na Browtique 💖', minGapSeconds: 30, maxGapSeconds: 30, pauseEvery: 2, pauseMinutes: 10 };

describe('regras', () => {
  it('reconhece SAIR e VOLTAR A RECEBER', () => {
    expect(isOptOut('SAIR')).toBe(true);
    expect(isOptOut('Sair!')).toBe(true);
    expect(isOptOut('não quero mais receber')).toBe(true);
    expect(isOptOut('vou sair mais cedo amanhã')).toBe(false);
    expect(isOptIn('Voltar a receber')).toBe(true);
  });
});

describe('campanhas', () => {
  it('só a admin; público com prévia; teste para mim; envia com intervalo e pausa; conclui', async () => {
    expect((await call(app, 'GET', '/api/campaigns', julya)).statusCode).toBe(403);
    const preview = (await call(app, 'POST', '/api/campaigns/preview', admin, { kind: 'aniversariantes', month: 12 })).json();
    expect(preview).toMatchObject({ count: 2, optedOut: 0 });

    const camp = (await call(app, 'POST', '/api/campaigns', admin, { ...base, name: 'Natal', audience: { kind: 'aniversariantes', month: 12 } })).json() as Campaign;
    expect(camp.status).toBe('rascunho');

    await call(app, 'POST', `/api/campaigns/${camp.id}/test`, admin, { phone: '(32) 95555-4444' });
    expect(sim.sent.at(-1)).toMatchObject({ text: 'Oi Teste! Dezembro tem novidade na Browtique 💖' });

    expect((await call(app, 'POST', `/api/campaigns/${camp.id}/start`, admin, { consent: false })).statusCode).toBe(400);
    const started = (await call(app, 'POST', `/api/campaigns/${camp.id}/start`, admin, { consent: true })).json() as Campaign;
    expect(started).toMatchObject({ status: 'enviando', counts: { pendente: 2 } });
    await db.query('UPDATE campaigns SET next_send_at = NULL'); // o teste simula o relógio

    expect(await sendCampaignNext(ctx, at('07:00'))).toBeNull(); // antes do horário de envio (08:00)
    expect(await sendCampaignNext(ctx, at('10:00'))).toBe('enviada');
    expect(sim.sent.at(-1)!.text).toBe('Oi Ana! Dezembro tem novidade na Browtique 💖');
    expect(await sendCampaignNext(ctx, at('10:00'))).toBeNull(); // intervalo de 30 s
    expect(await sendCampaignNext(ctx, new Date(at('10:00').getTime() + 31_000))).toBe('enviada');
    expect(sim.sent.at(-1)!.text).toBe('Oi Carla! Dezembro tem novidade na Browtique 💖');
    expect(await sendCampaignNext(ctx, new Date(at('10:00').getTime() + 62_000))).toBeNull(); // pausa de 10 min a cada 2
    expect(await sendCampaignNext(ctx, at('10:12'))).toBe('concluida');

    const recipients = (await call(app, 'GET', `/api/campaigns/${camp.id}/recipients`, admin)).json() as CampaignRecipient[];
    expect(recipients.map((r) => [r.name, r.status])).toEqual([
      ['Ana Souza', 'enviada'],
      ['Carla Dias', 'enviada'],
    ]);
    expect((await call(app, 'GET', `/api/campaigns/${camp.id}`, admin)).json()).toMatchObject({ status: 'concluida', counts: { enviada: 2 } });
  });

  it('quem responde SAIR sai do público, é pulada na campanha em andamento e pode voltar', async () => {
    const camp = (await call(app, 'POST', '/api/campaigns', admin, { ...base, name: 'Todas', audience: { kind: 'todas' } })).json() as Campaign;
    await call(app, 'POST', `/api/campaigns/${camp.id}/start`, admin, { consent: true });
    await db.query('UPDATE campaigns SET next_send_at = NULL');

    await app.inject({
      method: 'POST',
      url: '/api/whatsapp/webhook/segredo-de-teste',
      payload: [{ kind: 'message', phone: '5532991181088', contactName: 'Ana', providerMessageId: 'S1', text: 'SAIR' }],
    });
    expect(sim.sent.at(-1)!.text).toContain('Você não vai mais receber nossas novidades');
    expect((await call(app, 'POST', '/api/campaigns/preview', admin, { kind: 'todas' })).json()).toMatchObject({ count: 2, optedOut: 1 });

    expect(await sendCampaignNext(ctx, at('10:00'))).toBe('pulada'); // Ana (primeira em ordem alfabética)
    const [ana] = (await call(app, 'GET', `/api/campaigns/${camp.id}/recipients`, admin)).json() as CampaignRecipient[];
    expect(ana).toMatchObject({ name: 'Ana Souza', status: 'pulada', note: 'Pediu para não receber (SAIR)' });

    await app.inject({
      method: 'POST',
      url: '/api/whatsapp/webhook/segredo-de-teste',
      payload: [{ kind: 'message', phone: '5532991181088', contactName: 'Ana', providerMessageId: 'S2', text: 'voltar a receber' }],
    });
    expect((await call(app, 'POST', '/api/campaigns/preview', admin, { kind: 'todas' })).json()).toMatchObject({ count: 3, optedOut: 0 });
  });

  it('lista colada aceita formatos variados; pausar e cancelar', async () => {
    const preview = (
      await call(app, 'POST', '/api/campaigns/preview', admin, { kind: 'lista', phones: '(32) 99118-1088\n32 95555-4444; 5532955554444, abc' })
    ).json();
    expect(preview.count).toBe(2);
    expect(preview.sample[0]).toMatchObject({ name: 'Ana Souza' });

    const camp = (await call(app, 'POST', '/api/campaigns', admin, { ...base, name: 'Lista', audience: { kind: 'lista', phones: '32991181088' } })).json() as Campaign;
    await call(app, 'POST', `/api/campaigns/${camp.id}/start`, admin, { consent: true });
    expect((await call(app, 'POST', `/api/campaigns/${camp.id}/pausar`, admin)).json().status).toBe('pausada');
    expect(await sendCampaignNext(ctx, at('10:00'))).toBeNull();
    expect((await call(app, 'POST', `/api/campaigns/${camp.id}/cancelar`, admin)).json().status).toBe('cancelada');
    expect((await call(app, 'PUT', `/api/campaigns/${camp.id}`, admin, { ...base, name: 'X', audience: { kind: 'todas' } })).statusCode).toBe(400);
  });
});
