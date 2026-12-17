import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import type { createSimulatorProvider } from '../src/modules/whatsapp/provider';
import { toChatEvents, toStatusEvents } from '../src/modules/whatsapp/baileys';
import { isForwarded, isViewOnce, specialOf } from '../src/modules/whatsapp/baileys-format';
import { call, loginAs, makeTestApp, multipartBody, seedUser, testConfig } from './helpers';

/** Os "parecidos" do comparativo com o WhatsApp Web: o que era só no sistema agora vai e vem do celular. */

let app: FastifyInstance;
let db: Db;
let sim: ReturnType<typeof createSimulatorProvider>;
let julya: string;

beforeEach(async () => {
  seq = 0;
  const made = await makeTestApp(testConfig);
  ({ app, db } = made);
  sim = made.whatsapp;
  await seedUser(db, { name: 'Julya', email: 'julya@browtique.test', screens: ['whatsapp'] });
  julya = await loginAs(app, 'julya@browtique.test');
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const webhook = (body: unknown) => app.inject({ method: 'POST', url: '/api/whatsapp/webhook/segredo-de-teste', payload: body as object });
let seq = 0;
const incoming = (text: string, extra: Record<string, unknown> = {}) =>
  webhook([{ kind: 'message', phone: '5532991181088', contactName: 'Ana', providerMessageId: `S-${++seq}`, text, ...extra }]);
const list = async (query = '') => (await call(app, 'GET', `/api/whatsapp/conversations${query}`, julya)).json();
async function conversation() {
  await incoming('Oi!');
  return (await list())[0].id as string;
}
const messages = async (id: string, query = '') => (await call(app, 'GET', `/api/whatsapp/conversations/${id}/messages${query}`, julya)).json();
const send = async (id: string, text: string) => (await call(app, 'POST', `/api/whatsapp/conversations/${id}/messages`, julya, { text })).json();
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
async function upload(id: string, fields: Record<string, string>, file: { name: string; type: string; data: Buffer }) {
  const body = multipartBody(fields, file);
  return app.inject({ method: 'POST', url: `/api/whatsapp/conversations/${id}/media`, headers: { ...body.headers, cookie: julya }, payload: body.payload });
}

describe('conversa: o que a equipe faz no sistema vai para o celular (e volta)', () => {
  it('fixar, arquivar, não lida e silenciar chegam ao celular com a última mensagem', async () => {
    const id = await conversation();
    await call(app, 'POST', `/api/whatsapp/conversations/${id}/pin`, julya, { pinned: true });
    expect(sim.ops.at(-1)).toMatchObject({ op: 'chat', value: { pin: true } });
    await call(app, 'POST', `/api/whatsapp/conversations/${id}/unread`, julya, {});
    expect(sim.ops.at(-1)).toMatchObject({ op: 'chat', value: { unread: true }, target: 'S-1' });
    await call(app, 'POST', `/api/whatsapp/conversations/${id}/archive`, julya, { archived: true });
    expect(sim.ops.at(-1)).toMatchObject({ op: 'chat', value: { archive: true } });
    await call(app, 'POST', `/api/whatsapp/conversations/${id}/mute`, julya, { hours: -1 });
    expect(sim.ops.at(-1)).toMatchObject({ op: 'chat', value: { muteUntil: -1 } });
    await call(app, 'POST', `/api/whatsapp/conversations/${id}/mute`, julya, { hours: 0 });
    expect(sim.ops.at(-1)).toMatchObject({ op: 'chat', value: { muteUntil: null } });
  });

  it('o que fizeram no celular aparece no sistema', async () => {
    const id = await conversation();
    await call(app, 'POST', `/api/whatsapp/conversations/${id}/read`, julya);
    await webhook([{ kind: 'chat', phone: '5532991181088', pinned: true, unread: true, mutedUntil: 'sempre' }]);
    expect((await list())[0]).toMatchObject({ id, pinned: true, unreadCount: 1, mutedUntil: 'infinity' });
    await webhook([{ kind: 'chat', phone: '5532991181088', archived: true, unread: false, mutedUntil: null }]);
    expect((await list('?filter=arquivadas'))[0]).toMatchObject({ id, archived: true, unreadCount: 0, mutedUntil: null });
    // Conversa que não existe no sistema: ignora.
    expect((await webhook([{ kind: 'chat', phone: '5532988887777', pinned: true }])).statusCode).toBeLessThan(300);
  });
});

describe('mensagem', () => {
  it('favoritar vai para o celular; a estrela posta no celular aparece no sistema', async () => {
    const id = await conversation();
    const [m] = await messages(id);
    expect((await call(app, 'POST', `/api/whatsapp/messages/${m.id}/star`, julya, { starred: true })).json().starred).toBe(true);
    expect(sim.ops.at(-1)).toMatchObject({ op: 'star', target: 'S-1', value: true });
    await webhook([{ kind: 'star', targetId: 'S-1', starred: false }]);
    expect((await messages(id))[0].starred).toBe(false);
  });

  it('fixar: até 3 por conversa, com prazo, e vai para o WhatsApp', async () => {
    const id = await conversation();
    const sent = [];
    for (const t of ['um', 'dois', 'três', 'quatro']) sent.push(await send(id, t));
    for (const m of sent) await call(app, 'POST', `/api/whatsapp/messages/${m.id}/pin`, julya, { pinned: true, seconds: 86_400 });
    expect(sim.ops.filter((o) => o.op === 'pin')).toHaveLength(4);
    expect(sim.ops.at(-1)).toMatchObject({ op: 'pin', value: 86_400 });
    const pinned = (await messages(id)).filter((m: { pinned: boolean }) => m.pinned).map((m: { body: string }) => m.body);
    // A quarta tira a mais antiga (como no WhatsApp).
    expect(pinned).toEqual(['dois', 'três', 'quatro']);
    // A barra de fixadas busca no servidor (a mais recente primeiro), mesmo as que não estão na tela.
    expect((await call(app, 'GET', `/api/whatsapp/conversations/${id}/pinned`, julya)).json().map((m: { body: string }) => m.body)).toEqual(['quatro', 'três', 'dois']);
    const after = await messages(id);
    expect(after.find((m: { body: string }) => m.body === 'quatro').pinnedUntil).toBeTruthy();
    await call(app, 'POST', `/api/whatsapp/messages/${sent[3].id}/pin`, julya, { pinned: false });
    expect(sim.ops.at(-1)).toMatchObject({ op: 'pin', value: 0 });
    // Prazo que não existe no WhatsApp: recusa.
    expect((await call(app, 'POST', `/api/whatsapp/messages/${sent[0].id}/pin`, julya, { pinned: true, seconds: 60 })).statusCode).toBe(400);
  });

  it('a cliente fixou uma mensagem: aparece fixada no sistema; desafixou, sai', async () => {
    const id = await conversation();
    await webhook([{ kind: 'pin', targetId: 'S-1', seconds: 604_800 }]);
    expect((await messages(id))[0].pinned).toBe(true);
    await webhook([{ kind: 'pin', targetId: 'S-1', seconds: 0 }]);
    expect((await messages(id))[0].pinned).toBe(false);
  });

  it('fixada com prazo vencido deixa de aparecer como fixada', async () => {
    const id = await conversation();
    const [m] = await messages(id);
    await call(app, 'POST', `/api/whatsapp/messages/${m.id}/pin`, julya, { pinned: true });
    await db.query(`UPDATE messages SET pin_until = now() - interval '1 minute' WHERE id = $1`, [m.id]);
    expect((await messages(id))[0].pinned).toBe(false);
  });

  it('encaminhar: vai com o selo "Encaminhada" e sem a assinatura; a recebida encaminhada aparece com o selo', async () => {
    const id = await conversation();
    const original = await send(id, 'Promoção de henna');
    await call(app, 'POST', `/api/whatsapp/messages/${original.id}/forward`, julya, { conversationIds: [id] });
    expect(sim.sent.at(-1)).toMatchObject({ text: 'Promoção de henna', forwarded: true });
    expect((await messages(id)).at(-1)).toMatchObject({ body: 'Promoção de henna', forwarded: true });
    await incoming('Olha isso', { forwarded: true });
    expect((await messages(id)).at(-1)).toMatchObject({ body: 'Olha isso', forwarded: true });
  });

  it('apagar para todos vale até 2 dias e 12 horas, como no WhatsApp', async () => {
    const id = await conversation();
    const m = await send(id, 'ops');
    await db.query(`UPDATE messages SET created_at = now() - interval '59 hours' WHERE id = $1`, [m.id]);
    expect((await call(app, 'POST', `/api/whatsapp/messages/${m.id}/delete`, julya)).statusCode).toBe(200);
    const n = await send(id, 'velha');
    await db.query(`UPDATE messages SET created_at = now() - interval '61 hours' WHERE id = $1`, [n.id]);
    expect((await call(app, 'POST', `/api/whatsapp/messages/${n.id}/delete`, julya)).statusCode).toBe(400);
  });
});

describe('envio', () => {
  it('localização: vai como pino no mapa e fica na conversa', async () => {
    const id = await conversation();
    const res = await call(app, 'POST', `/api/whatsapp/conversations/${id}/location`, julya, { lat: -21.7615, lng: -43.3496, name: 'Browtique', address: 'Rua Halfeld, 525' });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ type: 'localizacao', body: '-21.7615,-43.3496\nBrowtique · Rua Halfeld, 525', status: 'enviada' });
    expect(sim.sent.at(-1)!.text).toContain('[localização] -21.7615,-43.3496');
    expect((await call(app, 'POST', `/api/whatsapp/conversations/${id}/location`, julya, { lat: 200, lng: 0 })).statusCode).toBe(400);
  });

  it('ver uma vez e vídeo redondo pelo campo de anexar', async () => {
    const id = await conversation();
    const foto = await upload(id, { caption: 'surpresa', viewOnce: '1' }, { name: 'f.jpg', type: 'image/jpeg', data: JPEG });
    expect(foto.statusCode).toBe(201);
    expect(foto.json()).toMatchObject({ viewOnce: true });
    expect(sim.sent.at(-1)!.media).toMatchObject({ kind: 'imagem', viewOnce: true });
    const video = await upload(id, { caption: 'ignorada', round: '1' }, { name: 'v.mp4', type: 'video/mp4', data: Buffer.from('video') });
    expect(video.statusCode).toBe(201);
    expect(sim.sent.at(-1)).toMatchObject({ text: '', media: { kind: 'video', round: true } });
    // Documento não pode ser "ver uma vez".
    expect((await upload(id, { viewOnce: '1' }, { name: 'a.pdf', type: 'application/pdf', data: Buffer.from('%PDF') })).statusCode).toBe(400);
  });
});

