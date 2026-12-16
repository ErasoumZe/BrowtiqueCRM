import { randomUUID } from 'node:crypto';
import { onAppointmentBooked } from '../funnel/funnel.service';
import {
  addDays,
  recurrenceDates,
  BOOKING_HOURS,
  fromMinutes,
  spToUtc,
  toMinutes,
  utcToSp,
  WEEKDAY_LABELS,
  weekdayOf,
  type Appointment,
  type AppointmentCreate,
  type AppointmentPatch,
  type BookedAppointment,
  type Block,
  type BlockInput,
} from '@browtique/shared';
import type { Db } from '../../db/db';
import { emitEvent } from '../integrations/integrations.service';
import { AppError, notFound } from '../../http/errors';
import { writeAudit } from '../audit/audit.repo';
import { notify } from '../notifications/notifications.service';
import { findProfessional, findService, getHours, listProfessionals } from '../catalog/catalog.repo';
import { createClient, getClient } from '../clients/clients.service';
import {
  deleteBlock,
  findAppointment,
  findOverlappingAppointment,
  findOverlappingBlock,
  insertAppointment,
  insertBlock,
  updateAppointment,
  recordStatus,
  type Period,
} from './schedule.repo';

export const MAX_PERIOD_DAYS = 42;

/** Converte datas de São Paulo (inclusive) num período UTC. */
export function periodFromDates(from: string, to: string): Period {
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
  if (days < 0) throw new AppError(400, 'validation', 'A data final é antes da inicial.');
  if (days >= MAX_PERIOD_DAYS) {
    throw new AppError(400, 'validation', `Período máximo de ${MAX_PERIOD_DAYS} dias.`);
  }
  return {
    from: spToUtc(from, '00:00').toISOString(),
    to: spToUtc(addDays(to, 1), '00:00').toISOString(),
  };
}

const periodOf = (date: string, start: number, end: number): Period => ({
  from: spToUtc(date, fromMinutes(start)).toISOString(),
  to: spToUtc(date, fromMinutes(end)).toISOString(),
});

const slotTaken = (message: string) => new AppError(409, 'slot_taken', message);

async function assertFree(db: Db, professionalName: string, professionalId: string, period: Period, exceptId: string | string[] | null) {
  const conflict = await findOverlappingAppointment(db, professionalId, period, exceptId);
  if (conflict) {
    throw slotTaken(
      `A ${professionalName} já tem cliente das ${utcToSp(conflict.starts_at).time} às ${utcToSp(conflict.ends_at).time}.`,
    );
  }
}

/** Grava contando com a trava do banco: se outra pessoa marcou no mesmo instante, explica. */
async function guardRace<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if ((err as { code?: string }).code === '23P01') {
      throw slotTaken('Este horário acabou de ser ocupado. Escolha outro.');
    }
    throw err;
  }
}

interface SlotRequest {
  professionalId: string;
  serviceId: string;
  date: string;
  start: number;
  end: number;
}

/** Aplica as regras da agenda e devolve o período em UTC. */
async function validateSlot(db: Db, slot: SlotRequest, exceptId: string | string[] | null): Promise<Period> {
  const professional = await findProfessional(db, slot.professionalId);
  if (!professional || !professional.active) throw notFound('Profissional');
  const service = await findService(db, slot.serviceId);
  if (!service || !service.active) throw new AppError(404, 'not_found', 'Serviço não encontrado.');
  if (!professional.serviceIds.includes(service.id)) {
    throw new AppError(400, 'service_not_offered', `A ${professional.name} não faz ${service.name}.`);
  }
  if (slot.end <= slot.start) {
    throw new AppError(400, 'validation', 'O fim precisa ser depois do início.');
  }
  if (slot.end > 24 * 60) {
    throw new AppError(400, 'validation', 'O horário precisa terminar no mesmo dia.');
  }

  const weekday = weekdayOf(slot.date);
  const hours = await getHours(db);
  // Dia: o studio precisa abrir e a profissional precisa trabalhar.
  // Hora: pode ser fora do expediente (ela chega mais cedo / sai mais tarde), dentro da janela de agendamento.
  const studio = hours.studio.find((h) => h.weekday === weekday);
  if (!studio) {
    throw new AppError(400, 'studio_closed', `O studio não abre ${WEEKDAY_LABELS[weekday]!.toLowerCase()}.`);
  }
  const shift = hours.professionals[professional.id]?.find((h) => h.weekday === weekday);
  if (!shift) {
    throw new AppError(
      400,
      'outside_hours',
      `A ${professional.name} não trabalha ${WEEKDAY_LABELS[weekday]!.toLowerCase()}.`,
    );
  }
  const open = Math.min(toMinutes(BOOKING_HOURS.start), toMinutes(studio.start));
  const close = Math.max(toMinutes(BOOKING_HOURS.end), toMinutes(studio.end));
  if (slot.start < open || slot.end > close) {
    throw new AppError(400, 'outside_hours', `Dá para marcar das ${fromMinutes(open)} às ${fromMinutes(close)}.`);
  }

  const period = periodOf(slot.date, slot.start, slot.end);
  const block = await findOverlappingBlock(db, professional.id, period);
  if (block) {
    const reason = block.reason ? ` (${block.reason})` : '';
    throw new AppError(409, 'blocked', `A ${professional.name} tem um bloqueio neste horário${reason}.`);
  }
  await assertFree(db, professional.name, professional.id, period, exceptId);
  return period;
}

