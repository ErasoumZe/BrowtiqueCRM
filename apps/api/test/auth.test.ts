import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import { insertUserToken } from '../src/modules/auth/auth.repo';
import { loginAs, makeTestApp, seedUser, TEST_PASSWORD } from './helpers';

let app: FastifyInstance;
let db: Db;

beforeEach(async () => {
  ({ app, db } = await makeTestApp());
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const login = (email: string, password: string) =>
  app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } });

describe('login', () => {
  it('devolve a usuária e grava o cookie de sessão', async () => {
    await seedUser(db, { name: 'Julya', email: 'julya@browtique.test', screens: ['agenda'] });
    const res = await login('Julya@Browtique.test', TEST_PASSWORD);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      name: 'Julya',
      email: 'julya@browtique.test',
      role: 'user',
      screens: ['agenda'],
    });
    const sid = res.cookies.find((c) => c.name === 'sid');
    expect(sid?.httpOnly).toBe(true);
    expect(sid?.sameSite).toBe('Lax');
  });

  it('admin recebe todas as telas', async () => {
    await seedUser(db, { email: 'loren@browtique.test', role: 'admin' });
    const res = await login('loren@browtique.test', TEST_PASSWORD);
    expect(res.json().screens).toEqual(['agenda', 'clientes', 'ficha_clinica', 'servicos_horarios', 'financeiro', 'estoque', 'whatsapp', 'funil']);
  });

  it('recusa senha errada', async () => {
    await seedUser(db, { email: 'julya@browtique.test' });
    const res = await login('julya@browtique.test', 'senha-errada-999');
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({
      code: 'invalid_credentials',
      message: 'E-mail ou senha incorretos.',
    });
  });

  it('recusa usuária desativada', async () => {
    await seedUser(db, { email: 'julya@browtique.test', active: false });
    expect((await login('julya@browtique.test', TEST_PASSWORD)).statusCode).toBe(401);
  });

  it('recusa corpo que não é JSON', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'content-type': 'text/plain' },
      payload: 'email=x',
    });
    expect(res.statusCode).toBe(415);
    expect(res.json().code).toBe('bad_request');
  });
});

describe('sessão', () => {
  it('me sem cookie responde 401', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/auth/me' });
    expect(res.statusCode).toBe(401);
    expect(res.json().code).toBe('unauthorized');
  });

  it('logout invalida o cookie', async () => {
    await seedUser(db, { email: 'julya@browtique.test' });
    const cookie = await loginAs(app, 'julya@browtique.test');
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } });
    expect(me.statusCode).toBe(200);
    await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie }, payload: {} });
    const after = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } });
    expect(after.statusCode).toBe(401);
  });
});

describe('convite', () => {
  const accept = (token: string, password: string) =>
    app.inject({ method: 'POST', url: '/api/auth/accept-invite', payload: { token, password } });

  it('define a senha e já entra', async () => {
    const id = await seedUser(db, { email: 'julya@browtique.test', password: null });
    const token = await insertUserToken(db, id, 72);
    const res = await accept(token, 'nova-senha-123');
    expect(res.statusCode).toBe(200);
    expect(res.json().email).toBe('julya@browtique.test');
    expect(res.cookies.some((c) => c.name === 'sid')).toBe(true);
    expect((await login('julya@browtique.test', 'nova-senha-123')).statusCode).toBe(200);
  });

  it('não aceita o mesmo link duas vezes', async () => {
    const id = await seedUser(db, { email: 'julya@browtique.test', password: null });
    const token = await insertUserToken(db, id, 72);
    await accept(token, 'nova-senha-123');
    const res = await accept(token, 'outra-senha-123');
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('invalid_token');
  });

  it('não aceita link expirado', async () => {
    const id = await seedUser(db, { email: 'julya@browtique.test', password: null });
    const token = await insertUserToken(db, id, 72);
    await db.query(`UPDATE user_tokens SET expires_at = now() - interval '1 minute'`);
    expect((await accept(token, 'nova-senha-123')).statusCode).toBe(400);
  });

  it('exige senha de 8 caracteres', async () => {
    const id = await seedUser(db, { email: 'julya@browtique.test', password: null });
    const token = await insertUserToken(db, id, 72);
    const res = await accept(token, 'curta');
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({
      code: 'validation',
      message: 'A senha precisa ter pelo menos 8 caracteres.',
    });
  });
});