describe('busca, abas do painel e histórico', () => {
  it('busca em todas as mensagens da conversa e abre direto num resultado antigo', async () => {
    const id = await conversation();
    await incoming('quero marcar henna', { at: '2026-01-10T12:00:00Z' });
    for (let i = 0; i < 60; i++) await incoming(`mensagem ${i}`);
    const hits = (await call(app, 'GET', `/api/whatsapp/conversations/${id}/search?q=HENNA`, julya)).json();
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ body: 'quero marcar henna', direction: 'in' });
    // As 50 da tela não têm a antiga; "since" traz tudo desde ela.
    expect((await messages(id)).some((m: { id: string }) => m.id === hits[0].id)).toBe(false);
    const latest = await messages(id);
    const since = await messages(id, `?since=${hits[0].id}&before=${encodeURIComponent(latest[0].createdAt)}`);
    expect(since[0].id).toBe(hits[0].id);
    expect((await call(app, 'GET', `/api/whatsapp/conversations/${id}/search?q=a`, julya)).statusCode).toBe(400);
  });

  it('abas: fotos e vídeos, documentos e links', async () => {
    const id = await conversation();
    await upload(id, {}, { name: 'f.jpg', type: 'image/jpeg', data: JPEG });
    await upload(id, {}, { name: 'contrato.pdf', type: 'application/pdf', data: Buffer.from('%PDF') });
    await incoming('olha https://browtique.com.br/henna');
    const tab = async (kind: string) => (await call(app, 'GET', `/api/whatsapp/conversations/${id}/attachments?kind=${kind}`, julya)).json();
    expect(await tab('midia')).toMatchObject([{ type: 'imagem' }]);
    expect(await tab('docs')).toMatchObject([{ type: 'documento', media: { name: 'contrato.pdf' } }]);
    expect(await tab('links')).toMatchObject([{ body: 'olha https://browtique.com.br/henna' }]);
  });

  it('histórico: grupo entra como grupo e a foto antiga é baixada quando a equipe pede', async () => {
    await webhook([
      { kind: 'message', group: '120363000000000001@g.us', phone: '5532991181088', contactName: 'Turma', providerMessageId: 'H-1', text: 'oi grupo', history: true },
      {
        kind: 'message',
        phone: '5532991181088',
        providerMessageId: 'H-2',
        text: '',
        history: true,
        media: undefined,
        mediaRef: JPEG.toString('base64'),
      },
    ]);
    expect((await list('?filter=grupos'))[0]).toMatchObject({ isGroup: true });
    const id = (await list()).find((c: { isGroup: boolean }) => !c.isGroup).id;
    const [old] = await messages(id);
    expect(old).toMatchObject({ mediaPending: true, media: null });
    const got = (await call(app, 'POST', `/api/whatsapp/messages/${old.id}/download`, julya)).json();
    expect(got).toMatchObject({ mediaPending: false });
    expect(got.media.mime).toBe('image/jpeg');
  });
});