export async function bookAppointment(
  db: Db,
  actorId: string | null,
  input: AppointmentCreate,
): Promise<BookedAppointment> {
  let appointment: BookedAppointment;
  if (!input.repeat) {
    appointment = await bookInTransaction(db, actorId, input);
  } else {
    // Repetição estilo iPhone: um horário em cada data (pula dias com o studio fechado).
    // O primeiro precisa caber; os outros que derem conflito são pulados e avisados.
    const hours = await getHours(db);
    const closed = (date: string) => !hours.studio.some((h) => h.weekday === weekdayOf(date));
    const dates = recurrenceDates(input.date, input.repeat, closed);
    if (!dates.length) throw new AppError(400, 'validation', 'Nenhuma data com o studio aberto nessa repetição.');
    const seriesId = randomUUID();
    const first = await bookInTransaction(db, actorId, { ...input, date: dates[0]! }, seriesId);
    const rest = { ...input, clientId: first.client.id, newClient: undefined, products: undefined };
    const skipped: { date: string; reason: string }[] = [];
    let created = 1;
    for (const date of dates.slice(1)) {
      try {
        await bookInTransaction(db, actorId, { ...rest, date }, seriesId, false);
        created++;
      } catch (err) {
        if (!(err instanceof AppError)) throw err;
        skipped.push({ date, reason: err.message });
      }
    }
    await writeAudit(db, { actorUserId: actorId, action: 'appointment.series_created', target: first.id, details: { seriesId, created, skipped: skipped.length } });
    appointment = { ...first, series: { created, skipped } };
  }
  emitEvent(db, 'horario_marcado', {
    id: appointment.id,
    date: appointment.date,
    start: appointment.start,
    end: appointment.end,
    client: appointment.client,
    phone: appointment.client.phone,
    service: appointment.service.name,
    professional: appointment.professional.name,
    valueCents: appointment.priceCents,
  });
  await notifyAgenda(db, actorId, appointment.professional.id, {
    title: actorId ? 'Horário novo na sua agenda' : 'O robô marcou um horário na sua agenda',
    body: `${appointment.client.name} · ${appointment.service.name} · ${brDay(appointment.date)} às ${appointment.start}${appointment.series ? ` (repete: ${appointment.series.created} horários)` : ''}.`,
    key: `novo:${appointment.id}`,
  });
  return appointment;
}

const brDay = (iso: string) => iso.split('-').reverse().slice(0, 2).join('/');

/** Avisa a profissional dona do horário (quem fez a mudança não recebe o próprio aviso). */
async function notifyAgenda(db: Db, actorId: string | null, professionalId: string, n: { title: string; body: string; key: string }) {
  await notify(db, { kind: 'agenda_mudanca', title: n.title, body: n.body, link: '/agenda', dedupeKey: n.key }, { professionalId }, { exceptUserId: actorId });
}

