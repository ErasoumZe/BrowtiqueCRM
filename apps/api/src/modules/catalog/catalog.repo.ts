import { DEFAULT_COMMISSION_PCT } from '@browtique/shared';
import type {
  HoursView,
  Professional,
  ProfessionalPatch,
  Service,
  ServiceInput,
  ServicePatch,
  WeeklyHours,
} from '@browtique/shared';
import type { Db } from '../../db/db';

interface ServiceRow {
  id: string;
  name: string;
  duration_min: number;
  price_cents: number;
  card_price_cents: number | null;
  commission_pct: number;
  active: boolean;
  return_days: number | null;
}

const toService = (r: ServiceRow): Service => ({
  id: r.id,
  name: r.name,
  durationMin: r.duration_min,
  priceCents: r.price_cents,
  cardPriceCents: r.card_price_cents,
  commissionPct: r.commission_pct,
  active: r.active,
  returnDays: r.return_days,
});

const SERVICE_COLUMNS = 'id, name, duration_min, price_cents, card_price_cents, commission_pct, active, return_days';

export async function listServices(db: Db): Promise<Service[]> {
  const { rows } = await db.query<ServiceRow>(
    `SELECT ${SERVICE_COLUMNS} FROM services ORDER BY lower(name)`,
  );
  return rows.map(toService);
}

export async function findService(db: Db, id: string): Promise<Service | null> {
  const { rows } = await db.query<ServiceRow>(
    `SELECT ${SERVICE_COLUMNS} FROM services WHERE id = $1`,
    [id],
  );
  return rows[0] ? toService(rows[0]) : null;
}

export async function insertService(db: Db, input: ServiceInput): Promise<Service> {
  const { rows } = await db.query<ServiceRow>(
    `INSERT INTO services (name, duration_min, price_cents, commission_pct, active, card_price_cents, return_days)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${SERVICE_COLUMNS}`,
    [input.name, input.durationMin, input.priceCents, input.commissionPct ?? DEFAULT_COMMISSION_PCT, input.active ?? true, input.cardPriceCents ?? null, input.returnDays ?? null],
  );
  return toService(rows[0]!);
}

export async function updateService(db: Db, id: string, p: ServicePatch): Promise<Service | null> {
  const { rows } = await db.query<ServiceRow>(
    `UPDATE services SET
        name = COALESCE($2::text, name),
        duration_min = COALESCE($3::int, duration_min),
        price_cents = COALESCE($4::int, price_cents),
        active = COALESCE($5::boolean, active),
        commission_pct = COALESCE($6::int, commission_pct),
        card_price_cents = CASE WHEN $7::boolean THEN $8::int ELSE card_price_cents END,
        return_days = CASE WHEN $9::boolean THEN $10::int ELSE return_days END
      WHERE id = $1 RETURNING ${SERVICE_COLUMNS}`,
    [id, p.name ?? null, p.durationMin ?? null, p.priceCents ?? null, p.active ?? null, p.commissionPct ?? null, p.cardPriceCents !== undefined, p.cardPriceCents ?? null, p.returnDays !== undefined, p.returnDays ?? null],
  );
  return rows[0] ? toService(rows[0]) : null;
}