describe('etiquetas do WhatsApp Business', () => {
  it('criar, pôr numa conversa, tirar e apagar vão para o celular', async () => {
    const id = await conversation();
    const tag = (await call(app, 'POST', '/api/whatsapp/tags', julya, { name: 'vip', color: 'dourado' })).json();
    const created = sim.ops.find((o) => o.op === 'label');
    expect(created).toMatchObject({ value: { name: 'VIP', color: 7 } });
    const labelId = created!.target;
    await call(app, 'PUT', `/api/whatsapp/conversations/${id}/tags`, julya, { tagIds: [tag.id] });
    expect(sim.ops.at(-1)).toMatchObject({ op: 'label-chat', target: labelId, value: true });
    await call(app, 'PUT', `/api/whatsapp/conversations/${id}/tags`, julya, { tagIds: [] });
    expect(sim.ops.at(-1)).toMatchObject({ op: 'label-chat', target: labelId, value: false });
    await call(app, 'DELETE', `/api/whatsapp/tags/${tag.id}`, julya);
    expect(sim.ops.at(-1)).toMatchObject({ op: 'label', value: { id: labelId, deleted: true } });
  });

  it('etiqueta criada e colocada no celular aparece no sistema', async () => {
    const id = await conversation();
    await webhook([{ kind: 'label', labelId: '3', name: 'Pagamento pendente', color: 2 }]);
    await webhook([{ kind: 'label-chat', phone: '5532991181088', labelId: '3', add: true }]);
    expect((await list())[0].tags).toMatchObject([{ name: 'PAGAMENTO PENDENTE', color: 'dourado' }]);
    await webhook([{ kind: 'label-chat', phone: '5532991181088', labelId: '3', add: false }]);
    expect((await list())[0].tags).toEqual([]);
    await webhook([{ kind: 'label', labelId: '3', name: 'Pagamento pendente', color: 2, deleted: true }]);
    expect((await call(app, 'GET', '/api/whatsapp/tags', julya)).json()).toEqual([]);
    expect(id).toBeTruthy();
  });
});

