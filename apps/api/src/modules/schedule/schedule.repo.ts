import { utcToSp, type Appointment, type AppointmentStatus, type Block, type StatusChange, type StatusSource } from '@browtique/shared';
import type { Db } from '../../db/db';
import { notify } from '../notifications/notifications.service';

/** Período em UTC (ISO), fim exclusivo. */
export interface Period {
  from: string;
  to: string;
}

interface AppointmentRow {
  id: string;
  starts_at: Date;
  ends_at: Date;
  status: AppointmentStatus;
  notes: string;
  client_id: string;
  client_name: string;
  client_phone: string;
  client_color: string | null;
  client_birthday: boolean;
  client_lead_source: string | null;
  products: { id: string; product_id: string; name: string; quantity: number; price_cents: number; sold: boolean }[] | null;
  professional_id: string;
  professional_name: string;
  service_id: string;
  service_name: string;
  price_cents: number;
  card_price_cents: number | null;
  discount_pct: number;
  paid_cents: number;
  series_id: string | null;
  visit_id: string | null;
}

const APPOINTMENT_SELECT = `
  SELECT a.id, a.starts_at, a.ends_at, a.status, a.notes, a.discount_pct, a.series_id, a.visit_id,
         c.id AS client_id, c.name AS client_name, c.phone AS client_phone, c.lead_source AS client_lead_source,
         (c.birth_date IS NOT NULL
           AND to_char(c.birth_date, 'MM-DD') = to_char(a.starts_at AT TIME ZONE 'America/Sao_Paulo', 'MM-DD')) AS client_birthday,
         COALESCE(
           CASE WHEN c.birth_date IS NOT NULL
                 AND to_char(c.birth_date, 'MM-DD') = to_char(a.starts_at AT TIME ZONE 'America/Sao_Paulo', 'MM-DD')
                THEN (SELECT cc.color FROM client_colors cc WHERE cc.role = 'aniversario') END,
           (SELECT cc.color FROM client_colors cc WHERE cc.id = c.color_id)) AS client_color,
         (SELECT json_agg(json_build_object('id', ap.id, 'product_id', ap.product_id, 'name', pr.name, 'quantity', ap.quantity,
                 'price_cents', ap.price_cents, 'sold', ap.payment_id IS NOT NULL) ORDER BY ap.created_at)
            FROM appointment_products ap JOIN products pr ON pr.id = ap.product_id WHERE ap.appointment_id = a.id) AS products,
         p.id AS professional_id, p.name AS professional_name,
         s.id AS service_id, s.name AS service_name, s.price_cents, s.card_price_cents,
         COALESCE((SELECT sum(pay.amount_cents) FROM payments pay WHERE pay.appointment_id = a.id), 0)::int
           AS paid_cents
    FROM appointments a
    JOIN clients c ON c.id = a.client_id
    JOIN professionals p ON p.id = a.professional_id
    JOIN services s ON s.id = a.service_id`;

function toAppointment(r: AppointmentRow): Appointment {
  const start = utcToSp(r.starts_at);
  return {
    id: r.id,
    client: { id: r.client_id, name: r.client_name, phone: r.client_phone, color: r.client_color, leadSource: r.client_lead_source, birthday: Boolean(r.client_birthday) },
    products: (r.products ?? []).map((p) => ({ id: p.id, productId: p.product_id, name: p.name, quantity: p.quantity, priceCents: p.price_cents, sold: p.sold })),
    professional: { id: r.professional_id, name: r.professional_name },
    service: { id: r.service_id, name: r.service_name },
    date: start.date,
    start: start.time,
    end: utcToSp(r.ends_at).time,
    status: r.status,
    notes: r.notes,
    priceCents: Math.round((r.price_cents * (100 - r.discount_pct)) / 100),
    fullPriceCents: r.price_cents,
    discountPct: r.discount_pct,
    cardPriceCents: r.card_price_cents,
    paidCents: r.paid_cents,
    seriesId: r.series_id,
    visitId: r.visit_id,
  };
}

export async function listAppointments(db: Db, period: Period): Promise<Appointment[]> {
  const { rows } = await db.query<AppointmentRow>(
    `${APPOINTMENT_SELECT}
      WHERE a.starts_at >= $1::timestamptz AND a.starts_at < $2::timestamptz
      ORDER BY a.starts_at, lower(p.name)`,
    [period.from, period.to],
  );
  return rows.map(toAppointment);
}

