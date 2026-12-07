import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import { loginAs, makeTestApp, seedUser, TEST_PASSWORD } from './helpers';

let app: FastifyInstance;
let db: Db;
let admin: string;
let adminId: string;

beforeEach(async () => {
  ({ app, db } = await makeTestApp());
  adminId = await seedUser(db, { name: 'Loren', email: 'loren@browtique.test', role: 'admin' });
  admin = await loginAs(app, 'loren@browtique.test');
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const tokenFrom = (inviteUrl: string) => inviteUrl.split('/convite/')[1]!;

describe('acesso', () => {
  it('sem login responde 401 e usuária comum responde 403', async () => {
    await seedUser(db, { email: 'julya@browtique.test' });
    const julya = await loginAs(app, 'julya@browtique.test');
    expect((await app.inject({ method: 'GET', url: '/api/users' })).statusCode).toBe(401);
    const res = await app.inject({ method: 'GET', url: '/api/users', headers: { cookie: julya } });
    expect(res.statusCode).toBe(403);
  });
});

describe('criar usuária', () => {
  it('devolve a usuária e o link de convite', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/users',
      headers: { cookie: admin },
      payload: { name: 'Julya', email: 'Julya@Browtique.test', role: 'user' },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.user).toMatchObject({ name: 'Julya', email: 'julya@browtique.test', hasPassword: false });
    expect(body.inviteUrl).toMatch(/^http:\/\/app\.test\/convite\/[\w-]{43}$/);

    const accept = await app.inject({
      method: 'POST',
      url: '/api/auth/accept-invite',
      payload: { token: tokenFrom(body.inviteUrl), password: 'senha-da-julya' },
    });
    expect(accept.statusCode).toBe(200);
  });

  it('recusa e-mail repetido', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/users',
      headers: { cookie: admin },
      payload: { name: 'Outra', email: 'LOREN@browtique.test', role: 'user' },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('email_taken');
  });

  it('lista as usuárias por nome', async () => {
    await seedUser(db, { name: 'Ana', email: 'ana@browtique.test' });
    const res = await app.inject({ method: 'GET', url: '/api/users', headers: { cookie: admin } });
    expect(res.json().map((u: { name: string }) => u.name)).toEqual(['Ana', 'Loren']);
  });
});

describe('alterar usuária', () => {
  it('desativar derruba a sessão e bloqueia o login', async () => {
    const id = await seedUser(db, { email: 'julya@browtique.test' });
    const julya = await loginAs(app, 'julya@browtique.test');
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/users/${id}`,
      headers: { cookie: admin },
      payload: { active: false },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().active).toBe(false);
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: julya } });
    expect(me.statusCode).toBe(401);
    const again = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'julya@browtique.test', password: TEST_PASSWORD },
    });
    expect(again.statusCode).toBe(401);
  });

  it('não deixa remover a última admin', async () => {
    for (const payload of [{ role: 'user' }, { active: false }]) {
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/users/${adminId}`,
        headers: { cookie: admin },
        payload,
      });
      expect(res.statusCode).toBe(409);
      expect(res.json()).toEqual({
        code: 'last_admin',
        message: 'É preciso manter pelo menos uma administradora ativa.',
      });
    }
  });

  it('permite rebaixar uma admin quando existe outra', async () => {
    const otherId = await seedUser(db, { email: 'julya@browtique.test', role: 'admin' });
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/users/${otherId}`,
      headers: { cookie: admin },
      payload: { role: 'user' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().role).toBe('user');
  });

  it('recusa id inválido', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/users/abc',
      headers: { cookie: admin },
      payload: { active: false },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('validation');
  });

  it('responde 404 para usuária que não existe', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/users/3f1c2a4e-8b6d-4c2a-9f1e-2b3c4d5e6f70',
      headers: { cookie: admin },
      payload: { active: false },
    });
    expect(res.statusCode).toBe(404);
  });
});

describe('redefinir senha', () => {
  it('gera link que troca a senha', async () => {
    const id = await seedUser(db, { email: 'julya@browtique.test' });
    const res = await app.inject({
      method: 'POST',
      url: `/api/users/${id}/reset-link`,
      headers: { cookie: admin },
      payload: {},
    });
    expect(res.statusCode).toBe(200);
    await app.inject({
      method: 'POST',
      url: '/api/auth/accept-invite',
      payload: { token: tokenFrom(res.json().inviteUrl), password: 'senha-nova-456' },
    });
    expect(await loginAs(app, 'julya@browtique.test', 'senha-nova-456')).toMatch(/^sid=/);
  });

  it('grava auditoria da criação', async () => {
    await app.inject({
      method: 'POST',
      url: '/api/users',
      headers: { cookie: admin },
      payload: { name: 'Julya', email: 'julya@browtique.test', role: 'user' },
    });
    const { rows } = await db.query<{ actor_user_id: string; action: string }>(
      'SELECT actor_user_id, action FROM audit_log',
    );
    expect(rows).toEqual([{ actor_user_id: adminId, action: 'user.created' }]);
  });
});
