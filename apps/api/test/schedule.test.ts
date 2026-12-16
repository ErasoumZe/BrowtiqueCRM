import { addDays } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import { call, loginAs, makeTestApp, seedUser } from './helpers';

// 08/12/2026 é uma terça-feira (weekday 2).
const TUESDAY = '2026-12-08';
const WEDNESDAY = '2026-12-09';

let app: FastifyInstance;
let db: Db;
let julya: string;
let yaraId: string;
let designId: string;
let microId: string;
let anaId: string;

beforeEach(async () => {
  ({ app, db } = await makeTestApp());
  await seedUser(db, { email: 'loren@browtique.test', role: 'admin' });
  await seedUser(db, { email: 'julya@browtique.test', screens: ['agenda', 'clientes'] });
  const admin = await loginAs(app, 'loren@browtique.test');
  julya = await loginAs(app, 'julya@browtique.test');

  designId = (
    await call(app, 'POST', '/api/services', admin, { name: 'Design', durationMin: 40, priceCents: 6000 })
  ).json().id;
  microId = (
    await call(app, 'POST', '/api/services', admin, {
      name: 'Micropigmentação',
      durationMin: 120,
      priceCents: 60000,
    })
  ).json().id;
  yaraId = (
    await call(app, 'POST', '/api/professionals', admin, { name: 'Yara', serviceIds: [designId] })
  ).json().id;
  await call(app, 'PUT', '/api/hours/studio', admin, [{ weekday: 2, start: '09:00', end: '19:00' }]);
  await call(app, 'PUT', `/api/professionals/${yaraId}/hours`, admin, [
    { weekday: 2, start: '09:00', end: '18:00' },
  ]);
  anaId = (
    await call(app, 'POST', '/api/clients', admin, { name: 'Ana Souza', phone: '32991181088', birthDate: '1990-05-10' })
  ).json().id;
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const book = (time: string, extra: Record<string, unknown> = {}) =>
  call(app, 'POST', '/api/appointments', julya, {
    clientId: anaId,
    professionalId: yaraId,
    serviceId: designId,
    date: TUESDAY,
    time,
    ...extra,
  });
const patch = (id: string, body: Record<string, unknown>) =>
  call(app, 'PATCH', `/api/appointments/${id}`, julya, body);

describe('marcar horário', () => {
  it('calcula o fim pela duração do serviço', async () => {
    const res = await book('14:00');
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      client: { id: anaId, name: 'Ana Souza', phone: '+5532991181088' },
      professional: { id: yaraId, name: 'Yara' },
      service: { id: designId, name: 'Design' },
      date: TUESDAY,
      start: '14:00',
      end: '14:40',
      status: 'agendado',
    });
  });

  it('grava em UTC', async () => {
    await book('14:00');
    const { rows } = await db.query<{ s: string }>(
      `SELECT to_char(starts_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI') AS s FROM appointments`,
    );
    expect(rows[0]?.s).toBe('2026-12-08 17:00');
  });

  it('não deixa sobrepor e explica o conflito', async () => {
    await book('14:00');
    const res = await book('14:20');
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({
      code: 'slot_taken',
      message: 'A Yara já tem cliente das 14:00 às 14:40.',
    });
  });

  it('aceita horário encostado', async () => {
    await book('14:00');
    expect((await book('14:40')).statusCode).toBe(201);
  });

  it('o banco recusa sobreposição mesmo sem passar pelas regras', async () => {
    await book('14:00');
    await expect(
      db.query(
        `INSERT INTO appointments (client_id, professional_id, service_id, starts_at, ends_at)
         VALUES ($1, $2, $3, '2026-12-08T17:10:00Z', '2026-12-08T17:30:00Z')`,
        [anaId, yaraId, designId],
      ),
    ).rejects.toMatchObject({ code: '23P01' });
  });

  it('duas marcações ao mesmo tempo: só uma passa', async () => {
    const results = await Promise.all([book('10:00'), book('10:00')]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409]);
  });

  it('marca fora do expediente (a profissional chega mais cedo), mas só das 07:00 às 20:00', async () => {
    expect((await book('17:30')).statusCode).toBe(201); // Yara vai até 18:00; termina 18:10
    expect((await book('07:00')).statusCode).toBe(201);
    const late = await book('19:40'); // terminaria 20:20
    expect(late.statusCode).toBe(400);
    expect(late.json()).toEqual({ code: 'outside_hours', message: 'Dá para marcar das 07:00 às 20:00.' });
    expect((await book('06:30')).statusCode).toBe(400);
  });

  it('respeita os dias em que o studio abre', async () => {
    const res = await book('10:00', { date: WEDNESDAY });
    expect(res.json()).toEqual({
      code: 'studio_closed',
      message: 'O studio não abre quarta.',
    });
  });

  it('respeita bloqueios', async () => {
    const block = await call(app, 'POST', '/api/blocks', julya, {
      professionalId: yaraId,
      date: TUESDAY,
      start: '12:00',
      end: '13:00',
      reason: 'Almoço',
    });
    expect(block.statusCode).toBe(201);
    const res = await book('12:30');
    expect(res.statusCode).toBe(409);
    expect(res.json().message).toBe('A Yara tem um bloqueio neste horário (Almoço).');

    await call(app, 'DELETE', `/api/blocks/${block.json().id}`, julya);
    expect((await book('12:30')).statusCode).toBe(201);
  });

  it('só marca serviço que a profissional faz', async () => {
    const res = await book('10:00', { serviceId: microId });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toBe('A Yara não faz Micropigmentação.');
  });

  it('cadastra cliente nova na hora', async () => {
    const res = await book('10:00', { clientId: undefined, newClient: { name: 'Bia', phone: '32988887777', birthDate: '1995-01-20' } });
    expect(res.statusCode).toBe(201);
    expect(res.json().client).toMatchObject({ name: 'Bia', phone: '+5532988887777' });
  });
});