export async function listClientAppointments(db: Db, clientId: string): Promise<Appointment[]> {
  const { rows } = await db.query<AppointmentRow>(
    `${APPOINTMENT_SELECT} WHERE a.client_id = $1 ORDER BY a.starts_at DESC LIMIT 200`,
    [clientId],
  );
  return rows.map(toAppointment);
}

export async function findAppointment(db: Db, id: string): Promise<Appointment | null> {
  const { rows } = await db.query<AppointmentRow>(`${APPOINTMENT_SELECT} WHERE a.id = $1`, [id]);
  return rows[0] ? toAppointment(rows[0]) : null;
}

/** Primeiro agendamento ativo da profissional que se sobrepõe ao período. */
export async function findOverlappingAppointment(
  db: Db,
  professionalId: string,
  period: Period,
  /** Horários que não contam (o próprio, ou os da mesma visita que vão mudar junto). */
  except: string | string[] | null,
): Promise<{ starts_at: Date; ends_at: Date } | undefined> {
  const ids = except === null ? [] : Array.isArray(except) ? except : [except];
  const { rows } = await db.query<{ starts_at: Date; ends_at: Date }>(
    `SELECT starts_at, ends_at FROM appointments
      WHERE professional_id = $1 AND status <> 'cancelado'
        AND starts_at < $3::timestamptz AND ends_at > $2::timestamptz
        AND NOT (id = ANY($4::uuid[]))
      ORDER BY starts_at LIMIT 1`,
    [professionalId, period.from, period.to, ids],
  );
  return rows[0];
}

export async function findOverlappingBlock(
  db: Db,
  professionalId: string,
  period: Period,
): Promise<{ reason: string } | undefined> {
  const { rows } = await db.query<{ reason: string }>(
    `SELECT reason FROM blocks
      WHERE professional_id = $1 AND starts_at < $3::timestamptz AND ends_at > $2::timestamptz
      ORDER BY starts_at LIMIT 1`,
    [professionalId, period.from, period.to],
  );
  return rows[0];
}

