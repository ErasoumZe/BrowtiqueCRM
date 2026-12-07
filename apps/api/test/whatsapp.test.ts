import type { WhatsAppEvent } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import type { EventHub } from '../src/modules/whatsapp/events';
import type { createSimulatorProvider } from '../src/modules/whatsapp/provider';
import { call, loginAs, makeTestApp, seedUser } from './helpers';

let app: FastifyInstance;
let db: Db;
let sim: ReturnType<typeof createSimulatorProvider>;
let hub: EventHub;
let julya: string;
let julyaId: string;
let semWhats: string;
let admin: string;

beforeEach(async () => {
  const made = await makeTestApp();
  ({ app, db, events: hub } = made);
  sim = made.whatsapp;
  await seedUser(db, { name: 'Loren', email: 'loren@browtique.test', role: 'admin' });
  julyaId = await seedUser(db, { name: 'Julya', email: 'julya@browtique.test', screens: ['whatsapp'] });
  await seedUser(db, { name: 'Raissa', email: 'raissa@browtique.test', screens: ['agenda'] });
  admin = await loginAs(app, 'loren@browtique.test');
  julya = await loginAs(app, 'julya@browtique.test');
  semWhats = await loginAs(app, 'raissa@browtique.test');
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const webhook = (body: unknown, secret = 'segredo-de-teste') =>
  app.inject({ method: 'POST', url: `/api/whatsapp/webhook/${secret}`, payload: body as object });
const incoming = (phone: string, text: string, id: string, extra: Record<string, unknown> = {}) =>
  webhook([{ kind: 'message', phone, contactName: 'Ana do Insta', providerMessageId: id, text, ...extra }]);
const conversations = (cookie = julya, query = '') => call(app, 'GET', `/api/whatsapp/conversations${query}`, cookie);

describe('webhook', () => {
  it('cria a conversa, liga à cliente pelo telefone e conta não lidas', async () => {
    await call(app, 'POST', '/api/clients', admin, { name: 'Ana Souza', phone: '32991181088', birthDate: '1990-05-10' });
    const seen: WhatsAppEvent[] = [];
    hub.subscribe((e) => seen.push(e));

    await incoming('553291181088', 'Oi! Tem horário amanhã?', 'M1');
    await incoming('5532991181088', 'Pode ser à tarde', 'M2');

    const list = (await conversations()).json();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      phone: '+5532991181088',
      contactName: 'Ana do Insta',
      client: { name: 'Ana Souza' },
      unreadCount: 2,
      lastMessagePreview: 'Pode ser à tarde',
      status: 'aberta',
    });
    expect(seen).toHaveLength(2);
  });

  it('não duplica evento repetido', async () => {
    await incoming('5532991181088', 'Oi', 'M1');
    await incoming('5532991181088', 'Oi', 'M1');
    const id = (await conversations()).json()[0].id;
    const msgs = (await call(app, 'GET', `/api/whatsapp/conversations/${id}/messages`, julya)).json();
    expect(msgs).toHaveLength(1);
  });

  it('mensagem enviada pelo celular entra como do studio, sem contar como não lida', async () => {
    await incoming('5532991181088', 'Oi', 'M1');
    await incoming('5532991181088', 'Temos sim!', 'M2', { fromMe: true });
    const conv = (await conversations()).json()[0];
    expect(conv.unreadCount).toBe(1);
    const msgs = (await call(app, 'GET', `/api/whatsapp/conversations/${conv.id}/messages`, julya)).json();
    expect(msgs[1]).toMatchObject({ direction: 'out', viaPhone: true, sentBy: null, body: 'Temos sim!' });
  });

  it('segredo errado não processa nada', async () => {
    const res = await webhook([{ kind: 'message', phone: '5532991181088', text: 'x', providerMessageId: 'Z' }], 'errado');
    expect(res.statusCode).toBe(404);
    expect((await conversations()).json()).toEqual([]);
  });
});

