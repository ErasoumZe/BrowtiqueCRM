import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import { call, loginAs, makeTestApp, seedUser } from './helpers';

let app: FastifyInstance;
let db: Db;
let admin: string;
let julyaId: string;
let mariaId: string;

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

beforeEach(async () => {
  ({ app, db } = await makeTestApp());
  await seedUser(db, { email: 'loren@browtique.test', role: 'admin' });
  admin = await loginAs(app, 'loren@browtique.test');
  const design = (await call(app, 'POST', '/api/services', admin, { name: 'Design', durationMin: 40, priceCents: 5000 })).json().id;
  julyaId = (await call(app, 'POST', '/api/professionals', admin, { name: 'Julya', serviceIds: [design] })).json().id;
  mariaId = (await call(app, 'POST', '/api/clients', admin, { name: 'Maria Indicadora', phone: '32991110100', birthDate: '1990-01-01' })).json().id;
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const newClient = (name: string, phone: string, leadSource: string | null, referredById: string | null) =>
  call(app, 'POST', '/api/clients', admin, { name, phone, birthDate: '1995-05-05', leadSource, referredById });

describe('quem indicou', () => {
  it('guarda quem indicou com a segmentação Indicação ou Voucher e mostra o nome', async () => {
    const a = (await newClient('Ana', '32991110101', 'Indicação', mariaId)).json();
    expect(a.referredBy).toEqual({ id: mariaId, name: 'Maria Indicadora' });
    const b = (await newClient('Bia', '32991110102', 'Voucher', mariaId)).json();
    expect(b.referredBy?.id).toBe(mariaId);
  });

  it('com outra segmentação, "quem indicou" não é guardado; ao trocar a segmentação, some', async () => {
    const c = (await newClient('Cris', '32991110103', 'Instagram', mariaId)).json();
    expect(c.referredBy).toBeNull();
    const d = (await newClient('Duda', '32991110104', 'Indicação', mariaId)).json();
    const upd = (await call(app, 'PATCH', `/api/clients/${d.id}`, admin, { leadSource: 'TikTok' })).json();
    expect(upd.referredBy).toBeNull();
  });

  it('não aceita indicar a si mesma nem cliente que não existe', async () => {
    const self = await call(app, 'PATCH', `/api/clients/${mariaId}`, admin, { leadSource: 'Indicação', referredById: mariaId });
    expect(self.statusCode).toBe(400);
    const ghost = await newClient('Eva', '32991110105', 'Indicação', '00000000-0000-4000-8000-000000000000');
    expect(ghost.statusCode).toBe(400);
  });

  it('marcar horário com cliente nova também guarda quem indicou', async () => {
    const design = (await call(app, 'GET', '/api/services', admin)).json()[0].id;
    const week = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: '08:00', end: '20:00' }));
    await call(app, 'PUT', '/api/hours/studio', admin, week);
    await call(app, 'PUT', `/api/professionals/${julyaId}/hours`, admin, week);
    const res = await call(app, 'POST', '/api/appointments', admin, {
      newClient: { name: 'Fê Nova', phone: '32991110106', birthDate: '1999-09-09', leadSource: 'Voucher', referredById: mariaId },
      professionalId: julyaId,
      serviceId: design,
      date: '2027-03-02',
      time: '10:00',
    });
    expect(res.statusCode).toBe(201);
    const client = (await call(app, 'GET', `/api/clients/${res.json().client.id}`, admin)).json();
    expect(client.referredBy?.id).toBe(mariaId);
  });
});

describe('vouchers e contagem', () => {
  it('soma vouchers entregues, indicadas cadastradas e as que já vieram', async () => {
    const r1 = await call(app, 'POST', `/api/clients/${mariaId}/vouchers`, admin, { professionalId: julyaId, quantity: 5 });
    expect(r1.statusCode).toBe(201);
    await call(app, 'POST', `/api/clients/${mariaId}/vouchers`, admin, { professionalId: null, quantity: 2, givenOn: '2026-11-10' });
    const ana = (await newClient('Ana', '32991110101', 'Voucher', mariaId)).json();
    await newClient('Bia', '32991110102', 'Indicação', mariaId);
    // Ana veio (atendida); Bia ainda não.
    const design = (await call(app, 'GET', '/api/services', admin)).json()[0].id;
    await db.query(
      `INSERT INTO appointments (client_id, professional_id, service_id, starts_at, ends_at, status)
       VALUES ($1, $2, $3, now() - interval '2 hours', now() - interval '80 minutes', 'atendido')`,
      [ana.id, julyaId, design],
    );
    const s = (await call(app, 'GET', `/api/clients/${mariaId}/referrals`, admin)).json();
    expect(s).toMatchObject({ vouchers: 7, registered: 2, came: 1 });
    expect(s.handouts[0].professional?.name).toBe('Julya');
    expect(s.referred.find((x: { name: string }) => x.name === 'Ana').firstVisit).toBe(today());

    // Corrigir uma entrega lançada errado.
    const del = await call(app, 'DELETE', `/api/vouchers/${s.handouts[1].id}`, admin);
    expect(del.json().vouchers).toBe(5);
  });

  it('relatório do período: ranking e vouchers por profissional', async () => {
    await call(app, 'POST', `/api/clients/${mariaId}/vouchers`, admin, { professionalId: julyaId, quantity: 4 });
    await call(app, 'POST', `/api/clients/${mariaId}/vouchers`, admin, { professionalId: julyaId, quantity: 3, givenOn: '2025-01-10' });
    await newClient('Ana', '32991110101', 'Voucher', mariaId);
    const t = today();
    const rep = (await call(app, 'GET', `/api/referrals?from=${t.slice(0, 8)}01&to=${t}`, admin)).json();
    expect(rep.totals).toEqual({ vouchers: 4, registered: 1, came: 0 });
    expect(rep.ranking[0]).toMatchObject({ client: { name: 'Maria Indicadora' }, vouchers: 4, registered: 1, came: 0 });
    expect(rep.byProfessional).toEqual([{ professional: { id: julyaId, name: 'Julya' }, vouchers: 4 }]);
    expect((await call(app, 'GET', '/api/referrals?from=2026-02-01&to=2026-01-01', admin)).statusCode).toBe(400);
  });

  it('valida a quantidade', async () => {
    const res = await call(app, 'POST', `/api/clients/${mariaId}/vouchers`, admin, { professionalId: julyaId, quantity: 0 });
    expect(res.statusCode).toBe(400);
  });
});
