import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import { call, loginAs, makeTestApp, multipartBody, seedUser } from './helpers';

let app: FastifyInstance;
let db: Db;
let gestora: string;
let recepcao: string;
let semAcesso: string;

beforeEach(async () => {
  ({ app, db } = await makeTestApp());
  await seedUser(db, { email: 'gestora@browtique.test', screens: ['servicos_horarios'] });
  await seedUser(db, { email: 'recepcao@browtique.test', screens: ['agenda'] });
  await seedUser(db, { email: 'nada@browtique.test', screens: ['clientes'] });
  gestora = await loginAs(app, 'gestora@browtique.test');
  recepcao = await loginAs(app, 'recepcao@browtique.test');
  semAcesso = await loginAs(app, 'nada@browtique.test');
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const req = (method: 'GET' | 'POST' | 'PATCH' | 'PUT', url: string, cookie: string, payload?: unknown) =>
  call(app, method, url, cookie, payload);

async function service(name = 'Design', durationMin = 40, priceCents = 6000) {
  return (await req('POST', '/api/services', gestora, { name, durationMin, priceCents })).json();
}

describe('serviços', () => {
  it('cria, lista e edita', async () => {
    const design = await service();
    expect(design).toMatchObject({ name: 'Design', durationMin: 40, priceCents: 6000, active: true });
    const patched = await req('PATCH', `/api/services/${design.id}`, gestora, { priceCents: 6500 });
    expect(patched.json().priceCents).toBe(6500);
    const list = await req('GET', '/api/services', recepcao);
    expect(list.json().map((s: { name: string }) => s.name)).toEqual(['Design']);
  });

  it('só quem tem Serviços e horários altera; a agenda só lê', async () => {
    const res = await req('POST', '/api/services', recepcao, { name: 'X', durationMin: 30, priceCents: 0 });
    expect(res.statusCode).toBe(403);
    expect((await req('GET', '/api/services', semAcesso)).statusCode).toBe(403);
  });
});

describe('profissionais', () => {
  it('cria com os serviços que faz e troca a lista', async () => {
    const design = await service('Design');
    const buco = await service('Buço', 15, 2000);
    const res = await req('POST', '/api/professionals', gestora, {
      name: 'Yara',
      serviceIds: [design.id, buco.id],
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().serviceIds.sort()).toEqual([design.id, buco.id].sort());

    const patched = await req('PATCH', `/api/professionals/${res.json().id}`, gestora, {
      serviceIds: [buco.id],
    });
    expect(patched.json().serviceIds).toEqual([buco.id]);

    const renamed = await req('PATCH', `/api/professionals/${res.json().id}`, gestora, {
      name: 'Yara S.',
    });
    expect(renamed.json()).toMatchObject({ name: 'Yara S.', serviceIds: [buco.id] });
  });

  it('recusa serviço inexistente', async () => {
    const res = await req('POST', '/api/professionals', gestora, {
      name: 'Yara',
      serviceIds: ['3f1c2a4e-8b6d-4c2a-9f1e-2b3c4d5e6f70'],
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toBe('Serviço não encontrado.');
  });
});

describe('expediente', () => {
  it('grava o do studio e o de cada profissional, substituindo o anterior', async () => {
    const yara = (await req('POST', '/api/professionals', gestora, { name: 'Yara', serviceIds: [] })).json();
    await req('PUT', '/api/hours/studio', gestora, [
      { weekday: 2, start: '09:00', end: '19:00' },
      { weekday: 3, start: '09:00', end: '19:00' },
    ]);
    await req('PUT', `/api/professionals/${yara.id}/hours`, gestora, [
      { weekday: 2, start: '09:00', end: '18:00' },
    ]);
    const replaced = await req('PUT', '/api/hours/studio', gestora, [
      { weekday: 6, start: '09:00', end: '14:00' },
    ]);
    expect(replaced.json()).toEqual({
      studio: [{ weekday: 6, start: '09:00', end: '14:00' }],
      professionals: { [yara.id]: [{ weekday: 2, start: '09:00', end: '18:00' }] },
    });
    expect((await req('GET', '/api/hours', recepcao)).statusCode).toBe(200);
  });

  it('valida os horários', async () => {
    const res = await req('PUT', '/api/hours/studio', gestora, [
      { weekday: 2, start: '19:00', end: '09:00' },
    ]);
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toBe('O fim precisa ser depois do início.');
  });
});

describe('foto da profissional', () => {
  const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
  const send = (cookie: string, id: string, data = JPEG, type = 'image/jpeg') => {
    const body = multipartBody({}, { name: 'foto.jpg', type, data });
    return app.inject({ method: 'POST', url: `/api/professionals/${id}/photo`, headers: { cookie, ...body.headers }, payload: body.payload });
  };

  it('envia, mostra na agenda e tira', async () => {
    const pro = (await call(app, 'POST', '/api/professionals', gestora, { name: 'Yara', serviceIds: [] })).json();
    expect(pro.photoUrl).toBeNull();
    const res = await send(gestora, pro.id);
    expect(res.statusCode).toBe(200);
    expect(res.json().photoUrl).toBe(`/api/professionals/${pro.id}/photo`);
    const photo = await call(app, 'GET', `/api/professionals/${pro.id}/photo`, recepcao);
    expect(photo.statusCode).toBe(200);
    expect(photo.headers['content-type']).toContain('image/jpeg');
    expect((await send(recepcao, pro.id)).statusCode).toBe(403);
    expect((await send(gestora, pro.id, Buffer.from('não é foto'), 'text/plain')).statusCode).toBe(400);
    const sem = await call(app, 'DELETE', `/api/professionals/${pro.id}/photo`, gestora);
    expect(sem.json().photoUrl).toBeNull();
    expect((await call(app, 'GET', `/api/professionals/${pro.id}/photo`, recepcao)).statusCode).toBe(404);
  });
});

describe('login da profissional', () => {
  it('a admin liga e desliga; não liga o mesmo login em duas; quem não é admin não muda', async () => {
    const adminId = await seedUser(db, { email: 'loren@browtique.test', role: 'admin' });
    const admin = await loginAs(app, 'loren@browtique.test');
    const julyaId = await seedUser(db, { email: 'julya@browtique.test', screens: ['agenda'] });
    const a = (await call(app, 'POST', '/api/professionals', gestora, { name: 'Julya', serviceIds: [] })).json();
    const b = (await call(app, 'POST', '/api/professionals', gestora, { name: 'Yara', serviceIds: [] })).json();
    expect(a.userId).toBeNull();
    expect((await call(app, 'PATCH', `/api/professionals/${a.id}`, gestora, { userId: julyaId })).statusCode).toBe(403);
    expect((await call(app, 'PATCH', `/api/professionals/${a.id}`, admin, { userId: julyaId })).json().userId).toBe(julyaId);
    const dup = await call(app, 'PATCH', `/api/professionals/${b.id}`, admin, { userId: julyaId });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().message).toContain('Julya');
    expect((await call(app, 'PATCH', `/api/professionals/${a.id}`, admin, { userId: null })).json().userId).toBeNull();
    expect((await call(app, 'PATCH', `/api/professionals/${b.id}`, admin, { userId: adminId })).json().userId).toBe(adminId);
  });
});