function bookInTransaction(
  db: Db,
  actorId: string | null,
  input: AppointmentCreate,
  seriesId: string | null = null,
  updateFunnel = true,
): Promise<Appointment> {
  return guardRace(() =>
    db.transaction(async (tx) => {
      const clientId = input.clientId
        ? (await getClient(tx, input.clientId)).id
        : (await createClient(tx, actorId, { cpf: null, email: null, city: null, address: null, notes: null, ...input.newClient!, leadSource: input.newClient!.leadSource ?? null, colorId: input.newClient!.colorId ?? null })).id;
      const service = await findService(tx, input.serviceId);
      const start = toMinutes(input.time);
      const end = input.endTime ? toMinutes(input.endTime) : start + (service?.durationMin ?? 0);
      const period = await validateSlot(
        tx,
        { professionalId: input.professionalId, serviceId: input.serviceId, date: input.date, start, end },
        null,
      );
      // Mais de um serviço: todos ficam na mesma visita (um bloco só na agenda).
      const visitId = input.extraServices?.length ? randomUUID() : null;
      const id = await insertAppointment(tx, {
        clientId,
        professionalId: input.professionalId,
        serviceId: input.serviceId,
        period,
        createdBy: actorId,
        seriesId,
        visitId,
      });
      await writeAudit(tx, { actorUserId: actorId, action: 'appointment.created', target: id });
      if (input.notes) await tx.query('UPDATE appointments SET notes = $2 WHERE id = $1', [id, input.notes]);
      // Mais serviços na mesma visita: um depois do outro, com a mesma profissional.
      let cursor = period.to;
      for (const extra of input.extraServices ?? []) {
        const s = await findService(tx, extra.serviceId);
        const from = toMinutes(utcToSp(new Date(cursor)).time);
        const extraPeriod = await validateSlot(
          tx,
          { professionalId: input.professionalId, serviceId: extra.serviceId, date: input.date, start: from, end: from + (extra.durationMin ?? s?.durationMin ?? 0) },
          null,
        );
        const extraId = await insertAppointment(tx, { clientId, professionalId: input.professionalId, serviceId: extra.serviceId, period: extraPeriod, createdBy: actorId, seriesId, visitId });
        await writeAudit(tx, { actorUserId: actorId, action: 'appointment.created', target: extraId });
        cursor = extraPeriod.to;
      }
      // Produtos que ela vai levar: ficam no horário (preço de hoje); a venda é registrada depois.
      for (const item of input.products ?? []) {
        const { rows } = await tx.query<{ price_cents: number; active: boolean; name: string }>('SELECT price_cents, active, name FROM products WHERE id = $1', [item.productId]);
        if (!rows[0]) throw new AppError(404, 'not_found', 'Produto não encontrado.');
        if (!rows[0].active) throw new AppError(400, 'validation', `O produto ${rows[0].name} está desativado.`);
        await tx.query('INSERT INTO appointment_products (appointment_id, product_id, quantity, price_cents) VALUES ($1, $2, $3, $4)', [
          id,
          item.productId,
          item.quantity,
          rows[0].price_cents,
        ]);
      }
      const appointment = (await findAppointment(tx, id))!;
      // Funil: o cartão da cliente vai para "Agendada".
      if (updateFunnel) {
        const client = await getClient(tx, clientId);
        await onAppointmentBooked(tx, actorId, client.phone, client.name, input.serviceId);
      }
      return appointment;
    }),
  );
}

