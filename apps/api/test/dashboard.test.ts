import { addDays, DEFAULT_LAYOUT, todaySp, type DashboardData } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import { periodRange } from '../src/modules/dashboard/dashboard.service';
import { call, loginAs, makeTestApp, seedUser } from './helpers';

let app: FastifyInstance;
let db: Db;
let admin: string;
let soAgenda: string;
let yaraId: string;
let raissaId: string;
let designId: string;
let anaId: string;
const today = todaySp();

beforeEach(async () => {
  ({ app, db } = await makeTestApp());
  await seedUser(db, { name: 'Loren', email: 'loren@browtique.test', role: 'admin' });
  await seedUser(db, { name: 'Raissa', email: 'raissa@browtique.test', screens: ['agenda'] });
  admin = await loginAs(app, 'loren@browtique.test');
  soAgenda = await loginAs(app, 'raissa@browtique.test');
  designId = (await call(app, 'POST', '/api/services', admin, { name: 'Design', durationMin: 60, priceCents: 6000 })).json().id;
  yaraId = (await call(app, 'POST', '/api/professionals', admin, { name: 'Yara', serviceIds: [designId] })).json().id;
  raissaId = (await call(app, 'POST', '/api/professionals', admin, { name: 'Raissa', serviceIds: [designId] })).json().id;
  const week = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: '06:00', end: '23:00' }));
  await call(app, 'PUT', '/api/hours/studio', admin, week);
  await call(app, 'PUT', `/api/professionals/${yaraId}/hours`, admin, week.map((w) => ({ ...w, start: '08:00', end: '18:00' })));
  await call(app, 'PUT', `/api/professionals/${raissaId}/hours`, admin, week.map((w) => ({ ...w, start: '08:00', end: '18:00' })));
  anaId = (await call(app, 'POST', '/api/clients', admin, { name: 'Ana Souza', phone: '32991181088', birthDate: '1990-05-10' })).json().id;
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const get = async (cookie: string, qs = '') => (await call(app, 'GET', `/api/dashboard${qs}`, cookie)).json() as DashboardData;

async function bookAndPay(professionalId: string, date: string, time: string, pay = true) {
  const appt = (await call(app, 'POST', '/api/appointments', admin, { clientId: anaId, professionalId, serviceId: designId, date, time })).json();
  if (pay) await call(app, 'POST', '/api/finance/payments', admin, { appointmentId: appt.id, amountCents: 6000, method: 'pix', date: today });
  return appt.id as string;
}

describe('períodos', () => {
  it('mês, semana, 30 dias e ano com o período anterior equivalente', () => {
    expect(periodRange('mes', '2026-12-07')).toMatchObject({ from: '2026-12-01', to: '2026-12-07', prevFrom: '2026-11-01', prevTo: '2026-11-07' });
    expect(periodRange('mes', '2026-03-31')).toMatchObject({ prevFrom: '2026-02-01', prevTo: '2026-02-28' });
    expect(periodRange('semana', '2026-12-09')).toMatchObject({ from: '2026-12-07', prevFrom: '2026-11-30', prevTo: '2026-12-02' });
    expect(periodRange('30d', '2026-12-07')).toMatchObject({ from: '2026-11-08', prevTo: '2026-11-07' });
    expect(periodRange('ano', '2026-12-07')).toMatchObject({ from: '2026-01-01', prevFrom: '2025-01-01', prevTo: '2025-12-07' });
  });
});