export async function countServices(db: Db, ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const { rows } = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM services
      WHERE id::text IN (SELECT jsonb_array_elements_text($1::text::jsonb))`,
    [JSON.stringify(ids)],
  );
  return rows[0]?.n ?? 0;
}

interface ProfessionalRow {
  id: string;
  name: string;
  active: boolean;
  earns_commission: boolean;
  service_ids: string[] | null;
  has_photo: boolean;
  user_id: string | null;
}

const PROFESSIONAL_SELECT = `
  SELECT p.id, p.name, p.active, p.earns_commission, (p.photo_key IS NOT NULL) AS has_photo, p.user_id,
         COALESCE(
           (SELECT json_agg(ps.service_id::text ORDER BY ps.service_id)
              FROM professional_services ps WHERE ps.professional_id = p.id),
           '[]'::json
         ) AS service_ids
    FROM professionals p`;

const toProfessional = (r: ProfessionalRow): Professional => ({
  id: r.id,
  name: r.name,
  active: r.active,
  earnsCommission: r.earns_commission,
  serviceIds: r.service_ids ?? [],
  photoUrl: r.has_photo ? `/api/professionals/${r.id}/photo` : null,
  userId: r.user_id,
});

export async function listProfessionals(db: Db): Promise<Professional[]> {
  const { rows } = await db.query<ProfessionalRow>(`${PROFESSIONAL_SELECT} ORDER BY lower(p.name)`);
  return rows.map(toProfessional);
}

export async function findProfessional(db: Db, id: string): Promise<Professional | null> {
  const { rows } = await db.query<ProfessionalRow>(`${PROFESSIONAL_SELECT} WHERE p.id = $1`, [id]);
  return rows[0] ? toProfessional(rows[0]) : null;
}

export async function insertProfessional(
  db: Db,
  name: string,
  active: boolean,
  earnsCommission: boolean,
): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    'INSERT INTO professionals (name, active, earns_commission) VALUES ($1, $2, $3) RETURNING id',
    [name, active, earnsCommission],
  );
  return rows[0]!.id;
}

export async function updateProfessional(
  db: Db,
  id: string,
  p: Omit<ProfessionalPatch, 'serviceIds' | 'userId'>,
): Promise<boolean> {
  const { rows } = await db.query(
    `UPDATE professionals SET name = COALESCE($2::text, name), active = COALESCE($3::boolean, active),
        earns_commission = COALESCE($4::boolean, earns_commission)
      WHERE id = $1 RETURNING id`,
    [id, p.name ?? null, p.active ?? null, p.earnsCommission ?? null],
  );
  return rows.length > 0;
}

export async function setProfessionalServices(db: Db, id: string, serviceIds: string[]) {
  await db.query('DELETE FROM professional_services WHERE professional_id = $1', [id]);
  if (serviceIds.length === 0) return;
  await db.query(
    `INSERT INTO professional_services (professional_id, service_id)
     SELECT $1, s::uuid FROM jsonb_array_elements_text($2::text::jsonb) AS s`,
    [id, JSON.stringify([...new Set(serviceIds)])],
  );
}

interface HoursRow {
  professional_id?: string;
  weekday: number;
  start_time: string;
  end_time: string;
}

const toHours = (r: HoursRow): WeeklyHours => ({
  weekday: r.weekday,
  start: r.start_time.slice(0, 5),
  end: r.end_time.slice(0, 5),
});

export async function getHours(db: Db): Promise<HoursView> {
  const [studio, prof] = await Promise.all([
    db.query<HoursRow>('SELECT weekday, start_time::text, end_time::text FROM studio_hours ORDER BY weekday'),
    db.query<HoursRow>(
      `SELECT professional_id, weekday, start_time::text, end_time::text
         FROM professional_hours ORDER BY professional_id, weekday`,
    ),
  ]);
  const professionals: HoursView['professionals'] = {};
  for (const r of prof.rows) (professionals[r.professional_id!] ??= []).push(toHours(r));
  return { studio: studio.rows.map(toHours), professionals };
}

export async function replaceStudioHours(db: Db, hours: WeeklyHours[]) {
  await db.query('DELETE FROM studio_hours');
  if (hours.length === 0) return;
  await db.query(
    `INSERT INTO studio_hours (weekday, start_time, end_time)
     SELECT x.weekday, x.start::time, x."end"::time
       FROM jsonb_to_recordset($1::text::jsonb) AS x(weekday smallint, start text, "end" text)`,
    [JSON.stringify(hours)],
  );
}

export async function replaceProfessionalHours(db: Db, id: string, hours: WeeklyHours[]) {
  await db.query('DELETE FROM professional_hours WHERE professional_id = $1', [id]);
  if (hours.length === 0) return;
  await db.query(
    `INSERT INTO professional_hours (professional_id, weekday, start_time, end_time)
     SELECT $1, x.weekday, x.start::time, x."end"::time
       FROM jsonb_to_recordset($2::text::jsonb) AS x(weekday smallint, start text, "end" text)`,
    [id, JSON.stringify(hours)],
  );
}