export async function changeAppointment(
  db: Db,
  actorId: string,
  id: string,
  patch: AppointmentPatch,
): Promise<Appointment> {
  let before: Appointment | null = null;
  const updated = await guardRace(() =>
    db.transaction(async (tx) => {
      const current = await findAppointment(tx, id);
      if (!current) throw notFound('Agendamento');
      before = current;

      const moving = ['professionalId', 'serviceId', 'date', 'time', 'endTime'].some(
        (k) => patch[k as keyof AppointmentPatch] !== undefined,
      );
      // Visita com vários serviços: os outros serviços acompanham (mesmo dia, mesma profissional, mesma distância).
      const { rows: siblingRows } = current.visitId
        ? await tx.query<{ id: string; starts_at: Date; ends_at: Date; service_id: string }>(
            `SELECT id, starts_at, ends_at, service_id FROM appointments WHERE visit_id = $1 AND id <> $2 AND status <> 'cancelado' ORDER BY starts_at`,
            [current.visitId, id],
          )
        : { rows: [] };
      const visitIds = [id, ...siblingRows.map((r) => r.id)];
      let period: Period | undefined;
      let siblingPeriods: { id: string; period: Period }[] = [];
      if (moving) {
        const serviceId = patch.serviceId ?? current.service.id;
        const start = toMinutes(patch.time ?? current.start);
        let end: number;
        if (patch.endTime) end = toMinutes(patch.endTime);
        else if (patch.serviceId && patch.serviceId !== current.service.id) {
          end = start + ((await findService(tx, serviceId))?.durationMin ?? 0);
        } else end = start + (toMinutes(current.end) - toMinutes(current.start));
        const professionalId = patch.professionalId ?? current.professional.id;
        const date = patch.date ?? current.date;
        period = await validateSlot(tx, { professionalId, serviceId, date, start, end }, visitIds);
        if (siblingRows.length) {
          const startDelta = start - toMinutes(current.start);
          const durDelta = end - start - (toMinutes(current.end) - toMinutes(current.start));
          const oldEnd = toMinutes(current.end);
          for (const r of siblingRows) {
            const sStart = toMinutes(utcToSp(new Date(r.starts_at)).time);
            const sEnd = toMinutes(utcToSp(new Date(r.ends_at)).time);
            const shift = startDelta + (sStart >= oldEnd ? durDelta : 0);
            siblingPeriods.push({
              id: r.id,
              period: await validateSlot(tx, { professionalId, serviceId: r.service_id, date, start: sStart + shift, end: sEnd + shift }, visitIds),
            });
          }
          // Tira a visita do caminho antes de gravar (a trava do banco não deixa dois horários se encostarem nem por um instante).
          await tx.query(`UPDATE appointments SET starts_at = starts_at + interval '100 years', ends_at = ends_at + interval '100 years' WHERE id = ANY($1::uuid[])`, [visitIds]);
          for (const s of siblingPeriods) {
            await updateAppointment(tx, s.id, { professionalId, period: s.period });
          }
        }
      } else if (current.status === 'cancelado' && patch.status && patch.status !== 'cancelado') {
        // Reativar um horário cancelado: o lugar pode ter sido ocupado nesse meio tempo.
        const own = periodOf(current.date, toMinutes(current.start), toMinutes(current.end));
        await assertFree(tx, current.professional.name, current.professional.id, own, id);
      }

      if (patch.clientId && patch.clientId !== current.client.id) await getClient(tx, patch.clientId);
      await updateAppointment(tx, id, {
        clientId: patch.clientId,
        professionalId: patch.professionalId,
        serviceId: patch.serviceId,
        period,
        status: patch.status,
        notes: patch.notes,
        discountPct: patch.discountPct,
      });
      // Situação e cliente valem para a visita inteira (confirmar/cancelar o bloco todo).
      if (siblingRows.length && (patch.status || patch.clientId)) {
        await tx.query(
          `UPDATE appointments SET status = COALESCE($2::text, status), client_id = COALESCE($3::uuid, client_id), updated_at = now() WHERE id = ANY($1::uuid[])`,
          [siblingRows.map((r) => r.id), patch.status ?? null, patch.clientId ?? null],
        );
      }
      if (patch.status && patch.status !== current.status) {
        await recordStatus(tx, [id, ...siblingRows.map((r) => r.id)], patch.status, 'equipe', actorId);
      }
      await writeAudit(tx, {
        actorUserId: actorId,
        action: 'appointment.updated',
        target: id,
        details: patch,
      });
      return (await findAppointment(tx, id))!;
    }),
  );
  const old = before as Appointment | null;
  if (old) {
    const when = (a: Appointment) => `${brDay(a.date)} às ${a.start}`;
    const stamp = new Date().toISOString().slice(0, 16);
    if (updated.status === 'cancelado' && old.status !== 'cancelado') {
      await notifyAgenda(db, actorId, old.professional.id, { title: 'Horário cancelado', body: `${old.client.name} · ${old.service.name} · ${when(old)}.`, key: `cancelado:${id}` });
    } else if (old.professional.id !== updated.professional.id) {
      await notifyAgenda(db, actorId, old.professional.id, { title: 'Horário saiu da sua agenda', body: `${old.client.name} · ${old.service.name} · ${when(old)} passou para ${updated.professional.name}.`, key: `saiu:${id}:${stamp}` });
      await notifyAgenda(db, actorId, updated.professional.id, { title: 'Horário novo na sua agenda', body: `${updated.client.name} · ${updated.service.name} · ${when(updated)}.`, key: `entrou:${id}:${stamp}` });
    } else if (old.date !== updated.date || old.start !== updated.start) {
      await notifyAgenda(db, actorId, updated.professional.id, { title: 'Horário remarcado', body: `${updated.client.name} · ${updated.service.name}: de ${when(old)} para ${when(updated)}.`, key: `remarcado:${id}:${stamp}` });
    }
  }
  return updated;
}