describe('linha do tempo da situação', () => {
  it('guarda cada troca, com quem mudou; remarcar sem mudar situação não anota', async () => {
    const appt = (await book('14:00')).json();
    await patch(appt.id, { time: '15:00' });
    await patch(appt.id, { status: 'confirmado' });
    await patch(appt.id, { status: 'confirmado', notes: 'oi' });
    await patch(appt.id, { status: 'atendido' });
    const res = await call(app, 'GET', `/api/appointments/${appt.id}/status-history`, julya);
    expect(res.statusCode).toBe(200);
    const h = res.json();
    expect(h.map((x: { status: string }) => x.status)).toEqual(['agendado', 'confirmado', 'atendido']);
    expect(h.every((x: { source: string; by: string }) => x.source === 'equipe' && x.by)).toBe(true);
  });

  it('cancelar a série anota o cancelamento de cada horário', async () => {
    const first = (await book('14:00', { repeat: { freq: 'semanal', end: { type: 'vezes', count: 2 } } })).json().id;
    await call(app, 'POST', `/api/appointments/${first}/cancel-series`, julya);
    const h = (await call(app, 'GET', `/api/appointments/${first}/status-history`, julya)).json();
    expect(h.at(-1)).toMatchObject({ status: 'cancelado', source: 'equipe' });
  });

  it('horário que não existe responde 404', async () => {
    const res = await call(app, 'GET', '/api/appointments/00000000-0000-4000-8000-000000000000/status-history', julya);
    expect(res.statusCode).toBe(404);
  });
});

describe('remarcar e mudar situação', () => {
  it('cancelar libera o horário', async () => {
    const first = (await book('14:00')).json();
    const cancel = await patch(first.id, { status: 'cancelado' });
    expect(cancel.json().status).toBe('cancelado');
    expect((await book('14:00')).statusCode).toBe(201);
  });

  it('reativar um cancelado num horário já ocupado é recusado', async () => {
    const first = (await book('14:00')).json();
    await patch(first.id, { status: 'cancelado' });
    await book('14:00');
    const res = await patch(first.id, { status: 'agendado' });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('slot_taken');
  });

  it('remarcar revalida e mantém a duração', async () => {
    const appt = (await book('14:00')).json();
    expect((await patch(appt.id, { time: '19:40' })).statusCode).toBe(400);
    const moved = await patch(appt.id, { time: '15:00' });
    expect(moved.json()).toMatchObject({ start: '15:00', end: '15:40' });
  });

  it('remarcar não conflita consigo mesmo', async () => {
    const appt = (await book('14:00')).json();
    expect((await patch(appt.id, { time: '14:20' })).json().start).toBe('14:20');
  });

  it('mudar só a situação não revalida a jornada', async () => {
    const appt = (await book('14:00')).json();
    await db.query('DELETE FROM professional_hours');
    const res = await patch(appt.id, { status: 'atendido' });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('atendido');
  });
});