describe('leitura do formato do WhatsApp (Baileys)', () => {
  it('encaminhada, ver uma vez e fixar/desafixar', () => {
    expect(isForwarded({ extendedTextMessage: { text: 'x', contextInfo: { isForwarded: true, forwardingScore: 1 } } })).toBe(true);
    expect(isForwarded({ conversation: 'x' })).toBe(false);
    expect(isViewOnce({ viewOnceMessageV2: { message: { imageMessage: {} } } })).toBe(true);
    expect(isViewOnce({ imageMessage: { viewOnce: true } })).toBe(true);
    expect(isViewOnce({ imageMessage: {} })).toBe(false);
    expect(specialOf({ pinInChatMessage: { key: { id: 'A' }, type: 1 }, messageContextInfo: { messageAddOnDurationInSecs: 86400 } })).toEqual({
      kind: 'pin',
      targetId: 'A',
      seconds: 86400,
    });
    expect(specialOf({ pinInChatMessage: { key: { id: 'A' }, type: 2 } })).toEqual({ kind: 'pin', targetId: 'A', seconds: 0 });
  });

  it('estrela e mudanças da conversa vindas do celular', () => {
    expect(toStatusEvents([{ key: { id: 'M' }, update: { starred: true } }])).toEqual([{ kind: 'star', targetId: 'M', starred: true }]);
    const phoneOf = (jid: string) => (jid.startsWith('5532') ? '+5532991181088' : null);
    expect(
      toChatEvents(
        [
          { id: '5532991181088@s.whatsapp.net', pinned: 1734000000, unreadCount: -1 },
          { id: '5532991181088@s.whatsapp.net', archived: false, muteEndTime: -1 },
          { id: '5532991181088@s.whatsapp.net', unreadCount: 3 },
          { id: 'x@s.whatsapp.net', pinned: null },
        ],
        phoneOf,
      ),
    ).toEqual([
      { kind: 'chat', phone: '+5532991181088', pinned: true, unread: true },
      { kind: 'chat', phone: '+5532991181088', archived: false, mutedUntil: 'sempre' },
    ]);
  });
});
