import { DEFAULT_DESK_SETTINGS, withSignature, type TeamStats } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Ctx } from '../src/context';
import type { Db } from '../src/db/db';
import { autoCloseInactive } from '../src/modules/desk/desk.service';
import type { createSimulatorProvider } from '../src/modules/whatsapp/provider';
import { call, loginAs, makeTestApp, seedUser, testConfig } from './helpers';

let app: FastifyInstance;
let db: Db;
let sim: ReturnType<typeof createSimulatorProvider>;
let ctx: Ctx;
let admin: string;
let julya: string;
let convId: string;

beforeEach(async () => {
  const made = await makeTestApp();
  ({ app, db } = made);
  sim = made.whatsapp;
  ctx = { db, config: testConfig, storage: made.storage, whatsapp: made.whatsapp, events: made.events, ai: null, mailer: null };
  await seedUser(db, { name: 'Loren Freitas', email: 'loren@browtique.test', role: 'admin' });
  await seedUser(db, { name: 'Julya Souza', email: 'julya@browtique.test', screens: ['whatsapp'] });
  await seedUser(db, { name: 'Yara Lima', email: 'yara@browtique.test', screens: ['whatsapp'] });
  admin = await loginAs(app, 'loren@browtique.test');
  julya = await loginAs(app, 'julya@browtique.test');
  await app.inject({
    method: 'POST',
    url: '/api/whatsapp/webhook/segredo-de-teste',
    payload: [{ kind: 'message', phone: '5532991181088', contactName: 'Bia', providerMessageId: 'D1', text: 'Oi! Tem horário sábado?' }],
  });
  [{ id: convId }] = (await call(app, 'GET', '/api/whatsapp/conversations', julya)).json();
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const settings = (patch: Record<string, unknown>) => call(app, 'PUT', '/api/desk/settings', admin, { ...DEFAULT_DESK_SETTINGS, ...patch });

describe('multiatendimento', () => {
  it('assinatura automática com o primeiro nome', async () => {
    expect(withSignature('Julya Souza', 'Oi!')).toBe('*Julya:*\nOi!');
    await call(app, 'POST', `/api/whatsapp/conversations/${convId}/messages`, julya, { text: 'Oi Bia!' });
    expect(sim.sent.at(-1)!.text).toBe('Oi Bia!');
    expect((await settings({ signature: true })).statusCode).toBe(200);
    await call(app, 'POST', `/api/whatsapp/conversations/${convId}/messages`, julya, { text: 'Tem sim!' });
    expect(sim.sent.at(-1)!.text).toBe('*Julya:*\nTem sim!');
  });

  it('transferir com recado urgente: muda a responsável e deixa o aviso; só a admin configura', async () => {
    expect((await call(app, 'PUT', '/api/desk/settings', julya, DEFAULT_DESK_SETTINGS)).statusCode).toBe(403);
    const agents = (await call(app, 'GET', '/api/desk/agents', julya)).json() as { id: string; name: string }[];
    const yara = agents.find((a) => a.name === 'Yara Lima')!;
    expect(yara).toBeTruthy();
    const conv = (await call(app, 'POST', `/api/whatsapp/conversations/${convId}/transfer`, julya, { userId: yara.id, note: 'Quer brow lamination', urgent: true })).json();
    expect(conv.assignedTo.id).toBe(yara.id);
    expect(conv.attention.text).toBe('🔴 Urgente · Julya passou para Yara: Quer brow lamination');
  });

  it('encerrar manda a mensagem de encerramento (se ligada) e encerrar inativas', async () => {
    await call(app, 'POST', `/api/whatsapp/conversations/${convId}/close`, julya);
    expect(sim.sent).toHaveLength(0);
    await call(app, 'POST', `/api/whatsapp/conversations/${convId}/status`, julya, { status: 'aberta' });
    await settings({ closing: { enabled: true, text: 'Até logo, #primeiroNome! 💖' } });
    const closed = (await call(app, 'POST', `/api/whatsapp/conversations/${convId}/close`, julya)).json();
    expect(closed.status).toBe('encerrada');
    expect(sim.sent.at(-1)!.text).toBe('Até logo, Bia! 💖');

    await call(app, 'POST', `/api/whatsapp/conversations/${convId}/status`, julya, { status: 'aberta' });
    await db.query(`UPDATE conversations SET unread_count = 0, last_message_at = now() - interval '30 hours'`);
    expect(await autoCloseInactive(ctx)).toBe(0); // desligado
    await settings({ autoCloseHours: 24 });
    expect(await autoCloseInactive(ctx)).toBe(1);
  });

  it('painel: quem está esperando e tempo médio de primeira resposta', async () => {
    let stats = (await call(app, 'GET', '/api/desk/stats?days=7', admin)).json() as TeamStats;
    expect(stats).toMatchObject({ waitingNow: 1, unassignedNow: 1 });
    await db.query(`UPDATE messages SET created_at = now() - interval '10 minutes'`);
    await call(app, 'POST', `/api/whatsapp/conversations/${convId}/messages`, julya, { text: 'Oi Bia! Tem sim' });
    stats = (await call(app, 'GET', '/api/desk/stats?days=7', admin)).json() as TeamStats;
    const j = stats.people.find((p) => p.name === 'Julya Souza')!;
    expect(j).toMatchObject({ openNow: 1, conversations: 1, messages: 1 });
    expect(j.avgFirstResponseMin).toBeGreaterThanOrEqual(9.9);
    expect(stats.waitingNow).toBe(0);
    expect((await call(app, 'GET', '/api/desk/stats', julya)).statusCode).toBe(403);
  });
});