describe('painel', () => {
  it('admin vê vendas, equipe, serviços e próximos horários; o filtro por profissional separa os números', async () => {
    const tomorrow = addDays(today, 1);
    await bookAndPay(yaraId, tomorrow, '10:00');
    await bookAndPay(raissaId, tomorrow, '10:00');
    await bookAndPay(yaraId, tomorrow, '14:00', false);

    const all = await get(admin);
    expect(all.sales).toMatchObject({ totalCents: 12000, count: 2, ticketCents: 6000, bucket: 'dia' });
    expect(all.sales!.series.find((p) => p.date === today)!.cents).toBe(12000);
    expect(all.today!.revenueCents).toBe(12000);
    expect(all.services).toEqual([{ name: 'Design', count: 2, revenueCents: 12000 }]);
    expect(all.agenda!.next).toHaveLength(3);
    expect(all.team).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'Raissa', revenueCents: 6000, appointments: 1 }),
        expect.objectContaining({ name: 'Yara', revenueCents: 6000, appointments: 2 }),
      ]),
    );
    expect(all.team!.every((t) => t.occupancyPct !== null && t.occupancyPct >= 0)).toBe(true);

    const yara = await get(admin, `?professionalId=${yaraId}`);
    expect(yara.sales!.totalCents).toBe(6000);
    expect(yara.agenda!.next.every((n) => n.professional === 'Yara')).toBe(true);
    expect(yara.agenda!.next).toHaveLength(2);
  });

  it('quem não tem a tela Caixa não vê dinheiro', async () => {
    await bookAndPay(yaraId, addDays(today, 1), '10:00');
    const d = await get(soAgenda);
    expect(d.sales).toBeUndefined();
    expect(d.services).toBeUndefined();
    expect(d.today!.revenueCents).toBeNull();
    expect(d.team!.every((t) => t.revenueCents === null)).toBe(true);
    expect(d.agenda!.next).toHaveLength(1);
    expect(d.leads).toBeUndefined();
    expect(d.photos).toEqual([]); // vê a galeria do studio, mas nunca as fotos de antes e depois
  });

  it('avisa clientes esperando resposta há mais de 30 minutos', async () => {
    await app.inject({
      method: 'POST',
      url: '/api/whatsapp/webhook/segredo-de-teste',
      payload: [{ kind: 'message', phone: '5532988887777', contactName: 'Bia', providerMessageId: 'L1', text: 'Oi, tem horário?' }],
    });
    expect((await get(admin)).leads!.total).toBe(0); // acabou de chegar
    await db.query(`UPDATE messages SET created_at = now() - interval '2 hours'`);
    const d = await get(admin);
    expect(d.leads).toMatchObject({ total: 1, items: [{ name: 'Bia', preview: 'Oi, tem horário?' }] });
  });

  it('aniversários dos próximos dias e estoque baixo', async () => {
    const tomorrow = addDays(today, 1);
    await call(app, 'POST', '/api/clients', admin, { name: 'Bia Lima', phone: '32988887777', birthDate: `1995-${tomorrow.slice(5)}` });
    await call(app, 'POST', '/api/products', admin, { name: 'Sérum', priceCents: 8900, initialStock: 1, trackStock: true, minStock: 2 });
    await call(app, 'POST', '/api/products', admin, { name: 'Tônico', priceCents: 5000, initialStock: 10, trackStock: true, minStock: 2 });
    const d = await get(admin);
    expect(d.birthdays).toEqual([expect.objectContaining({ name: 'Bia Lima', inDays: 1, age: Number(tomorrow.slice(0, 4)) - 1995 })]);
    expect(d.lowStock).toEqual([expect.objectContaining({ name: 'Sérum', stock: 1, minStock: 2 })]);
  });
});

describe('layout do painel', () => {
  it('começa no padrão, salva por pessoa e recusa widget repetido ou tamanho inválido', async () => {
    expect((await call(app, 'GET', '/api/dashboard/layout', admin)).json()).toEqual(DEFAULT_LAYOUT);
    const mine = [
      { kind: 'agenda', size: 'g' },
      { kind: 'hoje', size: 'm' },
    ];
    expect((await call(app, 'PUT', '/api/dashboard/layout', admin, mine)).statusCode).toBe(200);
    expect((await call(app, 'GET', '/api/dashboard/layout', admin)).json()).toEqual(mine);
    expect((await call(app, 'GET', '/api/dashboard/layout', soAgenda)).json()).toEqual(DEFAULT_LAYOUT);
    expect((await call(app, 'PUT', '/api/dashboard/layout', admin, [...mine, { kind: 'hoje', size: 'p' }])).statusCode).toBe(400);
    expect((await call(app, 'PUT', '/api/dashboard/layout', admin, [{ kind: 'hoje', size: 'g' }])).statusCode).toBe(400);
  });
});
