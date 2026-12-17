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

  it('mensagem que falhou: "tentar de novo" envia na mesma bolha; descartar some com ela', async () => {
    const id = await conversationId();
    sim.failNext = true;
    const failed = (await call(app, 'POST', `/api/whatsapp/conversations/${id}/messages`, julya, { text: 'Oi de novo' })).json();
    expect(failed.status).toBe('falhou');
    const before = sim.sent.length;

    // Ainda desconectado: continua "falhou", sem duplicar a bolha.
    sim.failNext = true;
    expect((await call(app, 'POST', `/api/whatsapp/messages/${failed.id}/retry`, julya)).json().status).toBe('falhou');
    // Conectado: sai, na mesma mensagem.
    const ok = (await call(app, 'POST', `/api/whatsapp/messages/${failed.id}/retry`, julya)).json();
    expect(ok).toMatchObject({ id: failed.id, status: 'enviada', body: 'Oi de novo' });
    expect(sim.sent.length).toBe(before + 1);
    expect(sim.sent.at(-1)!.text).toBe('Oi de novo');
    const { rows } = await db.query('SELECT 1 FROM messages WHERE conversation_id = $1 AND body = $2', [id, 'Oi de novo']);
    expect(rows).toHaveLength(1);

    // Mensagem já enviada não pode ser reenviada nem descartada.
    expect((await call(app, 'POST', `/api/whatsapp/messages/${failed.id}/retry`, julya)).statusCode).toBe(400);
    expect((await call(app, 'POST', `/api/whatsapp/messages/${failed.id}/discard`, julya)).statusCode).toBe(400);

    // Outra que falhou: descartar apaga.
    sim.failNext = true;
    const other = (await call(app, 'POST', `/api/whatsapp/conversations/${id}/messages`, julya, { text: 'Descartável' })).json();
    expect((await call(app, 'POST', `/api/whatsapp/messages/${other.id}/discard`, julya)).statusCode).toBe(200);
    expect((await db.query('SELECT 1 FROM messages WHERE id = $1', [other.id])).rows).toHaveLength(0);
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

describe('recursos da conversa', () => {
  async function setup() {
    await incoming('5532991181088', 'Oi! Quanto custa?', 'IN1');
    const id = (await conversations()).json()[0].id as string;
    const msgs = async () => (await call(app, 'GET', `/api/whatsapp/conversations/${id}/messages`, julya)).json();
    return { id, msgs };
  }

  it('responder citando: a citação vai para o WhatsApp e aparece na conversa', async () => {
    const { id, msgs } = await setup();
    const [original] = await msgs();
    const res = await call(app, 'POST', `/api/whatsapp/conversations/${id}/messages`, julya, { text: 'R$ 60', replyToId: original.id });
    expect(res.json().replyTo).toMatchObject({ id: original.id, direction: 'in', body: 'Oi! Quanto custa?' });
    expect(sim.sent.at(-1)).toMatchObject({ text: 'R$ 60', quoted: 'IN1' });

    // A cliente responde citando a mensagem do studio.
    const { rows } = await db.query<{ provider_message_id: string }>(`SELECT provider_message_id FROM messages WHERE body = 'R$ 60'`);
    await incoming('5532991181088', 'Fechado!', 'IN2', { quotedId: rows[0]!.provider_message_id });
    expect((await msgs()).at(-1).replyTo).toMatchObject({ direction: 'out', body: 'R$ 60' });

    const other = await call(app, 'POST', `/api/whatsapp/conversations/${id}/messages`, julya, {
      text: 'x',
      replyToId: '00000000-0000-4000-8000-000000000000',
    });
    expect(other.statusCode).toBe(400);
  });

  it('reações da cliente e do studio', async () => {
    const { msgs } = await setup();
    const [original] = await msgs();
    const res = await call(app, 'POST', `/api/whatsapp/messages/${original.id}/reaction`, julya, { emoji: '❤️' });
    expect(res.json().reactions).toEqual({ in: null, out: '❤️' });
    expect(sim.reactions).toEqual([{ to: '+5532991181088', target: 'IN1', emoji: '❤️' }]);

    await webhook([{ kind: 'reaction', targetId: 'IN1', emoji: '😂', fromMe: false }]);
    expect((await msgs())[0].reactions).toEqual({ in: '😂', out: '❤️' });
    await webhook([{ kind: 'reaction', targetId: 'IN1', emoji: '', fromMe: false }]);
    expect((await msgs())[0].reactions.in).toBeNull();
  });

  it('apagar para todos: só do studio, e a mensagem some como no WhatsApp', async () => {
    const { id, msgs } = await setup();
    const sent = (await call(app, 'POST', `/api/whatsapp/conversations/${id}/messages`, julya, { text: 'erro de digitação' })).json();
    const res = await call(app, 'POST', `/api/whatsapp/messages/${sent.id}/delete`, julya, {});
    expect(res.json()).toMatchObject({ deleted: true, body: '' });
    expect(sim.deleted).toHaveLength(1);

    const [fromClient] = await msgs();
    expect((await call(app, 'POST', `/api/whatsapp/messages/${fromClient.id}/delete`, julya, {})).statusCode).toBe(400);

    // A cliente apagou a mensagem dela.
    await webhook([{ kind: 'revoke', targetId: 'IN1' }]);
    expect((await msgs())[0]).toMatchObject({ deleted: true, body: '' });
  });

  it('favoritar e fixar (até 3 fixadas por conversa)', async () => {
    const { id, msgs } = await setup();
    const [original] = await msgs();
    const star = await call(app, 'POST', `/api/whatsapp/messages/${original.id}/star`, julya, { starred: true });
    expect(star.json()).toMatchObject({ starred: true, pinned: false });

    const outra = (await call(app, 'POST', `/api/whatsapp/conversations/${id}/messages`, julya, { text: 'Fixa esta' })).json();
    await call(app, 'POST', `/api/whatsapp/messages/${original.id}/pin`, julya, { pinned: true });
    await call(app, 'POST', `/api/whatsapp/messages/${outra.id}/pin`, julya, { pinned: true });
    const depois = await msgs();
    expect(depois.filter((m: { pinned: boolean }) => m.pinned).map((m: { id: string }) => m.id)).toEqual([original.id, outra.id]);
    await call(app, 'POST', `/api/whatsapp/messages/${original.id}/pin`, julya, { pinned: false });
    expect(depois[0].starred).toBe(true);

    await call(app, 'POST', `/api/whatsapp/messages/${outra.id}/pin`, julya, { pinned: false });
    expect((await msgs()).some((m: { pinned: boolean }) => m.pinned)).toBe(false);
    expect((await call(app, 'POST', `/api/whatsapp/messages/${original.id}/star`, semWhats, { starred: false })).statusCode).toBe(403);
  });

  it('encaminhar texto para outras conversas', async () => {
    const { msgs } = await setup();
    await incoming('5532988887777', 'Oi, sou a Bia', 'IN9');
    const bia = (await conversations()).json().find((c: { phone: string }) => c.phone.endsWith('88887777')).id as string;
    const [original] = await msgs();
    const res = await call(app, 'POST', `/api/whatsapp/messages/${original.id}/forward`, julya, { conversationIds: [bia] });
    expect(res.json()).toEqual({ sent: 1 });
    expect(sim.sent.at(-1)).toMatchObject({ to: '+5532988887777', text: 'Oi! Quanto custa?' });
    expect((await call(app, 'POST', `/api/whatsapp/messages/${original.id}/forward`, julya, { conversationIds: [] })).statusCode).toBe(400);
  });

  it('não apaga depois de 2 dias e 12 horas (60 horas)', async () => {
    const { id } = await setup();
    const sent = (await call(app, 'POST', `/api/whatsapp/conversations/${id}/messages`, julya, { text: 'antiga' })).json();
    await db.query(`UPDATE messages SET created_at = now() - interval '61 hours' WHERE id = $1`, [sent.id]);
    const res = await call(app, 'POST', `/api/whatsapp/messages/${sent.id}/delete`, julya, {});
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain('60 horas');
  });

  it('"digitando…" da cliente chega pelo tempo real', async () => {
    const { id } = await setup();
    const seen: WhatsAppEvent[] = [];
    hub.subscribe((e) => seen.push(e));
    await webhook([{ kind: 'presence', phone: '5532991181088', typing: true }]);
    expect(seen).toEqual([{ type: 'presence', conversationId: id, typing: true }]);
    await call(app, 'POST', `/api/whatsapp/conversations/${id}/typing`, julya, { typing: true });
    expect(sim.typing).toEqual(['+5532991181088']);
  });

  it('fixar conversa coloca no topo da lista', async () => {
    await setup();
    await incoming('5532988887777', 'Olá', 'IN9', { contactName: 'Bia' });
    const list = (await conversations()).json();
    expect(list[0].contactName).toBe('Bia');
    const ana = list[1];
    await call(app, 'POST', `/api/whatsapp/conversations/${ana.id}/pin`, julya, { pinned: true });
    const after = (await conversations()).json();
    expect(after[0]).toMatchObject({ id: ana.id, pinned: true });
  });

  it('informa o que a conexão permite e responde 404 sem foto de perfil', async () => {
    const { id } = await setup();
    const status = (await call(app, 'GET', '/api/whatsapp/status', julya)).json();
    expect(status.features).toEqual({
      react: true,
      deleteForEveryone: true,
      avatar: false,
      presence: false,
      edit: true,
      block: true,
      poll: true,
      ephemeral: true,
      transcribe: false,
      location: true,
    });
    expect((await call(app, 'GET', `/api/whatsapp/conversations/${id}/avatar`, julya)).statusCode).toBe(404);
  });
});

describe('notas do contato', () => {
  it('a equipe escreve e apaga; só quem escreveu (ou a admin) apaga', async () => {
    await incoming('5532991181088', 'Oi', 'NOTA1');
    const id = (await conversations()).json()[0].id as string;
    const nota = await call(app, 'POST', `/api/whatsapp/conversations/${id}/notes`, julya, { body: 'Prefere horário de manhã' });
    expect(nota.statusCode).toBe(201);
    expect(nota.json()).toMatchObject({ body: 'Prefere horário de manhã', author: { name: 'Julya' } });
    const lista = (await call(app, 'GET', `/api/whatsapp/conversations/${id}/notes`, admin)).json();
    expect(lista).toHaveLength(1);
    expect((await call(app, 'GET', `/api/whatsapp/conversations/${id}/notes`, semWhats)).statusCode).toBe(403);
    expect((await call(app, 'POST', `/api/whatsapp/conversations/${id}/notes`, julya, { body: '  ' })).statusCode).toBe(400);
    expect((await call(app, 'DELETE', `/api/whatsapp/notes/${lista[0].id}`, admin)).json()).toEqual({ ok: true });
    expect((await call(app, 'GET', `/api/whatsapp/conversations/${id}/notes`, julya)).json()).toEqual([]);
  });
});

describe('histórico ao conectar', () => {
  it('conversas antigas entram sem aviso, sem "não lida", sem funil e na posição da data delas', async () => {
    await app.inject({
      method: 'POST',
      url: '/api/whatsapp/webhook/segredo-de-teste',
      payload: [
        { kind: 'message', phone: '5532988880001', contactName: 'Bia', providerMessageId: 'H1', text: 'Oi, tem horário sábado?', at: '2026-11-20T13:00:00Z', history: true },
        { kind: 'message', phone: '5532988880001', providerMessageId: 'H2', text: 'Tem sim!', fromMe: true, at: '2026-11-20T13:05:00Z', history: true },
      ],
    });
    const [conv] = (await conversations()).json();
    expect(conv).toMatchObject({ unreadCount: 0, lastMessagePreview: 'Tem sim!' });
    expect(new Date(conv.lastMessageAt).toISOString()).toBe('2026-11-20T13:05:00.000Z');
    const msgs = (await call(app, 'GET', `/api/whatsapp/conversations/${conv.id}/messages`, admin)).json();
    expect(msgs.map((m: { body: string }) => m.body)).toEqual(['Oi, tem horário sábado?', 'Tem sim!']);
    // Não vira cartão de "Novo contato" no funil.
    expect((await db.query("SELECT count(*)::int AS n FROM deals")).rows[0]).toEqual({ n: 0 });
    // Repetir o mesmo histórico não duplica.
    await app.inject({
      method: 'POST',
      url: '/api/whatsapp/webhook/segredo-de-teste',
      payload: [{ kind: 'message', phone: '5532988880001', providerMessageId: 'H1', text: 'Oi, tem horário sábado?', at: '2026-11-20T13:00:00Z', history: true }],
    });
    expect((await call(app, 'GET', `/api/whatsapp/conversations/${conv.id}/messages`, admin)).json()).toHaveLength(2);
  });
});
