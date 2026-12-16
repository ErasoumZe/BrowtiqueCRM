import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Ctx } from '../src/context';
import type { Db } from '../src/db/db';
import { checkConnection, checkWaiting, dailySummaries, resetConnectionMemory } from '../src/modules/notifications/notifications.engine';
import { notify } from '../src/modules/notifications/notifications.service';
import { call, loginAs, makeTestApp, seedUser, testConfig } from './helpers';

let app: FastifyInstance;
let db: Db;
let made: Awaited<ReturnType<typeof makeTestApp>>;
let admin: string;
let adminId: string;
let julya: string;
let julyaId: string;
let profId: string;
let serviceId: string;
let ctx: Ctx;

const week = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: '07:00', end: '21:00' }));

beforeEach(async () => {
  made = await makeTestApp();
  ({ app, db } = made);
  adminId = await seedUser(db, { name: 'Loren', email: 'loren@browtique.test', role: 'admin' });
  julyaId = await seedUser(db, { name: 'Julya', email: 'julya@browtique.test', screens: ['agenda', 'clientes', 'whatsapp'] });
  admin = await loginAs(app, 'loren@browtique.test');
  julya = await loginAs(app, 'julya@browtique.test');
  serviceId = (await call(app, 'POST', '/api/services', admin, { name: 'Design', durationMin: 40, priceCents: 5000 })).json().id;
  profId = (await call(app, 'POST', '/api/professionals', admin, { name: 'Julya', serviceIds: [serviceId] })).json().id;
  await db.query('UPDATE professionals SET user_id = $2 WHERE id = $1', [profId, julyaId]);
  await call(app, 'PUT', '/api/hours/studio', admin, week);
  await call(app, 'PUT', `/api/professionals/${profId}/hours`, admin, week);
  ctx = { db, config: testConfig, storage: made.storage, whatsapp: made.whatsapp, events: made.events, ai: null, mailer: null };
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const inbox = async (cookie: string) => (await call(app, 'GET', '/api/notifications', cookie)).json();
const kinds = async (cookie: string) => (await inbox(cookie)).items.map((n: { kind: string }) => n.kind);
const futureDay = () => new Date(Date.now() + 3 * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

describe('sino', () => {
  it('lista, conta não lidas, marca uma e todas como lidas; não repete o mesmo aviso', async () => {
    await notify(db, { kind: 'estoque', title: 'A', dedupeKey: 'x' }, { users: [julyaId] });
    await notify(db, { kind: 'estoque', title: 'A de novo', dedupeKey: 'x' }, { users: [julyaId] });
    await notify(db, { kind: 'campanha', title: 'B' }, { users: [julyaId] });
    let list = await inbox(julya);
    expect(list.unread).toBe(2);
    expect(list.items[0]).toMatchObject({ level: expect.any(String), readAt: null });
    list = (await call(app, 'POST', `/api/notifications/${list.items[0].id}/read`, julya)).json();
    expect(list.unread).toBe(1);
    list = (await call(app, 'POST', '/api/notifications/read-all', julya)).json();
    expect(list.unread).toBe(0);
    // Cada pessoa só vê os próprios avisos.
    expect((await inbox(admin)).items).toHaveLength(0);
  });

  it('quem desliga um tipo de aviso não recebe mais', async () => {
    const prefs = (await call(app, 'GET', '/api/notifications/prefs', julya)).json();
    expect(prefs.every((p: { enabled: boolean }) => p.enabled)).toBe(true);
    await call(app, 'PUT', '/api/notifications/prefs', julya, [{ kind: 'campanha', enabled: false }]);
    await notify(db, { kind: 'campanha', title: 'B' }, { users: [julyaId] });
    expect((await inbox(julya)).items).toHaveLength(0);
  });

  it('público por tela: quem tem a tela (e as administradoras) recebe; quem fez não recebe', async () => {
    await notify(db, { kind: 'aniversario', title: 'X' }, { screen: 'clientes' }, { exceptUserId: adminId });
    expect(await kinds(julya)).toEqual(['aniversario']);
    expect(await kinds(admin)).toEqual([]);
  });
});

describe('agenda', () => {
  it('horário novo, remarcado e cancelado avisam a profissional (não quem fez)', async () => {
    const client = (await call(app, 'POST', '/api/clients', admin, { name: 'Ana', phone: '32991110001', birthDate: '1990-01-01' })).json();
    const appt = (await call(app, 'POST', '/api/appointments', admin, { clientId: client.id, professionalId: profId, serviceId, date: futureDay(), time: '10:00' })).json();
    await call(app, 'PATCH', `/api/appointments/${appt.id}`, admin, { time: '11:00' });
    await call(app, 'PATCH', `/api/appointments/${appt.id}`, admin, { status: 'cancelado' });
    const items = (await inbox(julya)).items.map((n: { title: string }) => n.title);
    expect(items).toEqual(['Horário cancelado', 'Horário remarcado', 'Horário novo na sua agenda']);
    // A própria Julya marcando na agenda dela não recebe aviso.
    await call(app, 'POST', '/api/appointments', julya, { clientId: client.id, professionalId: profId, serviceId, date: futureDay(), time: '14:00' });
    expect((await inbox(julya)).items).toHaveLength(3);
  });

  it('indicada que vem pela primeira vez avisa quem cuida das clientes', async () => {
    const maria = (await call(app, 'POST', '/api/clients', admin, { name: 'Maria', phone: '32991110002', birthDate: '1990-01-01' })).json();
    const bia = (await call(app, 'POST', '/api/clients', admin, { name: 'Bia', phone: '32991110003', birthDate: '1990-01-01', leadSource: 'Voucher', referredById: maria.id })).json();
    const appt = (await call(app, 'POST', '/api/appointments', admin, { clientId: bia.id, professionalId: profId, serviceId, date: futureDay(), time: '09:00' })).json();
    await call(app, 'PATCH', `/api/appointments/${appt.id}`, admin, { status: 'atendido' });
    const n = (await inbox(julya)).items.find((x: { kind: string }) => x.kind === 'indicacao');
    expect(n.body).toContain('Bia, indicada por Maria');
  });
});

describe('produtos', () => {
  it('venda que leva ao estoque mínimo avisa as administradoras', async () => {
    const p = (await call(app, 'POST', '/api/products', admin, { name: 'Sérum', priceCents: 8900, initialStock: 3, minStock: 2, trackStock: true })).json();
    await call(app, 'POST', '/api/products/sales', admin, { items: [{ productId: p.id, quantity: 1 }], method: 'pix', date: '2026-12-08' });
    expect((await inbox(admin)).items[0]).toMatchObject({ kind: 'estoque', title: 'Estoque baixo' });
    // Produto sem controle de estoque não avisa.
    const q = (await call(app, 'POST', '/api/products', admin, { name: 'Pinça', priceCents: 2000 })).json();
    await call(app, 'POST', '/api/products/sales', admin, { items: [{ productId: q.id, quantity: 5 }], method: 'pix', date: '2026-12-08' });
    expect((await inbox(admin)).items).toHaveLength(1);
  });
});

describe('relógio dos avisos', () => {
  it('cliente esperando há mais de 10 minutos avisa quem tem o WhatsApp, uma vez só', async () => {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO conversations (phone, contact_name, last_message_at, status) VALUES ('+5532991110009', 'Carla', now(), 'aberta') RETURNING id`,
    );
    await db.query(
      `INSERT INTO messages (conversation_id, direction, type, body, status, created_at) VALUES ($1, 'in', 'texto', 'Oi', 'entregue', now() - interval '15 minutes')`,
      [rows[0]!.id],
    );
    await checkWaiting(ctx);
    await checkWaiting(ctx);
    const n = (await inbox(julya)).items;
    expect(n).toHaveLength(1);
    expect(n[0]).toMatchObject({ kind: 'whatsapp_espera', level: 'urgente', link: `/whatsapp/${rows[0]!.id}` });
  });

  it('WhatsApp que cai avisa as administradoras', async () => {
    resetConnectionMemory();
    const wa = made.whatsapp as unknown as { status: () => Promise<{ connected: boolean; detail: string }> };
    await checkConnection(ctx);
    wa.status = async () => ({ connected: false, detail: 'Celular desconectado.' });
    await checkConnection(ctx);
    expect(await kinds(admin)).toEqual(['whatsapp_desconectado']);
  });

  it('resumo da manhã (aniversariantes, horários sem confirmação) e da noite (dia para fechar)', async () => {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
    await call(app, 'POST', '/api/clients', admin, { name: 'Dani Aniversariante', phone: '32991110004', birthDate: `1995-${today.slice(5)}` });
    const ana = (await call(app, 'POST', '/api/clients', admin, { name: 'Ana', phone: '32991110005', birthDate: '1990-01-01' })).json();
    await db.query(
      `INSERT INTO appointments (client_id, professional_id, service_id, starts_at, ends_at, status)
       VALUES ($1, $2, $3, ($4::date + time '06:00') AT TIME ZONE 'America/Sao_Paulo', ($4::date + time '06:40') AT TIME ZONE 'America/Sao_Paulo', 'agendado')`,
      [ana.id, profId, serviceId, today],
    );
    // 21:00 de hoje em São Paulo: passa dos dois horários do resumo.
    const night = new Date(`${today}T21:00:00-03:00`);
    await dailySummaries(ctx, night);
    await dailySummaries(ctx, night);
    const mine = await kinds(julya);
    expect(mine.filter((k: string) => k === 'aniversario')).toHaveLength(1);
    expect(mine).toContain('hoje_sem_confirmacao');
    expect(mine).toContain('fechar_dia');
    expect(await kinds(admin)).toContain('fechar_dia');
  });
});

describe('usuárias', () => {
  it('primeiro acesso pelo convite avisa as administradoras', async () => {
    const res = (await call(app, 'POST', '/api/users', admin, { name: 'Yara Nova', email: 'yara@browtique.test', role: 'user' })).json();
    const token = res.inviteUrl.split('/convite/')[1];
    await app.inject({ method: 'POST', url: '/api/auth/accept-invite', payload: { token, password: 'senha-da-yara-1' } });
    expect((await inbox(admin)).items[0]).toMatchObject({ kind: 'usuaria_entrou', body: 'Yara Nova aceitou o convite e entrou no sistema.' });
  });
});