/**
 * Cria o bloqueio. Com "todas as profissionais" e/ou "repetir até", cria um por profissional e por dia
 * (só nos dias em que o studio abre), todos na mesma série. Devolve o primeiro e quantos foram criados.
 */
export async function createBlock(db: Db, actorId: string, input: BlockInput): Promise<Block & { count: number }> {
  const professionals = input.allProfessionals
    ? (await listProfessionals(db)).filter((p) => p.active).map((p) => p.id)
    : [input.professionalId!];
  if (!input.allProfessionals && !(await findProfessional(db, input.professionalId!))) throw notFound('Profissional');
  const until = input.repeatUntil ?? input.date;
  if (addDays(input.date, 366) < until) throw new AppError(400, 'validation', 'Repita por no máximo um ano.');
  const hours = await getHours(db);
  const closed = (date: string) => !hours.studio.some((h) => h.weekday === weekdayOf(date));
  // Repetição estilo iPhone; o antigo "repetir até" vira "todos os dias até".
  const rule = input.repeat ?? (input.repeatUntil ? { freq: 'diaria' as const, interval: 1, weekdays: [], end: { type: 'data' as const, until } } : null);
  const dates = rule ? recurrenceDates(input.date, rule, closed) : [input.date];
  const repeating = dates.length > 1 || Boolean(rule) || professionals.length > 1;
  const seriesId = repeating ? randomUUID() : null;
  const created: Block[] = [];
  for (const date of dates) {
    for (const professionalId of professionals) {
      created.push(
        await insertBlock(db, {
          professionalId,
          period: periodOf(date, toMinutes(input.start), toMinutes(input.end)),
          reason: input.reason,
          createdBy: actorId,
          seriesId,
        }),
      );
    }
  }
  if (!created.length) throw new AppError(400, 'validation', 'Nenhum dia com o studio aberto nesse período.');
  await writeAudit(db, { actorUserId: actorId, action: 'block.created', target: created[0]!.id, details: { count: created.length, seriesId } });
  return { ...created[0]!, count: created.length };
}

/** Exclui o bloqueio; com `serie`, também os próximos da mesma série (a partir deste dia). */
export async function removeBlock(db: Db, actorId: string, id: string, serie = false): Promise<number> {
  if (serie) {
    const { rows } = await db.query<{ series_id: string | null; starts_at: Date }>('SELECT series_id, starts_at FROM blocks WHERE id = $1', [id]);
    if (!rows[0]) throw notFound('Bloqueio');
    if (rows[0].series_id) {
      const { rows: gone } = await db.query('DELETE FROM blocks WHERE series_id = $1 AND starts_at >= $2 RETURNING id', [rows[0].series_id, rows[0].starts_at]);
      await writeAudit(db, { actorUserId: actorId, action: 'block.series_deleted', target: id, details: { count: gone.length } });
      return gone.length;
    }
  }
  if (!(await deleteBlock(db, id))) throw notFound('Bloqueio');
  await writeAudit(db, { actorUserId: actorId, action: 'block.deleted', target: id });
  return 1;
}

export interface FreeSlot {
  date: string;
  start: string;
  end: string;
  professionalId: string;
  professionalName: string;
}

/**
 * Próximos horários livres para um serviço (qualquer profissional que faça), com as mesmas regras da
 * agenda: expediente do studio e da profissional, bloqueios e horários já marcados.
 * Usado pelo robô para oferecer horários. `minLeadMinutes`: antecedência mínima.
 */
