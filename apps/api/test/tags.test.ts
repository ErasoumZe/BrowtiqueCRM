import type { Conversation, Tag } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import { call, loginAs, makeTestApp, seedUser } from './helpers';

let app: FastifyInstance;
let db: Db;
let julya: string;

beforeEach(async () => {
  ({ app, db } = await makeTestApp());
  await seedUser(db, { name: 'Julya', email: 'julya@browtique.test', screens: ['whatsapp', 'funil'] });
  julya = await loginAs(app, 'julya@browtique.test');
  for (const [phone, name] of [['5532991110001', 'Ana'], ['5532991110002', 'Bia']])
    await app.inject({
      method: 'POST',
      url: '/api/whatsapp/webhook/segredo-de-teste',
      payload: [{ kind: 'message', phone, contactName: name, providerMessageId: `T-${phone}`, text: 'Oi' }],
    });
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const list = (qs = '') => call(app, 'GET', `/api/whatsapp/conversations${qs}`, julya).then((r) => r.json() as Conversation[]);

describe('etiquetas e abas do funil no WhatsApp', () => {
  it('cria etiqueta em maiúsculas, marca na conversa e filtra', async () => {
    const tag = (await call(app, 'POST', '/api/whatsapp/tags', julya, { name: 'Tráfego pago', color: 'azul' })).json() as Tag;
    expect(tag.name).toBe('TRÁFEGO PAGO');
    expect((await call(app, 'POST', '/api/whatsapp/tags', julya, { name: 'tráfego pago' })).statusCode).toBe(409);
    const ana = (await list()).find((c) => c.contactName === 'Ana')!;
    const updated = (await call(app, 'PUT', `/api/whatsapp/conversations/${ana.id}/tags`, julya, { tagIds: [tag.id] })).json() as Conversation;
    expect(updated.tags).toEqual([{ id: tag.id, name: 'TRÁFEGO PAGO', color: 'azul' }]);
    expect((await list(`?tagId=${tag.id}`)).map((c) => c.contactName)).toEqual(['Ana']);
    expect((await call(app, 'GET', '/api/whatsapp/tags', julya)).json()[0].count).toBe(1);
  });

  it('abas do funil com contador e filtro por etapa', async () => {
    const tabs = (await call(app, 'GET', '/api/whatsapp/stage-tabs', julya)).json();
    const novo = tabs.find((t: { name: string }) => t.name === 'Novo contato');
    expect(novo.count).toBe(2); // conversa nova entra no funil sozinha
    expect((await list(`?stageId=${novo.id}`))).toHaveLength(2);
    const other = tabs.find((t: { name: string }) => t.name !== 'Novo contato');
    expect((await list(`?stageId=${other.id}`))).toHaveLength(0);
  });
});
