import type { WhatsAppEvent } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import type { AiClient } from '../src/modules/ai/ai.client';
import type { EventHub } from '../src/modules/whatsapp/events';
import type { createSimulatorProvider } from '../src/modules/whatsapp/provider';
import { flushQueue } from '../src/modules/whatsapp/whatsapp.service';
import { call, loginAs, makeTestApp, seedUser, testConfig } from './helpers';

/** Funções do WhatsApp Web que faltavam no chat (comparativo de 17/12/2026). */

let app: FastifyInstance;
let db: Db;
let sim: ReturnType<typeof createSimulatorProvider>;
let hub: EventHub;
let made: Awaited<ReturnType<typeof makeTestApp>>;
let julya: string;
let admin: string;

const fakeAi: AiClient = {
  async complete() {
    return 'ok';
  },
  async transcribe(audio, mime) {
    return `Oi, queria marcar henna (${audio.length} bytes, ${mime})`;
  },
};

beforeEach(async () => {
  made = await makeTestApp(testConfig, undefined, fakeAi);
  ({ app, db, events: hub } = made);
  sim = made.whatsapp;
  await seedUser(db, { name: 'Loren', email: 'loren@browtique.test', role: 'admin' });
  await seedUser(db, { name: 'Julya', email: 'julya@browtique.test', screens: ['whatsapp'] });
  admin = await loginAs(app, 'loren@browtique.test');
  julya = await loginAs(app, 'julya@browtique.test');
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const webhook = (body: unknown) => app.inject({ method: 'POST', url: '/api/whatsapp/webhook/segredo-de-teste', payload: body as object });
let seq = 0;
const incoming = (text: string, extra: Record<string, unknown> = {}) =>
  webhook([{ kind: 'message', phone: '5532991181088', contactName: 'Ana', providerMessageId: `W-${++seq}`, text, ...extra }]);
const list = async (query = '', cookie = julya) => (await call(app, 'GET', `/api/whatsapp/conversations${query}`, cookie)).json();
async function conversation() {
  await incoming('Oi!');
  return (await list())[0].id as string;
}
const messages = async (id: string) => (await call(app, 'GET', `/api/whatsapp/conversations/${id}/messages`, julya)).json();
const send = async (id: string, text: string) => (await call(app, 'POST', `/api/whatsapp/conversations/${id}/messages`, julya, { text })).json();

describe('lista de conversas', () => {
  it('arquivar tira da lista e volta sozinha quando chega mensagem nova', async () => {
    const id = await conversation();
    await call(app, 'POST', `/api/whatsapp/conversations/${id}/archive`, julya, { archived: true });
    expect(await list()).toHaveLength(0);
    expect((await list('?filter=arquivadas'))[0]).toMatchObject({ id, archived: true });
    await incoming('Voltei');
    expect((await list())[0]).toMatchObject({ id, archived: false });
  });

  it('silenciar: sem aviso de mensagem nova; "sempre" e tirar o silêncio', async () => {
    const id = await conversation();
    expect((await call(app, 'POST', `/api/whatsapp/conversations/${id}/mute`, julya, { hours: -1 })).json().mutedUntil).toBe('infinity');
    const seen: WhatsAppEvent[] = [];
    hub.subscribe((e) => seen.push(e));
    await incoming('Psiu');
    expect(seen.some((e) => e.type === 'message' && e.incoming)).toBe(false);
    expect((await call(app, 'POST', `/api/whatsapp/conversations/${id}/mute`, julya, { hours: 8 })).json().mutedUntil).not.toBe('infinity');
    expect((await call(app, 'POST', `/api/whatsapp/conversations/${id}/mute`, julya, { hours: 0 })).json().mutedUntil).toBeNull();
    await incoming('Agora toca');
    expect(seen.some((e) => e.type === 'message' && e.incoming)).toBe(true);
  });

  it('bloquear avisa o WhatsApp e impede mandar mensagem até desbloquear', async () => {
    const id = await conversation();
    expect((await call(app, 'POST', `/api/whatsapp/conversations/${id}/block`, julya, { blocked: true })).json().blocked).toBe(true);
    expect(sim.ops.at(-1)).toMatchObject({ op: 'block', value: true });
    expect((await call(app, 'POST', `/api/whatsapp/conversations/${id}/messages`, julya, { text: 'Oi' })).statusCode).toBe(400);
    await call(app, 'POST', `/api/whatsapp/conversations/${id}/block`, julya, { blocked: false });
    expect((await send(id, 'Oi')).status).toBe('enviada');
  });

  it('limpar e apagar conversa: só a administradora', async () => {
    const id = await conversation();
    expect((await call(app, 'POST', `/api/whatsapp/conversations/${id}/clear`, julya)).statusCode).toBe(403);
    expect((await call(app, 'POST', `/api/whatsapp/conversations/${id}/clear`, admin)).statusCode).toBe(200);
    expect(await messages(id)).toHaveLength(0);
    expect(await list()).toHaveLength(1);
    expect((await call(app, 'DELETE', `/api/whatsapp/conversations/${id}`, julya)).statusCode).toBe(403);
    expect((await call(app, 'DELETE', `/api/whatsapp/conversations/${id}`, admin)).statusCode).toBe(200);
    expect(await list()).toHaveLength(0);
  });

  it('busca dentro das mensagens mostra o trecho que bateu', async () => {
    await conversation();
    await incoming('Quero fazer micropigmentação sábado');
    const found = await list('?q=micropig');
    expect(found).toHaveLength(1);
    expect(found[0].searchHit.body).toContain('micropigmentação');
  });

  it('mais de 100 conversas: a lista vem em páginas', async () => {
    const values = Array.from({ length: 105 }, (_, i) => `('+55329900${String(i).padStart(5, '0')}', 'C${i}', now() - make_interval(mins => ${i}))`);
    await db.query(`INSERT INTO conversations (phone, contact_name, last_message_at) VALUES ${values.join(',')}`);
    expect(await list()).toHaveLength(100);
    expect(await list('?offset=100')).toHaveLength(5);
  });
});

describe('mensagens', () => {
  it('editar até 15 minutos: muda no WhatsApp e no sistema', async () => {
    const id = await conversation();
    const m = await send(id, 'Amanha as 10h');
    const edited = (await call(app, 'POST', `/api/whatsapp/messages/${m.id}/edit`, julya, { text: 'Amanhã às 10h' })).json();
    expect(edited).toMatchObject({ body: 'Amanhã às 10h' });
    expect(edited.editedAt).toBeTruthy();
    expect(sim.ops.at(-1)).toMatchObject({ op: 'edit', value: 'Amanhã às 10h' });
    await db.query(`UPDATE messages SET created_at = now() - interval '20 minutes' WHERE id = $1`, [m.id]);
    expect((await call(app, 'POST', `/api/whatsapp/messages/${m.id}/edit`, julya, { text: 'tarde' })).statusCode).toBe(400);
  });

  it('edição feita pela cliente aparece com o texto novo', async () => {
    const id = await conversation();
    await incoming('Quero às 14h', { providerMessageId: 'EDIT-ME' });
    await webhook([{ kind: 'edit', targetId: 'EDIT-ME', text: 'Quero às 15h' }]);
    const last = (await messages(id)).at(-1);
    expect(last).toMatchObject({ body: 'Quero às 15h' });
    expect(last.editedAt).toBeTruthy();
  });

  it('apagar para mim (várias de uma vez) some só no sistema', async () => {
    const id = await conversation();
    const a = await send(id, 'um');
    const b = await send(id, 'dois');
    expect((await call(app, 'POST', '/api/whatsapp/messages/delete-for-me', julya, { messageIds: [a.id, b.id] })).json()).toEqual({ deleted: 2 });
    expect((await messages(id)).map((m: { body: string }) => m.body)).toEqual(['Oi!']);
    expect(sim.ops.filter((o) => o.op === 'delete-for-me')).toHaveLength(2);
  });

  it('enquete da atendente', async () => {
    const id = await conversation();
    const res = await call(app, 'POST', `/api/whatsapp/conversations/${id}/poll`, julya, { question: 'Qual dia?', options: ['Sexta', 'Sábado'] });
    expect(res.statusCode).toBe(201);
    expect(res.json().sentBy.name).toBe('Julya');
    expect(sim.sent.at(-1)!.text).toBe('[escolha] Qual dia? | Sexta / Sábado');
  });

  it('mensagens temporárias: liga na conversa e cada envio leva o tempo', async () => {
    const id = await conversation();
    expect((await call(app, 'POST', `/api/whatsapp/conversations/${id}/ephemeral`, julya, { seconds: 86400 })).json().ephemeralSeconds).toBe(86400);
    await send(id, 'some amanhã');
    expect(sim.ops.some((o) => o.op === 'ephemeral-send' && o.value === 86400)).toBe(true);
  });

  it('link no texto guarda a prévia', async () => {
    const id = await conversation();
    expect((await send(id, 'Veja https://browtique.com.br')).linkPreview).toMatchObject({ url: 'https://browtique.com.br' });
  });

  it('transcrever áudio com a IA', async () => {
    const id = await conversation();
    await incoming('', { media: { type: 'audio', mime: 'audio/ogg', base64: Buffer.from('audio').toString('base64') } });
    const audio = (await messages(id)).at(-1);
    const done = (await call(app, 'POST', `/api/whatsapp/messages/${audio.id}/transcribe`, julya)).json();
    expect(done.transcript).toContain('queria marcar henna');
  });

  it('GIF recebido fica marcado', async () => {
    const id = await conversation();
    await incoming('', { gif: true, media: { type: 'video', mime: 'video/mp4', base64: Buffer.from('mp4').toString('base64') } });
    expect((await messages(id)).at(-1).gif).toBe(true);
  });
});

describe('leitura, online e fila', () => {
  it('abrir a conversa confirma a leitura no WhatsApp', async () => {
    const id = await conversation();
    await incoming('Segunda');
    await call(app, 'POST', `/api/whatsapp/conversations/${id}/read`, julya);
    expect(sim.ops.find((o) => o.op === 'read')?.value).toHaveLength(2);
  });

  it('online e visto por último chegam para a tela', async () => {
    await conversation();
    const seen: WhatsAppEvent[] = [];
    hub.subscribe((e) => seen.push(e));
    await webhook([{ kind: 'presence', phone: '5532991181088', typing: false, online: false, lastSeen: '2026-12-17T12:00:00Z' }]);
    expect(seen[0]).toMatchObject({ type: 'presence', online: false, lastSeen: '2026-12-17T12:00:00.000Z' });
  });

  it('desconectado: a mensagem entra na fila e sai sozinha ao reconectar', async () => {
    const id = await conversation();
    sim.offline = true;
    const m = await send(id, 'Na fila');
    expect(m).toMatchObject({ status: 'falhou', queued: true });
    sim.offline = false;
    expect(await flushQueue({ db, events: hub, storage: made.storage, whatsapp: sim })).toBe(1);
    expect((await messages(id)).at(-1)).toMatchObject({ body: 'Na fila', status: 'enviada', queued: false });
  });
});

describe('grupos', () => {
  it('mensagem de grupo vira conversa de grupo, com quem mandou, sem funil nem robô', async () => {
    await webhook([{ kind: 'message', group: '120363000000000@g.us', phone: '5532991181088', contactName: 'Ana', providerMessageId: 'G1', text: 'Bom dia, grupo!' }]);
    const [g] = await list('?filter=grupos');
    expect(g).toMatchObject({ isGroup: true, contactName: 'Grupo 1203', lastMessagePreview: 'Ana: Bom dia, grupo!' });
    const [msg] = await messages(g.id);
    expect(msg.sender).toEqual({ name: 'Ana', phone: '+5532991181088' });
    const deals = await db.query('SELECT 1 FROM deals');
    expect(deals.rows).toHaveLength(0);
    // Responder no grupo usa o identificador do grupo.
    await send(g.id, 'Bom dia!');
    expect(sim.sent.at(-1)!.to).toBe('120363000000000@g.us');
  });
});
