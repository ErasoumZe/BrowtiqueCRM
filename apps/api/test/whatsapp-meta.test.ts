import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../src/db/db';
import { createMetaProvider } from '../src/modules/whatsapp/meta';
import { call, loginAs, makeTestApp, seedUser } from './helpers';

let app: FastifyInstance;
let db: Db;
let julya: string;

const meta = createMetaProvider({
  accessToken: 't',
  phoneNumberId: '1111',
  verifyToken: 'verifica-123',
  appSecret: 'segredo-app',
  graphVersion: 'v23.0',
  fetchImpl: (async () => new Response(JSON.stringify({ messages: [{ id: 'wamid.OUT' }] }))) as unknown as typeof fetch,
});

beforeEach(async () => {
  ({ app, db } = await makeTestApp(undefined, meta));
  await seedUser(db, { name: 'Julya', email: 'julya@browtique.test', screens: ['whatsapp'] });
  julya = await loginAs(app, 'julya@browtique.test');
});
afterEach(async () => {
  await app.close();
  await db.close();
});

// Corpo exato como a Meta manda (espaços incluídos): a assinatura é sobre os bytes, não sobre o JSON.
const raw = `{ "object": "whatsapp_business_account", "entry": [ { "changes": [ { "field": "messages", "value": {
  "metadata": { "phone_number_id": "1111" },
  "contacts": [ { "wa_id": "553291181088", "profile": { "name": "Ana" } } ],
  "messages": [ { "from": "553291181088", "id": "wamid.IN", "type": "text", "text": { "body": "Oi!" } } ] } } ] } ] }`;
const sign = (body: string) => `sha256=${createHmac('sha256', 'segredo-app').update(body).digest('hex')}`;
const post = (body: string, signature?: string) =>
  app.inject({
    method: 'POST',
    url: '/api/whatsapp/webhook/segredo-de-teste',
    headers: { 'content-type': 'application/json', ...(signature ? { 'x-hub-signature-256': signature } : {}) },
    payload: body,
  });

it('Meta: responde o desafio de verificação do webhook', async () => {
  const ok = await app.inject({
    url: '/api/whatsapp/webhook/segredo-de-teste?hub.mode=subscribe&hub.verify_token=verifica-123&hub.challenge=987',
  });
  expect(ok.statusCode).toBe(200);
  expect(ok.body).toBe('987');
  const bad = await app.inject({ url: '/api/whatsapp/webhook/segredo-de-teste?hub.mode=subscribe&hub.verify_token=x&hub.challenge=1' });
  expect(bad.statusCode).toBe(403);
});

it('Meta: aceita webhook assinado e recusa sem assinatura válida', async () => {
  expect((await post(raw)).statusCode).toBe(401);
  expect((await post(raw, sign(`${raw} `))).statusCode).toBe(401);
  const res = await post(raw, sign(raw));
  expect(res.statusCode).toBe(200);
  expect(res.json()).toMatchObject({ saved: 1 });

  const list = (await call(app, 'GET', '/api/whatsapp/conversations', julya)).json();
  expect(list[0]).toMatchObject({ phone: '+5532991181088', contactName: 'Ana', unreadCount: 1 });
  const sent = await call(app, 'POST', `/api/whatsapp/conversations/${list[0].id}/messages`, julya, { text: 'Olá!' });
  expect(sent.json()).toMatchObject({ status: 'enviada' });
});