export async function freeSlots(
  db: Db,
  serviceId: string,
  opts: { now?: Date; days?: number; limit?: number; stepMinutes?: number; minLeadMinutes?: number } = {},
): Promise<FreeSlot[]> {
  const now = opts.now ?? new Date();
  const { days = 14, limit = 3, stepMinutes = 30, minLeadMinutes = 120 } = opts;
  const service = await findService(db, serviceId);
  if (!service || !service.active) return [];
  const professionals = (await listProfessionals(db)).filter((p) => p.active && p.serviceIds.includes(serviceId));
  if (professionals.length === 0) return [];
  const hours = await getHours(db);
  const earliest = now.getTime() + minLeadMinutes * 60_000;
  const today = utcToSp(now).date;
  const found: FreeSlot[] = [];

  for (let i = 0; i < days && found.length < limit; i++) {
    const date = addDays(today, i);
    const weekday = weekdayOf(date);
    const studio = hours.studio.find((h) => h.weekday === weekday);
    if (!studio) continue;
    const dayPeriod = periodOf(date, 0, 24 * 60);
    const busy = await db.query<{ professional_id: string; starts_at: Date; ends_at: Date }>(
      `SELECT professional_id, starts_at, ends_at FROM appointments
        WHERE status <> 'cancelado' AND starts_at < $2 AND ends_at > $1
       UNION ALL
       SELECT professional_id, starts_at, ends_at FROM blocks WHERE starts_at < $2 AND ends_at > $1`,
      [dayPeriod.from, dayPeriod.to],
    );
    const daySlots: FreeSlot[] = [];
    for (const p of professionals) {
      const shift = hours.professionals[p.id]?.find((h) => h.weekday === weekday);
      if (!shift) continue;
      const open = Math.max(toMinutes(studio.start), toMinutes(shift.start));
      const close = Math.min(toMinutes(studio.end), toMinutes(shift.end));
      const mine = busy.rows.filter((b) => b.professional_id === p.id).map((b) => [new Date(b.starts_at).getTime(), new Date(b.ends_at).getTime()]);
      for (let start = Math.ceil(open / stepMinutes) * stepMinutes; start + service.durationMin <= close; start += stepMinutes) {
        const s = spToUtc(date, fromMinutes(start)).getTime();
        const e = s + service.durationMin * 60_000;
        if (s < earliest) continue;
        if (mine.some(([bs, be]) => s < be! && e > bs!)) continue;
        daySlots.push({ date, start: fromMinutes(start), end: fromMinutes(start + service.durationMin), professionalId: p.id, professionalName: p.name });
      }
    }
    // Mesmo horário com duas profissionais: oferece uma vez só.
    daySlots.sort((a, b) => a.start.localeCompare(b.start));
    for (const slot of daySlots) {
      if (found.length >= limit) break;
      if (!found.some((f) => f.date === slot.date && f.start === slot.start)) found.push(slot);
    }
  }
  return found;
}

/** Cancela este horário e os próximos da mesma série (só os ainda agendados ou confirmados). */
export async function cancelSeries(db: Db, actorId: string, id: string): Promise<number> {
  const { rows } = await db.query<{ series_id: string | null; starts_at: Date }>('SELECT series_id, starts_at FROM appointments WHERE id = $1', [id]);
  if (!rows[0]) throw notFound('Agendamento');
  if (!rows[0].series_id) throw new AppError(400, 'validation', 'Este horário não se repete.');
  const { rows: done } = await db.query(
    `UPDATE appointments SET status = 'cancelado'
      WHERE series_id = $1 AND starts_at >= $2 AND status IN ('agendado', 'confirmado') RETURNING id`,
    [rows[0].series_id, rows[0].starts_at],
  );
  await recordStatus(db, done.map((r) => (r as { id: string }).id), 'cancelado', 'equipe', actorId);
  if (done.length) {
    const { rows: who } = await db.query<{ professional_id: string; name: string }>(
      'SELECT a.professional_id, c.name FROM appointments a JOIN clients c ON c.id = a.client_id WHERE a.id = $1',
      [id],
    );
    if (who[0]) {
      await notifyAgenda(db, actorId, who[0].professional_id, {
        title: 'Horários cancelados',
        body: `${who[0].name}: ${done.length === 1 ? '1 horário da série foi cancelado' : `${done.length} horários da série foram cancelados`}.`,
        key: `serie:${id}`,
      });
    }
  }
  await writeAudit(db, { actorUserId: actorId, action: 'appointment.series_cancelled', target: id, details: { count: done.length } });
  return done.length;
}