export async function insertAppointment(
  db: Db,
  data: { clientId: string; professionalId: string; serviceId: string; period: Period; createdBy: string | null; seriesId?: string | null; visitId?: string | null },
): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO appointments (client_id, professional_id, service_id, starts_at, ends_at, created_by, series_id, visit_id)
     VALUES ($1, $2, $3, $4::timestamptz, $5::timestamptz, $6, $7, $8) RETURNING id`,
    [data.clientId, data.professionalId, data.serviceId, data.period.from, data.period.to, data.createdBy, data.seriesId ?? null, data.visitId ?? null],
  );
  const id = rows[0]!.id;
  await recordStatus(db, [id], 'agendado', data.createdBy ? 'equipe' : 'sistema', data.createdBy);
  return id;
}

/** Anota a nova situação na linha do tempo de cada horário. */
export async function recordStatus(
  db: Db,
  ids: string[],
  status: AppointmentStatus,
  source: StatusSource,
  actorId: string | null,
): Promise<void> {
  if (!ids.length) return;
  if (status === 'atendido') {
    // Indicada vindo pela primeira vez: avisa quem cuida das clientes.
    const { rows: firsts } = await db.query<{ id: string; name: string; referrer_id: string; referrer: string }>(
      `SELECT DISTINCT c.id, c.name, r.id AS referrer_id, r.name AS referrer
         FROM appointments a JOIN clients c ON c.id = a.client_id JOIN clients r ON r.id = c.referred_by_id
        WHERE a.id = ANY($1::uuid[])
          AND NOT EXISTS (SELECT 1 FROM appointments o WHERE o.client_id = c.id AND o.status = 'atendido' AND NOT (o.id = ANY($1::uuid[])))`,
      [ids],
    );
    for (const f of firsts) {
      await notify(db, {
        kind: 'indicacao',
        title: 'Indicação concretizada 🎁',
        body: `${f.name}, indicada por ${f.referrer}, veio ao studio pela primeira vez.`,
        link: `/clientes/${f.referrer_id}`,
        dedupeKey: `indicacao:${f.id}`,
      }, { screen: 'clientes' }, { exceptUserId: actorId });
    }
    // Depois do primeiro atendimento, "Cliente nova" (ou sem cor) vira "Cliente do studio". Cor escolhida à mão fica.
    await db.query(
      `UPDATE clients c SET color_id = (SELECT id FROM client_colors WHERE role = 'studio'), updated_at = now()
        WHERE c.id IN (SELECT client_id FROM appointments WHERE id = ANY($1::uuid[]))
          AND EXISTS (SELECT 1 FROM client_colors WHERE role = 'studio')
          AND (c.color_id IS NULL OR c.color_id = (SELECT id FROM client_colors WHERE role = 'nova'))`,
      [ids],
    );
  }
  await db.query(
    `INSERT INTO appointment_status_history (appointment_id, status, source, actor_user_id)
     SELECT unnest($1::uuid[]), $2, $3, $4`,
    [ids, status, source, actorId],
  );
}

export async function listStatusHistory(db: Db, appointmentId: string): Promise<StatusChange[]> {
  const { rows } = await db.query<{ status: AppointmentStatus; source: StatusSource; by: string | null; at: Date }>(
    `SELECT h.status, h.source, u.name AS by, h.changed_at AS at
       FROM appointment_status_history h LEFT JOIN users u ON u.id = h.actor_user_id
      WHERE h.appointment_id = $1 ORDER BY h.changed_at, h.id`,
    [appointmentId],
  );
  return rows.map((r) => ({ status: r.status, source: r.source, by: r.by, at: new Date(r.at).toISOString() }));
}

export async function updateAppointment(
  db: Db,
  id: string,
  data: { clientId?: string; professionalId?: string; serviceId?: string; period?: Period; status?: AppointmentStatus; notes?: string; discountPct?: number },
): Promise<void> {
  await db.query(
    `UPDATE appointments SET
        professional_id = COALESCE($2::uuid, professional_id),
        service_id = COALESCE($3::uuid, service_id),
        starts_at = COALESCE($4::timestamptz, starts_at),
        ends_at = COALESCE($5::timestamptz, ends_at),
        status = COALESCE($6::text, status),
        notes = COALESCE($7::text, notes),
        discount_pct = COALESCE($8::int, discount_pct),
        client_id = COALESCE($9::uuid, client_id),
        updated_at = now()
      WHERE id = $1`,
    [
      id,
      data.professionalId ?? null,
      data.serviceId ?? null,
      data.period?.from ?? null,
      data.period?.to ?? null,
      data.status ?? null,
      data.notes ?? null,
      data.discountPct ?? null,
      data.clientId ?? null,
    ],
  );
}

interface BlockRow {
  id: string;
  professional_id: string;
  starts_at: Date;
  ends_at: Date;
  reason: string;
  series_id: string | null;
}

const toBlock = (r: BlockRow): Block => {
  const start = utcToSp(r.starts_at);
  return {
    id: r.id,
    professionalId: r.professional_id,
    date: start.date,
    start: start.time,
    end: utcToSp(r.ends_at).time,
    reason: r.reason,
    seriesId: r.series_id,
  };
};

export async function listBlocks(db: Db, period: Period): Promise<Block[]> {
  const { rows } = await db.query<BlockRow>(
    `SELECT id, professional_id, starts_at, ends_at, reason, series_id FROM blocks
      WHERE starts_at < $2::timestamptz AND ends_at > $1::timestamptz
      ORDER BY starts_at`,
    [period.from, period.to],
  );
  return rows.map(toBlock);
}

export async function insertBlock(
  db: Db,
  data: { professionalId: string; period: Period; reason: string; createdBy: string; seriesId?: string | null },
): Promise<Block> {
  const { rows } = await db.query<BlockRow>(
    `INSERT INTO blocks (professional_id, starts_at, ends_at, reason, created_by, series_id)
     VALUES ($1, $2::timestamptz, $3::timestamptz, $4, $5, $6)
     RETURNING id, professional_id, starts_at, ends_at, reason, series_id`,
    [data.professionalId, data.period.from, data.period.to, data.reason, data.createdBy, data.seriesId ?? null],
  );
  return toBlock(rows[0]!);
}

export async function deleteBlock(db: Db, id: string): Promise<boolean> {
  const { rows } = await db.query('DELETE FROM blocks WHERE id = $1 RETURNING id', [id]);
  return rows.length > 0;
}