describe('consultas', () => {
  it('lista o dia em ordem de horário', async () => {
    await book('15:00');
    await book('09:00');
    const res = await call(app, 'GET', `/api/appointments?from=${TUESDAY}&to=${TUESDAY}`, julya);
    expect(res.json().map((a: { start: string }) => a.start)).toEqual(['09:00', '15:00']);
    const other = await call(app, 'GET', `/api/appointments?from=${WEDNESDAY}&to=${WEDNESDAY}`, julya);
    expect(other.json()).toEqual([]);
  });

  it('histórico da cliente, do mais recente para o mais antigo', async () => {
    await book('09:00');
    const last = (await book('15:00')).json();
    await patch(last.id, { status: 'faltou' });
    const res = await call(app, 'GET', `/api/clients/${anaId}/appointments`, julya);
    expect(res.json().map((a: { start: string; status: string }) => [a.start, a.status])).toEqual([
      ['15:00', 'faltou'],
      ['09:00', 'agendado'],
    ]);
  });

  it('bloqueios aparecem no período', async () => {
    await call(app, 'POST', '/api/blocks', julya, {
      professionalId: yaraId,
      date: TUESDAY,
      start: '12:00',
      end: '13:00',
      reason: 'Almoço',
    });
    const res = await call(app, 'GET', `/api/blocks?from=${TUESDAY}&to=${TUESDAY}`, julya);
    expect(res.json()).toEqual([
      expect.objectContaining({ professionalId: yaraId, date: TUESDAY, start: '12:00', end: '13:00', reason: 'Almoço' }),
    ]);
  });
});

describe('permissões', () => {
  it('a agenda exige a tela agenda', async () => {
    await seedUser(db, { email: 'raissa@browtique.test', screens: ['clientes'] });
    const raissa = await loginAs(app, 'raissa@browtique.test');
    expect(
      (await call(app, 'GET', `/api/appointments?from=${TUESDAY}&to=${TUESDAY}`, raissa)).statusCode,
    ).toBe(403);
    expect((await call(app, 'POST', '/api/blocks', raissa, {})).statusCode).toBe(403);
    // Quem tem Clientes vê o histórico da cliente.
    expect((await call(app, 'GET', `/api/clients/${anaId}/appointments`, raissa)).statusCode).toBe(200);
  });

  it('limita o período consultado', async () => {
    const res = await call(app, 'GET', '/api/appointments?from=2026-01-01&to=2026-12-31', julya);
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toBe('Período máximo de 42 dias.');
  });
});

describe('bloqueio que se repete e observação', () => {
  it('"Limpeza do Studio" para todas, todo dia em que o studio abre; apagar a série a partir de um dia', async () => {
    const res = await call(app, 'POST', '/api/blocks', julya, {
      allProfessionals: true,
      date: TUESDAY,
      start: '09:00',
      end: '10:00',
      reason: 'Limpeza do Studio',
      repeatUntil: addDays(TUESDAY, 7),
    });
    expect(res.statusCode).toBe(201);
    const first = res.json();
    expect(first.seriesId).toBeTruthy();
    const blocks = (await call(app, 'GET', `/api/blocks?from=${TUESDAY}&to=${addDays(TUESDAY, 7)}`, julya)).json();
    // Só nos dias em que o studio abre (WEDNESDAY fica fechado no teste) e para cada profissional ativa.
    expect(blocks.every((b: { date: string }) => b.date !== WEDNESDAY)).toBe(true);
    expect(first.count).toBe(blocks.length);
    expect((await book('09:30')).statusCode).toBe(409); // bloqueado

    const removed = (await call(app, 'DELETE', `/api/blocks/${first.id}?serie=1`, julya)).json();
    expect(removed.removed).toBe(blocks.length);
  });

  it('observação do horário', async () => {
    const appt = (await book('14:00')).json();
    const res = await call(app, 'PATCH', `/api/appointments/${appt.id}`, julya, { notes: 'Alergia a henna' });
    expect(res.json().notes).toBe('Alergia a henna');
  });

  it('desconto (%) muda o valor do atendimento', async () => {
    const appt = (await book('15:00')).json();
    const full = appt.priceCents as number;
    expect(appt).toMatchObject({ discountPct: 0, fullPriceCents: full });
    const res = await call(app, 'PATCH', `/api/appointments/${appt.id}`, julya, { discountPct: 10 });
    expect(res.json()).toMatchObject({ discountPct: 10, fullPriceCents: full, priceCents: Math.round(full * 0.9) });
    expect((await call(app, 'PATCH', `/api/appointments/${appt.id}`, julya, { discountPct: 120 })).statusCode).toBe(400);
  });
});

