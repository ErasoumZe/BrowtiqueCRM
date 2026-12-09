import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import { call, loginAs, makeTestApp, multipartBody, seedUser } from './helpers';

let app: FastifyInstance;
let db: Db;
let admin: string;
let julya: string;
let raissa: string;
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);

beforeEach(async () => {
  ({ app, db } = await makeTestApp());
  await seedUser(db, { email: 'loren@browtique.test', role: 'admin' });
  await seedUser(db, { email: 'julya@browtique.test', name: 'Julya', screens: ['agenda'] });
  await seedUser(db, { email: 'raissa@browtique.test', screens: [] });
  admin = await loginAs(app, 'loren@browtique.test');
  julya = await loginAs(app, 'julya@browtique.test');
  raissa = await loginAs(app, 'raissa@browtique.test');
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const send = (cookie: string, fields: Record<string, string>, data = JPEG, type = 'image/jpeg') => {
  const body = multipartBody(fields, { name: 'foto.jpg', type, data });
  return app.inject({ method: 'POST', url: '/api/gallery', headers: { cookie, ...body.headers }, payload: body.payload });
};

describe('galeria do studio', () => {
  it('a equipe envia por álbum, todas veem; só quem enviou ou a admin apaga', async () => {
    const r = await send(julya, { album: 'Eventos', caption: 'Inauguração' });
    expect(r.statusCode).toBe(201);
    const foto = r.json();
    expect(foto).toMatchObject({ album: 'Eventos', caption: 'Inauguração', author: { name: 'Julya' } });
    await send(admin, {});
    expect((await call(app, 'GET', '/api/gallery', raissa)).json()).toHaveLength(2);
    expect((await call(app, 'GET', '/api/gallery?album=Eventos', raissa)).json()).toHaveLength(1);
    const file = await call(app, 'GET', foto.url, raissa);
    expect(file.statusCode).toBe(200);
    expect(file.headers['content-type']).toBe('image/jpeg');
    expect((await send(julya, {}, Buffer.from('texto'), 'text/plain')).statusCode).toBe(400);
    expect((await call(app, 'PATCH', `/api/gallery/${foto.id}`, julya, { caption: 'Festa' })).json().caption).toBe('Festa');
    expect((await call(app, 'DELETE', `/api/gallery/${foto.id}`, raissa)).statusCode).toBe(403);
    expect((await call(app, 'DELETE', `/api/gallery/${foto.id}`, admin)).json()).toEqual({ ok: true });
    expect((await call(app, 'GET', foto.url, raissa)).statusCode).toBe(404);
    expect((await call(app, 'GET', '/api/gallery')).statusCode).toBe(401);
  });
});
