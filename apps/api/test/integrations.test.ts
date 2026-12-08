import type { Webhook } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../src/db/db';
import { settleIntegrations } from '../src/modules/integrations/integrations.service';
import { call, loginAs, makeTestApp, seedUser } from './helpers';

let app: FastifyInstance;
let db: Db;
let admin: string;
let julya: string;
const realFetch = globalThis.fetch;
let outbound: { url: string; init: RequestInit }[];

beforeEach(async () => {
  ({ app, db } = await makeTestApp());
  await seedUser(db, { name: 'Loren', email: 'loren@browtique.test', role: 'admin' });
  await seedUser(db, { name: 'Julya', email: 'julya@browtique.test', screens: ['clientes'] });
  admin = await loginAs(app, 'loren@browtique.test');
  julya = await loginAs(app, 'julya@browtique.test');
  outbound = [];
  // Nada sai para a internet nos testes: o "fetch" só anota o que seria enviado.
  globalThis.fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    outbound.push({ url: String(url), init: init ?? {} });
    return new Response('ok', { status: 200 });
  }) as typeof fetch;
});
afterEach(async () => {
  await settleIntegrations();
  globalThis.fetch = realFetch;
  await app.close();
  await db.close();
});

describe('integrações', () => {
  it('webhook assinado recebe "cliente cadastrada"; só a admin configura; só https', async () => {
    expect((await call(app, 'POST', '/api/integrations/webhooks', julya, { url: 'https://exemplo.com/h', events: ['cliente_cadastrada'] })).statusCode).toBe(403);
    expect((await call(app, 'POST', '/api/integrations/webhooks', admin, { url: 'http://exemplo.com/h', events: ['cliente_cadastrada'] })).statusCode).toBe(400);
    const [hook] = (await call(app, 'POST', '/api/integrations/webhooks', admin, { url: 'https://exemplo.com/h', events: ['cliente_cadastrada'] })).json() as Webhook[];

    await call(app, 'POST', '/api/clients', julya, { name: 'Ana Souza', phone: '32991181088', birthDate: '1990-05-10', leadSource: 'Instagram' });
    await settleIntegrations();
    expect(outbound).toHaveLength(1);
    const body = String(outbound[0]!.init.body);
    expect(JSON.parse(body)).toMatchObject({ event: 'cliente_cadastrada', data: { name: 'Ana Souza', phone: '+5532991181088', leadSource: 'Instagram' } });
    const headers = outbound[0]!.init.headers as Record<string, string>;
    expect(headers['X-Browtique-Signature']).toBe(`sha256=${createHmac('sha256', hook!.secret).update(body).digest('hex')}`);
    expect((await call(app, 'GET', '/api/integrations/webhooks', admin)).json()[0]).toMatchObject({ lastStatus: 200, lastError: null });
  });

  it('API própria: chave aparece uma vez, lê clientes e deixa de valer ao revogar', async () => {
    await call(app, 'POST', '/api/clients', julya, { name: 'Ana Souza', phone: '32991181088', birthDate: '1990-05-10' });
    const { key, apiKey } = (await call(app, 'POST', '/api/integrations/api-keys', admin, { name: 'Planilha' })).json();
    expect(key).toMatch(/^btq_/);
    expect(apiKey.prefix).toBe(`${key.slice(0, 8)}…`);
    const read = (k: string) => app.inject({ method: 'GET', url: '/api/v1/clients', headers: { authorization: `Bearer ${k}` } });
    expect((await read('btq_errada')).statusCode).toBe(401);
    const res = await read(key);
    expect(res.json().items).toEqual([expect.objectContaining({ name: 'Ana Souza', phone: '+5532991181088' })]);
    await call(app, 'DELETE', `/api/integrations/api-keys/${apiKey.id}`, admin);
    expect((await read(key)).statusCode).toBe(401);
  });

  it('Meta Pixel: manda "Lead" com telefone em hash, só se ligado', async () => {
    await call(app, 'POST', '/api/clients', julya, { name: 'Bia', phone: '32988887777', birthDate: '1990-05-10' });
    await settleIntegrations();
    expect(outbound).toHaveLength(0);
    await call(app, 'PUT', '/api/integrations/meta-pixel', admin, { enabled: true, pixelId: '123', accessToken: 'tok', testEventCode: 'TEST1' });
    await call(app, 'POST', '/api/clients', julya, { name: 'Carla', phone: '32977776666', birthDate: '1990-05-10' });
    await settleIntegrations();
    expect(outbound[0]!.url).toContain('https://graph.facebook.com/v21.0/123/events');
    const sent = JSON.parse(String(outbound[0]!.init.body));
    expect(sent.data[0]).toMatchObject({ event_name: 'Lead', action_source: 'system_generated' });
    expect(sent.data[0].user_data.ph[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(sent)).not.toContain('977776666');
    expect(sent.test_event_code).toBe('TEST1');
  });

  it('backup sem senhas e contatos em .vcf', async () => {
    await call(app, 'POST', '/api/clients', julya, { name: 'Ana Souza', phone: '32991181088', birthDate: '1990-05-10', email: 'ana@exemplo.com' });
    const b = await call(app, 'GET', '/api/export/backup.json', admin);
    expect(b.statusCode).toBe(200);
    const data = b.json();
    expect(data.tabelas.clients).toHaveLength(1);
    expect(JSON.stringify(data.tabelas.users)).not.toContain('password_hash');
    expect(data.tabelas.sessions).toBeUndefined();
    const vcf = await call(app, 'GET', '/api/export/contacts.vcf', admin);
    expect(vcf.body).toContain('FN:Ana Souza\r\nN:Ana Souza;;;;\r\nTEL;TYPE=CELL:+5532991181088\r\nEMAIL:ana@exemplo.com\r\nBDAY:1990-05-10');
    expect((await call(app, 'GET', '/api/export/backup.json', julya)).statusCode).toBe(403);
  });
});