describe('repetição estilo iPhone', () => {
  it('horário toda semana: cria a série, pula o dia com conflito e cancela "este e os próximos"', async () => {
    const ocupado = await book('14:00', { date: '2026-12-15' });
    expect(ocupado.statusCode).toBe(201);
    const res = await book('14:00', { repeat: { freq: 'semanal', end: { type: 'vezes', count: 3 } } });
    expect(res.statusCode).toBe(201);
    const first = res.json();
    expect(first.date).toBe(TUESDAY);
    expect(first.seriesId).toBeTruthy();
    expect(first.series.created).toBe(2);
    expect(first.series.skipped).toEqual([{ date: '2026-12-15', reason: expect.any(String) }]);
    const lista = (await call(app, 'GET', `/api/appointments?from=${TUESDAY}&to=2026-12-31`, julya)).json();
    expect(lista.filter((a: { seriesId: string | null }) => a.seriesId === first.seriesId).map((a: { date: string }) => a.date)).toEqual([TUESDAY, '2026-12-22']);
    const cancel = await call(app, 'POST', `/api/appointments/${first.id}/cancel-series`, julya);
    expect(cancel.json()).toEqual({ ok: true, cancelled: 2 });
    expect((await call(app, 'POST', `/api/appointments/${ocupado.json().id}/cancel-series`, julya)).statusCode).toBe(400);
  });

  it('bloqueio "todos os dias" pula os dias em que o studio está fechado', async () => {
    const res = await call(app, 'POST', '/api/blocks', julya, {
      professionalId: yaraId,
      date: TUESDAY,
      start: '12:00',
      end: '13:00',
      repeat: { freq: 'diaria', end: { type: 'vezes', count: 2 } },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().count).toBe(2);
    const blocos = (await call(app, 'GET', `/api/blocks?from=${TUESDAY}&to=2026-12-31`, julya)).json();
    expect(blocos.map((b: { date: string }) => b.date)).toEqual([TUESDAY, '2026-12-15']);
  });
});

describe('agenda por profissional', () => {
  it('quem tem profissional ligada vê e mexe só na própria; a admin libera "ver de todas"', async () => {
    const admin = await loginAs(app, 'loren@browtique.test');
    const julyaUser = (await db.query<{ id: string }>("SELECT id FROM users WHERE email = 'julya@browtique.test'")).rows[0]!.id;
    const julyaPro = (await call(app, 'POST', '/api/professionals', admin, { name: 'Julya', serviceIds: [designId] })).json().id;
    await call(app, 'PUT', `/api/professionals/${julyaPro}/hours`, admin, [{ weekday: 2, start: '09:00', end: '18:00' }]);
    await call(app, 'PATCH', `/api/professionals/${julyaPro}`, admin, { userId: julyaUser });
    julya = await loginAs(app, 'julya@browtique.test');

    // A admin marca na Yara; a Julya não vê nem mexe.
    const daYara = (await call(app, 'POST', '/api/appointments', admin, { clientId: anaId, professionalId: yaraId, serviceId: designId, date: TUESDAY, time: '10:00' })).json();
    expect((await call(app, 'GET', '/api/auth/me', julya)).json().agendaOnly).toEqual({ id: julyaPro, name: 'Julya' });
    expect((await call(app, 'GET', `/api/appointments?from=${TUESDAY}&to=${TUESDAY}`, julya)).json()).toEqual([]);
    expect((await book('11:00')).statusCode).toBe(403);
    expect((await patch(daYara.id, { notes: 'x' })).statusCode).toBe(403);
    expect((await call(app, 'POST', '/api/blocks', julya, { allProfessionals: true, date: TUESDAY, start: '12:00', end: '13:00' })).statusCode).toBe(403);

    // Na própria agenda, tudo normal.
    expect((await book('11:00', { professionalId: julyaPro })).statusCode).toBe(201);
    expect((await call(app, 'GET', `/api/appointments?from=${TUESDAY}&to=${TUESDAY}`, julya)).json()).toHaveLength(1);

    // A admin liga "ver a agenda de todas".
    const view = (await call(app, 'PUT', '/api/permissions/agenda-all', admin, { userId: julyaUser, enabled: true })).json();
    expect(view.users.find((u: { id: string }) => u.id === julyaUser)).toMatchObject({ agendaAll: true, professional: { name: 'Julya' } });
    expect((await call(app, 'GET', `/api/appointments?from=${TUESDAY}&to=${TUESDAY}`, julya)).json()).toHaveLength(2);
    expect((await call(app, 'PUT', '/api/permissions/agenda-all', julya, { userId: julyaUser, enabled: true })).statusCode).toBe(403);
  });
});

describe('nova tela de agendamento', () => {
  it('cliente nova com origem e cor; dois serviços seguidos; produto e observação; venda do produto', async () => {
    const admin = await loginAs(app, 'loren@browtique.test');
    // Yara faz os dois serviços.
    await call(app, 'PATCH', `/api/professionals/${yaraId}`, admin, { serviceIds: [designId, microId] });
    // (No banco de verdade as três já vêm prontas; aqui os testes começam com tudo vazio.)
    for (const [name, color] of [['Cliente nova', '#3B82F6'], ['Aniversariante', '#eab308'], ['Cliente do studio', '#bb6572']]) {
      expect((await call(app, 'POST', '/api/client-colors', julya, { name, color })).statusCode).toBe(201);
    }
    expect((await call(app, 'POST', '/api/client-colors', julya, { name: 'Sem cor', color: 'azul' })).statusCode).toBe(400);
    const cores = (await call(app, 'GET', '/api/client-colors', julya)).json();
    expect(cores.map((c: { name: string }) => c.name)).toEqual(['Cliente nova', 'Aniversariante', 'Cliente do studio']);
    const azul = cores[0];
    // Origem nova criada na hora.
    const voucher = await call(app, 'POST', '/api/lead-sources', julya, { name: 'Voucher de Natal' });
    expect(voucher.statusCode).toBe(201);
    expect((await call(app, 'POST', '/api/lead-sources', julya, { name: 'voucher de natal' })).statusCode).toBe(409);
    const produto = (await call(app, 'POST', '/api/products', admin, { name: 'Sérum de sobrancelha', priceCents: 8900, initialStock: 5, trackStock: true })).json();

    const res = await call(app, 'POST', '/api/appointments', julya, {
      newClient: { name: 'Bia Lima', phone: '32988887777', birthDate: '1995-03-10', leadSource: 'Voucher de Natal', colorId: azul.id },
      professionalId: yaraId,
      serviceId: designId,
      date: TUESDAY,
      time: '10:00',
      extraServices: [{ serviceId: microId, durationMin: 90 }],
      products: [{ productId: produto.id, quantity: 2 }],
      notes: 'Alergia a henna',
    });
    expect(res.statusCode).toBe(201);
    const first = res.json();
    expect(first).toMatchObject({ start: '10:00', end: '10:40', notes: 'Alergia a henna', client: { color: '#3b82f6', leadSource: 'Voucher de Natal' } });
    expect(first.products).toEqual([expect.objectContaining({ name: 'Sérum de sobrancelha', quantity: 2, priceCents: 8900, sold: false })]);
    const dia = (await call(app, 'GET', `/api/appointments?from=${TUESDAY}&to=${TUESDAY}`, julya)).json();
    expect(dia.map((a: { start: string; end: string; service: { name: string } }) => `${a.start}-${a.end} ${a.service.name}`)).toEqual([
      '10:00-10:40 Design',
      '10:40-12:10 Micropigmentação',
    ]);
    const cliente = (await call(app, 'GET', `/api/clients/${first.client.id}`, admin)).json();
    expect(cliente).toMatchObject({ leadSource: 'Voucher de Natal', color: { name: 'Cliente nova', color: '#3b82f6' } });

    // Venda dos produtos do horário: entra no caixa e sai do estoque.
    const vendido = (await call(app, 'POST', `/api/appointments/${first.id}/products/sell`, julya, { method: 'pix' })).json();
    expect(vendido.products[0].sold).toBe(true);
    const estoque = (await call(app, 'GET', '/api/products', admin)).json().find((p: { id: string }) => p.id === produto.id);
    expect(estoque.stock).toBe(3);
    expect((await call(app, 'POST', `/api/appointments/${first.id}/products/sell`, julya, { method: 'pix' })).statusCode).toBe(400);

    // Trocar a cor da cliente muda a cor no horário.
    const studio = cores[2];
    await call(app, 'PATCH', `/api/clients/${first.client.id}`, admin, { colorId: studio.id });
    expect((await call(app, 'GET', `/api/appointments?from=${TUESDAY}&to=${TUESDAY}`, julya)).json()[0].client.color).toBe('#bb6572');
  });

  it('segundo serviço que não cabe desfaz tudo', async () => {
    const admin = await loginAs(app, 'loren@browtique.test');
    await call(app, 'PATCH', `/api/professionals/${yaraId}`, admin, { serviceIds: [designId, microId] });
    // A agenda aceita até 20:00: Design 18:30-19:10 cabe, a Micro de 120 min (até 21:10) não.
    const res = await book('18:30', { extraServices: [{ serviceId: microId }] });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect((await call(app, 'GET', `/api/appointments?from=${TUESDAY}&to=${TUESDAY}`, julya)).json()).toEqual([]);
  });
});

describe('editar atendimento', () => {
  it('troca dia, horário e a cliente de uma vez', async () => {
    const admin = await loginAs(app, 'loren@browtique.test');
    const bia = (await call(app, 'POST', '/api/clients', admin, { name: 'Bia Souza', phone: '32988881111', birthDate: '1992-01-02' })).json();
    const appt = (await book('10:00')).json();
    const res = await patch(appt.id, { clientId: bia.id, time: '14:00', endTime: '14:40' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ start: '14:00', end: '14:40', client: { id: bia.id, name: 'Bia Souza' } });
    expect((await patch(appt.id, { clientId: '00000000-0000-4000-8000-000000000000' })).statusCode).toBe(404);
  });
});

describe('editar horário confirmado', () => {
  it('muda dia e horário e continua confirmado', async () => {
    const appt = (await book('10:00')).json();
    await patch(appt.id, { status: 'confirmado' });
    const moved = await patch(appt.id, { time: '15:00', endTime: '15:40' });
    expect(moved.statusCode).toBe(200);
    expect(moved.json()).toMatchObject({ start: '15:00', status: 'confirmado' });
  });
});

describe('visita com vários serviços (um bloco só)', () => {
  it('fica ligada; remarcar leva tudo junto; confirmar e cancelar valem para o bloco', async () => {
    const admin = await loginAs(app, 'loren@browtique.test');
    await call(app, 'PATCH', `/api/professionals/${yaraId}`, admin, { serviceIds: [designId, microId] });
    const first = (await book('10:00', { extraServices: [{ serviceId: microId, durationMin: 60 }] })).json();
    expect(first.visitId).toBeTruthy();
    const day = async () =>
      (await call(app, 'GET', `/api/appointments?from=${TUESDAY}&to=${TUESDAY}`, julya))
        .json()
        .map((a: { start: string; end: string; status: string; visitId: string }) => `${a.start}-${a.end} ${a.status}${a.visitId === first.visitId ? ' visita' : ''}`);
    expect(await day()).toEqual(['10:00-10:40 agendado visita', '10:40-11:40 agendado visita']);

    // Remarcar o primeiro para 10:30 (sobrepondo o lugar antigo do segundo): o bloco anda inteiro.
    expect((await patch(first.id, { time: '10:30', endTime: '11:10' })).statusCode).toBe(200);
    expect(await day()).toEqual(['10:30-11:10 agendado visita', '11:10-12:10 agendado visita']);

    // Para trás também.
    expect((await patch(first.id, { time: '09:00', endTime: '09:40' })).statusCode).toBe(200);
    expect(await day()).toEqual(['09:00-09:40 agendado visita', '09:40-10:40 agendado visita']);

    // Confirmar o bloco.
    await patch(first.id, { status: 'confirmado' });
    expect(await day()).toEqual(['09:00-09:40 confirmado visita', '09:40-10:40 confirmado visita']);

    // Não cabe: o segundo cairia num horário ocupado → nada muda.
    await book('11:00');
    expect((await patch(first.id, { time: '10:30', endTime: '11:10' })).statusCode).toBe(409);
    expect((await day()).slice(0, 2)).toEqual(['09:00-09:40 confirmado visita', '09:40-10:40 confirmado visita']);

    // Cancelar o bloco.
    await patch(first.id, { status: 'cancelado' });
    expect((await day()).filter((s: string) => s.includes('visita'))).toEqual(['09:00-09:40 cancelado visita', '09:40-10:40 cancelado visita']);
  });
});

describe('cores automáticas', () => {
  const roles = async () => {
    const ins = async (name: string, color: string, role: string) =>
      (await db.query<{ id: string }>('INSERT INTO client_colors (name, color, role) VALUES ($1, $2, $3) RETURNING id', [name, color, role])).rows[0]!.id;
    return { nova: await ins('Cliente nova', '#3b82f6', 'nova'), studio: await ins('Cliente do studio', '#bb6572', 'studio'), aniv: await ins('Aniversariante', '#eab308', 'aniversario') };
  };
  const colorOf = async (id: string) => (await db.query<{ color_id: string | null }>('SELECT color_id FROM clients WHERE id = $1', [id])).rows[0]!.color_id;

  it('cliente cadastrada começa azul e vira "do studio" quando é atendida', async () => {
    const r = await roles();
    const nova = (await call(app, 'POST', '/api/clients', julya, { name: 'Bia', phone: '32991110000', birthDate: '1995-03-02' })).json();
    expect(nova.color).toMatchObject({ id: r.nova, role: 'nova' });
    const appt = (await call(app, 'POST', '/api/appointments', julya, { clientId: nova.id, professionalId: yaraId, serviceId: designId, date: TUESDAY, time: '10:00' })).json();
    await patch(appt.id, { status: 'confirmado' });
    expect(await colorOf(nova.id)).toBe(r.nova);
    await patch(appt.id, { status: 'atendido' });
    expect(await colorOf(nova.id)).toBe(r.studio);
  });

  it('cor escolhida à mão não muda ao ser atendida', async () => {
    const r = await roles();
    const vip = (await db.query<{ id: string }>("INSERT INTO client_colors (name, color) VALUES ('VIP', '#000000') RETURNING id")).rows[0]!.id;
    await db.query('UPDATE clients SET color_id = $2 WHERE id = $1', [anaId, vip]);
    const appt = (await book('10:00')).json();
    await patch(appt.id, { status: 'atendido' });
    expect(await colorOf(anaId)).toBe(vip);
    expect(r.studio).toBeTruthy();
  });

  it('no dia do aniversário o horário aparece amarelo e com o aviso', async () => {
    await roles();
    await db.query("UPDATE clients SET birth_date = '1990-12-08' WHERE id = $1", [anaId]);
    const appt = (await book('10:00')).json();
    expect(appt.client).toMatchObject({ birthday: true, color: '#eab308' });
    await db.query("UPDATE clients SET birth_date = '1990-05-10' WHERE id = $1", [anaId]);
    const outro = (await call(app, 'GET', `/api/appointments?from=${TUESDAY}&to=${TUESDAY}`, julya)).json()[0];
    expect(outro.client.birthday).toBe(false);
  });

  it('cor automática não pode ser apagada', async () => {
    const r = await roles();
    const res = await call(app, 'DELETE', `/api/client-colors/${r.nova}`, julya);
    expect(res.statusCode).toBe(409);
  });
});
