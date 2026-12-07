import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import { loginAs, makeTestApp, seedUser } from './helpers';

let app: FastifyInstance;
let db: Db;
let admin: string;

beforeEach(async () => {
  ({ app, db } = await makeTestApp());
  await seedUser(db, { email: 'loren@browtique.test', role: 'admin' });
  await seedUser(db, { email: 'julya@browtique.test', screens: ['clientes'] });
  admin = await loginAs(app, 'loren@browtique.test');
  await app.inject({
    method: 'POST',
    url: '/api/clients',
    headers: { cookie: admin },
    payload: { name: 'Ana Cadastrada', phone: '32991181088', birthDate: '1990-05-10' },
  });
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const rows = [
  { line: 2, name: 'Ana do WaSeller', phone: '(32) 99118-1088', cpf: '529.982.247-25' },
  { line: 3, name: 'Bia', phone: '32988887777' },
  { line: 4, name: 'Bia de novo', phone: '+55 32 98888-7777' },
  { line: 5, name: '', phone: '32977776666' },
  { line: 6, name: 'Carla', phone: '123' },
  { line: 7, name: 'Dani', phone: '32966665555', cpf: 'xxx' },
];

const send = (url: string, cookie = admin) =>
  app.inject({ method: 'POST', url, headers: { cookie }, payload: { rows } });

describe('importação', () => {
  it('preview resume sem gravar', async () => {
    const res = await send('/api/clients/import/preview');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      toCreate: 2,
      toMerge: 1,
      duplicatesInFile: 1,
      invalid: [
        { line: 5, reason: 'Nome vazio.' },
        { line: 6, reason: 'Telefone inválido.' },
      ],
    });
    const { rows: clients } = await db.query('SELECT 1 FROM clients');
    expect(clients).toHaveLength(1);
  });

  it('importa, junta pelo telefone e preenche CPF vazio', async () => {
    const res = await send('/api/clients/import');
    expect(res.json()).toMatchObject({ toCreate: 2, toMerge: 1 });
    const { rows: clients } = await db.query<{ name: string; phone: string; cpf: string | null }>(
      'SELECT name, phone, cpf FROM clients ORDER BY phone',
    );
    expect(clients).toEqual([
      { name: 'Dani', phone: '+5532966665555', cpf: null },
      { name: 'Bia', phone: '+5532988887777', cpf: null },
      { name: 'Ana Cadastrada', phone: '+5532991181088', cpf: '52998224725' },
    ]);
    const audit = await db.query<{ details: unknown }>(
      `SELECT details FROM audit_log WHERE action = 'clients.imported'`,
    );
    expect(audit.rows[0]?.details).toEqual({ created: 2, merged: 1 });
  });

  it('importar de novo não duplica', async () => {
    await send('/api/clients/import');
    const again = await send('/api/clients/import');
    expect(again.json()).toMatchObject({ toCreate: 0, toMerge: 3 });
  });

  it('é só para admin', async () => {
    const julya = await loginAs(app, 'julya@browtique.test');
    expect((await send('/api/clients/import/preview', julya)).statusCode).toBe(403);
  });

  it('recusa mais de 5.000 linhas', async () => {
    const big = Array.from({ length: 5001 }, (_, i) => ({ line: i + 2, name: 'A', phone: '1' }));
    const res = await app.inject({
      method: 'POST',
      url: '/api/clients/import/preview',
      headers: { cookie: admin },
      payload: { rows: big },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toBe('Máximo de 5.000 linhas por importação.');
  });
});
