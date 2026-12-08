import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import { toCsv } from '../src/http/csv';
import { call, loginAs, makeTestApp, seedUser } from './helpers';

let app: FastifyInstance;
let db: Db;
let admin: string;
let julya: string;

beforeEach(async () => {
  ({ app, db } = await makeTestApp());
  await seedUser(db, { name: 'Loren', email: 'loren@browtique.test', role: 'admin' });
  await seedUser(db, { name: 'Julya', email: 'julya@browtique.test', screens: ['clientes', 'whatsapp', 'funil'] });
  admin = await loginAs(app, 'loren@browtique.test');
  julya = await loginAs(app, 'julya@browtique.test');
});
afterEach(async () => {
  await app.close();
  await db.close();
});

describe('planilhas e perfil', () => {
  it('CSV com ";", BOM e sem fórmula injetada', () => {
    expect(toCsv(['A', 'B'], [['x;y', '=1+1']])).toBe('﻿A;B\r\n"x;y";\'=1+1');
  });

  it('cliente com e-mail, cidade e origem; exportação só para a admin', async () => {
    const res = await call(app, 'POST', '/api/clients', julya, {
      name: 'Ana Souza',
      phone: '32991181088',
      birthDate: '1990-05-10',
      email: 'ana@exemplo.com',
      city: 'Juiz de Fora',
      leadSource: 'Instagram',
    });
    expect(res.json()).toMatchObject({ email: 'ana@exemplo.com', city: 'Juiz de Fora', leadSource: 'Instagram' });
    expect((await call(app, 'POST', '/api/clients', julya, { name: 'Bia', phone: '32988887777', birthDate: '1990-05-10', email: 'x' })).statusCode).toBe(400);
    const patched = await call(app, 'PATCH', `/api/clients/${res.json().id}`, julya, { city: '' });
    expect(patched.json().city).toBeNull();

    expect((await call(app, 'GET', '/api/export/clients.csv', julya)).statusCode).toBe(403);
    const csv = await call(app, 'GET', '/api/export/clients.csv', admin);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.body).toContain('Nome;Telefone;Nascimento');
    expect(csv.body).toContain('Ana Souza;+5532991181088;10/05/1990;;ana@exemplo.com;;Instagram');
  });

  it('funil exporta as etapas; conversa pode voltar a "não lida"', async () => {
    await app.inject({
      method: 'POST',
      url: '/api/whatsapp/webhook/segredo-de-teste',
      payload: [{ kind: 'message', phone: '5532991181088', contactName: 'Bia', providerMessageId: 'E1', text: 'Oi' }],
    });
    const [f] = (await call(app, 'GET', '/api/funnels', julya)).json();
    const csv = await call(app, 'GET', `/api/export/funnels/${f.id}.csv`, julya);
    expect(csv.statusCode).toBe(200);
    expect(csv.body).toContain('Novo contato;Bia;+5532991181088');

    const [conv] = (await call(app, 'GET', '/api/whatsapp/conversations', julya)).json();
    await call(app, 'POST', `/api/whatsapp/conversations/${conv.id}/read`, julya);
    await call(app, 'POST', `/api/whatsapp/conversations/${conv.id}/unread`, julya);
    expect((await call(app, 'GET', '/api/whatsapp/conversations', julya)).json()[0].unreadCount).toBe(1);
  });
});
