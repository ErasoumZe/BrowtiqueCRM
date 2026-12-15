import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import { call, loginAs, makeTestApp, seedUser } from './helpers';

let app: FastifyInstance;
let db: Db;
let admin: string;
let designId: string;
let profId: string;

beforeEach(async () => {
  ({ app, db } = await makeTestApp());
  await seedUser(db, { email: 'loren@browtique.test', role: 'admin' });
  admin = await loginAs(app, 'loren@browtique.test');
  designId = (await call(app, 'POST', '/api/services', admin, { name: 'Design', durationMin: 40, priceCents: 6000, returnDays: 20 })).json().id;
  profId = (await call(app, 'POST', '/api/professionals', admin, { name: 'Yara', serviceIds: [designId] })).json().id;
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const client = async (name: string, phone: string, birthDate = '1990-05-10') =>
  (await call(app, 'POST', '/api/clients', admin, { name, phone, birthDate, address: 'Rua Halfeld, 10', notes: 'Prefere de manhã' })).json();

/** Grava um atendimento direto no banco, `daysAgo` dias atrás (negativo = no futuro). */
let slot = 0;
const visit = async (clientId: string, daysAgo: number, status = 'atendido') => {
  slot += 1;
  await db.query(
    `INSERT INTO appointments (client_id, professional_id, service_id, starts_at, ends_at, status)
     VALUES ($1, $2, $3, now() - make_interval(days => $4::int, hours => $6::int),
             now() - make_interval(days => $4::int, hours => $6::int) + interval '40 minutes', $5)`,
    [clientId, profId, designId, daysAgo, status, slot],
  );
};

describe('cadastro', () => {
  it('guarda endereço e observação', async () => {
    const c = await client('Bia', '32991110001');
    expect(c).toMatchObject({ address: 'Rua Halfeld, 10', notes: 'Prefere de manhã' });
    const upd = (await call(app, 'PATCH', `/api/clients/${c.id}`, admin, { address: null, notes: 'Alergia a henna' })).json();
    expect(upd).toMatchObject({ address: null, notes: 'Alergia a henna' });
  });

  it('serviço guarda o retorno sugerido', async () => {
    const s = (await call(app, 'GET', '/api/services', admin)).json();
    expect(s[0].returnDays).toBe(20);
    const upd = (await call(app, 'PATCH', `/api/services/${designId}`, admin, { returnDays: null })).json();
    expect(upd.returnDays).toBeNull();
  });
});

describe('listas prontas', () => {
  it('sumidas: última visita antiga e nada marcado', async () => {
    const sumida = await client('Ana Sumida', '32991110002');
    const recente = await client('Bia Recente', '32991110003');
    const marcada = await client('Cris Marcada', '32991110004');
    await visit(sumida.id, 200);
    await visit(recente.id, 10);
    await visit(marcada.id, 200);
    await visit(marcada.id, -5, 'agendado');
    const res = await call(app, 'GET', '/api/clients/segment/sumidas?days=90', admin);
    expect(res.statusCode).toBe(200);
    expect(res.json().map((x: { client: { name: string } }) => x.client.name)).toEqual(['Ana Sumida']);
    expect(res.json()[0].lastVisit).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('retornos: pelo retorno do serviço (20 dias), com a data sugerida', async () => {
    const hora = await client('Duda Hora', '32991110005');
    const cedo = await client('Eva Cedo', '32991110006');
    await visit(hora.id, 25);
    await visit(cedo.id, 3);
    const res = (await call(app, 'GET', '/api/clients/segment/retornos', admin)).json();
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({ client: { name: 'Duda Hora' }, service: 'Design' });
    expect(res[0].dueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('aniversariantes do mês, em ordem de dia', async () => {
    await client('Fê Dia 20', '32991110007', '1991-03-20');
    await client('Gi Dia 05', '32991110008', '1992-03-05');
    await client('Hel Outro Mês', '32991110009', '1993-04-05');
    const res = (await call(app, 'GET', '/api/clients/segment/aniversariantes?month=3', admin)).json();
    expect(res.map((x: { client: { name: string } }) => x.client.name)).toEqual(['Gi Dia 05', 'Fê Dia 20']);
  });

  it('lista desconhecida responde 400', async () => {
    expect((await call(app, 'GET', '/api/clients/segment/outra', admin)).statusCode).toBe(400);
  });
});
