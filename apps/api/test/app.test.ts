import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import { makeTestApp } from './helpers';

let app: FastifyInstance;
let db: Db;

beforeEach(async () => {
  ({ app, db } = await makeTestApp());
});
afterEach(async () => {
  await app.close();
  await db.close();
});

describe('app', () => {
  it('responde o health check', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
  });

  it('responde 404 em JSON para rota de API inexistente', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/nao-existe' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ code: 'not_found', message: 'Rota não encontrada.' });
  });
});