describe('atendimento', () => {
  async function conversationId() {
    await incoming('5532991181088', 'Oi', 'M1');
    return (await conversations()).json()[0].id as string;
  }

  it('envia pelo provedor, registra quem enviou e assume a conversa', async () => {
    const id = await conversationId();
    const res = await call(app, 'POST', `/api/whatsapp/conversations/${id}/messages`, julya, { text: 'Olá, Ana! Tenho às 15h.' });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ direction: 'out', status: 'enviada', sentBy: { name: 'Julya' } });
    expect(sim.sent).toEqual([{ to: '+5532991181088', text: 'Olá, Ana! Tenho às 15h.' }]);
    expect((await conversations()).json()[0].assignedTo).toEqual({ id: julyaId, name: 'Julya' });
  });

  it('falha no provedor deixa a mensagem como "falhou"', async () => {
    const id = await conversationId();
    sim.failNext = true;
    const res = await call(app, 'POST', `/api/whatsapp/conversations/${id}/messages`, julya, { text: 'Oi' });
    expect(res.json().status).toBe('falhou');
  });

  it('status de entrega só avança', async () => {
    const id = await conversationId();
    await call(app, 'POST', `/api/whatsapp/conversations/${id}/messages`, julya, { text: 'Oi' });
    const { rows } = await db.query<{ provider_message_id: string }>(
      `SELECT provider_message_id FROM messages WHERE direction = 'out'`,
    );
    const pid = rows[0]!.provider_message_id;
    await webhook([{ kind: 'status', providerMessageId: pid, status: 'lida' }]);
    await webhook([{ kind: 'status', providerMessageId: pid, status: 'entregue' }]);
    const msgs = (await call(app, 'GET', `/api/whatsapp/conversations/${id}/messages`, julya)).json();
    expect(msgs.at(-1).status).toBe('lida');
    // A hora da entrega fica registrada para medir a velocidade da conexão.
    expect(msgs.at(-1).deliveredAt).not.toBeNull();
    expect(msgs[0].deliveredAt).toBeNull();
  });

  it('marcar como lida, filtrar minhas, encerrar e reabrir com mensagem nova', async () => {
    const id = await conversationId();
    await call(app, 'POST', `/api/whatsapp/conversations/${id}/read`, julya, {});
    expect((await conversations(julya, '?filter=nao_lidas')).json()).toEqual([]);

    expect((await conversations(julya, '?filter=minhas')).json()).toEqual([]);
    await call(app, 'POST', `/api/whatsapp/conversations/${id}/assign`, julya, { userId: julyaId });
    expect((await conversations(julya, '?filter=minhas')).json()).toHaveLength(1);

    const closed = await call(app, 'POST', `/api/whatsapp/conversations/${id}/status`, julya, { status: 'encerrada' });
    expect(closed.json().status).toBe('encerrada');
    await incoming('5532991181088', 'Esqueci de perguntar o valor', 'M9');
    expect((await conversations()).json()[0].status).toBe('aberta');
  });

  it('busca por nome e por telefone', async () => {
    await incoming('5532991181088', 'Oi', 'M1');
    await incoming('5532988887777', 'Olá', 'M2', { contactName: 'Bia' });
    expect((await conversations(julya, '?q=bia')).json().map((c: { contactName: string }) => c.contactName)).toEqual(['Bia']);
    expect((await conversations(julya, '?q=8888')).json()).toHaveLength(1);
  });

  it('inicia conversa com número novo', async () => {
    const res = await call(app, 'POST', '/api/whatsapp/conversations', julya, { phone: '(32) 97000-1234' });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ phone: '+5532970001234', unreadCount: 0 });
  });
});

describe('permissões', () => {
  it('exige a tela WhatsApp', async () => {
    expect((await conversations(semWhats)).statusCode).toBe(403);
    expect((await call(app, 'GET', '/api/whatsapp/events', semWhats)).statusCode).toBe(403);
    expect((await call(app, 'GET', '/api/whatsapp/status', julya)).json()).toMatchObject({ provider: 'simulador', connected: true });
  });

  it('conexão por QR Code: só admin, e só quando a conexão usa QR Code', async () => {
    expect((await call(app, 'GET', '/api/whatsapp/connection', julya)).statusCode).toBe(403);
    expect((await call(app, 'GET', '/api/whatsapp/connection', admin)).statusCode).toBe(404);
    expect((await call(app, 'POST', '/api/whatsapp/connection/start', admin, {})).statusCode).toBe(404);
  });

  it('simulador de mensagem recebida é só para admin', async () => {
    const body = { phone: '32991181088', name: 'Teste', text: 'Oi' };
    expect((await call(app, 'POST', '/api/whatsapp/simulator/incoming', julya, body)).statusCode).toBe(403);
    expect((await call(app, 'POST', '/api/whatsapp/simulator/incoming', admin, body)).statusCode).toBe(201);
    expect((await conversations()).json()).toHaveLength(1);
  });
});
