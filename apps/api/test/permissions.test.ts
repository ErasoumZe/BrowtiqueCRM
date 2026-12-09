import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import { requireScreen } from '../src/modules/auth/guards';
import { loginAs, makeTestApp, seedUser } from './helpers';

let app: FastifyInstance;
let db: Db;
let admin: string;
let adminId: string;
let julyaId: string;

beforeEach(async () => {
  ({ app, db } = await makeTestApp());
  app.get('/api/_teste/clientes', async (req) => {
    requireScreen(req, 'clientes');
    return { ok: true };
  });
  adminId = await seedUser(db, { name: 'Loren', email: 'loren@browtique.test', role: 'admin' });
  julyaId = await seedUser(db, { name: 'Julya', email: 'julya@browtique.test', screens: ['agenda'] });
  admin = await loginAs(app, 'loren@browtique.test');
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const toggle = (cookie: string, userId: string, screen: string, enabled: boolean) =>
  app.inject({
    method: 'PUT',
    url: '/api/permissions',
    headers: { cookie },
    payload: { userId, screen, enabled },
  });

describe('GET /api/permissions', () => {
  it('mostra a grade com telas e usuárias', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/permissions', headers: { cookie: admin } });
    expect(res.statusCode).toBe(200);
    const view = res.json();
    expect(view.screens[0]).toEqual({ id: 'agenda', label: 'Agenda' });
    expect(view.users).toEqual([
      { id: julyaId, name: 'Julya', role: 'user', active: true, screens: ['agenda'], agendaAll: false, professional: null },
      {
        id: adminId,
        name: 'Loren',
        role: 'admin',
        active: true,
        screens: ['agenda', 'clientes', 'ficha_clinica', 'servicos_horarios', 'financeiro', 'estoque', 'whatsapp', 'funil'],
        agendaAll: true,
        professional: null,
      },
    ]);
  });

  it('usuária comum não abre a grade', async () => {
    const julya = await loginAs(app, 'julya@browtique.test');
    const res = await app.inject({ method: 'GET', url: '/api/permissions', headers: { cookie: julya } });
    expect(res.statusCode).toBe(403);
  });
});

describe('PUT /api/permissions', () => {
  it('liga e desliga a tela com efeito na próxima requisição', async () => {
    const julya = await loginAs(app, 'julya@browtique.test');
    const get = () =>
      app.inject({ method: 'GET', url: '/api/_teste/clientes', headers: { cookie: julya } });

    expect((await get()).statusCode).toBe(403);

    const on = await toggle(admin, julyaId, 'clientes', true);
    expect(on.statusCode).toBe(200);
    expect(on.json().users[0].screens).toEqual(['agenda', 'clientes']);
    expect((await get()).statusCode).toBe(200);

    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: julya } });
    expect(me.json().screens).toEqual(['agenda', 'clientes']);

    await toggle(admin, julyaId, 'clientes', false);
    expect((await get()).statusCode).toBe(403);
  });

  it('ligar duas vezes não duplica', async () => {
    await toggle(admin, julyaId, 'agenda', true);
    const { rows } = await db.query('SELECT 1 FROM user_permissions WHERE user_id = $1', [julyaId]);
    expect(rows).toHaveLength(1);
  });

  it('não mexe em permissões de admin', async () => {
    const res = await toggle(admin, adminId, 'agenda', false);
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('admin_has_all');
  });

  it('usuária comum não altera permissões', async () => {
    const julya = await loginAs(app, 'julya@browtique.test');
    expect((await toggle(julya, julyaId, 'clientes', true)).statusCode).toBe(403);
  });

  it('registra a mudança na auditoria', async () => {
    await toggle(admin, julyaId, 'clientes', true);
    const { rows } = await db.query<{ actor_user_id: string; target: string; details: unknown }>(
      `SELECT actor_user_id, target, details FROM audit_log WHERE action = 'permission.changed'`,
    );
    expect(rows).toEqual([
      { actor_user_id: adminId, target: julyaId, details: { screen: 'clientes', enabled: true } },
    ]);
  });
});
