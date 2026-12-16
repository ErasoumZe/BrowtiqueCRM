import { searchKey, type Client, type ClientInput, type ClientColor, type ClientList, type SegmentItem } from '@browtique/shared';
import type { Db } from '../../db/db';

interface ClientRow {
  id: string;
  name: string;
  phone: string;
  birth_date: string | null;
  cpf: string | null;
  email: string | null;
  city: string | null;
  address: string | null;
  notes: string | null;
  lead_source: string | null;
  color: ClientColor | null;
  referred_by: { id: string; name: string } | null;
  anonymized_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

const COLUMNS = `id, name, phone, to_char(birth_date, 'YYYY-MM-DD') AS birth_date, cpf, email, city, address, notes, lead_source,
  (SELECT json_build_object('id', cc.id, 'name', cc.name, 'color', cc.color, 'role', cc.role) FROM client_colors cc WHERE cc.id = clients.color_id) AS color,
  (SELECT json_build_object('id', rb.id, 'name', rb.name) FROM clients rb WHERE rb.id = clients.referred_by_id) AS referred_by,
  anonymized_at, created_at, updated_at`;
export const PAGE_SIZE = 50;

const toClient = (r: ClientRow): Client => ({
  id: r.id,
  name: r.name,
  phone: r.phone,
  birthDate: r.birth_date,
  cpf: r.cpf,
  email: r.email,
  city: r.city,
  address: r.address,
  notes: r.notes,
  leadSource: r.lead_source,
  color: r.color,
  referredBy: r.referred_by,
  anonymized: r.anonymized_at !== null,
  createdAt: new Date(r.created_at).toISOString(),
  updatedAt: new Date(r.updated_at).toISOString(),
});

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export async function searchClients(db: Db, q: string, offset: number): Promise<ClientList> {
  const digits = q.replace(/\D/g, '');
  const byPhone = digits.length >= 3 && !/[a-zà-ú]/i.test(q);
  const term = `%${escapeLike(byPhone ? digits : searchKey(q))}%`;
  const where = `anonymized_at IS NULL AND ${byPhone ? 'phone' : 'search_name'} LIKE $1`;

  const [{ rows }, count] = await Promise.all([
    db.query<ClientRow>(
      `SELECT ${COLUMNS} FROM clients WHERE ${where} ORDER BY search_name, id LIMIT $2 OFFSET $3`,
      [term, PAGE_SIZE, offset],
    ),
    db.query<{ total: number }>(`SELECT count(*)::int AS total FROM clients WHERE ${where}`, [term]),
  ]);
  return { items: rows.map(toClient), total: count.rows[0]?.total ?? 0 };
}

export async function findSimilar(db: Db, name: string): Promise<Client[]> {
  const key = searchKey(name).replace(/\b(da|de|do|das|dos|e)\b/g, '').replace(/\s+/g, ' ').trim();
  const words = key.split(' ').filter(Boolean);
  if (words.length === 0) return [];
  const first = words[0]!;
  const last = words[words.length - 1]!;
  const { rows } = await db.query<ClientRow>(
    `SELECT ${COLUMNS} FROM clients
      WHERE anonymized_at IS NULL
        AND (search_name = $1
             OR ($2 <> $3 AND split_part(search_name, ' ', 1) = $2 AND search_name LIKE '% ' || $3))
      ORDER BY search_name LIMIT 5`,
    [searchKey(name), first, last],
  );
  return rows.map(toClient);
}

export async function findClient(db: Db, id: string): Promise<Client | null> {
  const { rows } = await db.query<ClientRow>(`SELECT ${COLUMNS} FROM clients WHERE id = $1`, [id]);
  return rows[0] ? toClient(rows[0]) : null;
}

/** Devolve o id de outra cliente que já usa o telefone ou o CPF. */
export async function findConflict(
  db: Db,
  field: 'phone' | 'cpf',
  value: string,
  exceptId: string | null,
): Promise<string | undefined> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM clients WHERE ${field} = $1 AND ($2::uuid IS NULL OR id <> $2::uuid)`,
    [value, exceptId],
  );
  return rows[0]?.id;
}

export async function insertClient(db: Db, input: ClientInput): Promise<Client> {
  const { rows } = await db.query<ClientRow>(
    `INSERT INTO clients (name, search_name, phone, birth_date, cpf, email, city, lead_source, color_id, address, notes, referred_by_id)
     VALUES ($1, $2, $3, $4::date, $5, $6, $7, $8, COALESCE($9::uuid, (SELECT id FROM client_colors WHERE role = 'nova')), $10, $11, $12)
     RETURNING ${COLUMNS}`,
    [input.name, searchKey(input.name), input.phone, input.birthDate, input.cpf, input.email ?? null, input.city ?? null, input.leadSource ?? null, input.colorId ?? null, input.address ?? null, input.notes ?? null, input.referredById ?? null],
  );
  return toClient(rows[0]!);
}

export async function updateClient(
  db: Db,
  id: string,
  patch: Partial<ClientInput>,
): Promise<Client> {
  const { rows } = await db.query<ClientRow>(
    `UPDATE clients SET
        name = COALESCE($2::text, name),
        search_name = COALESCE($3::text, search_name),
        phone = COALESCE($4::text, phone),
        cpf = CASE WHEN $5::boolean THEN $6::text ELSE cpf END,
        birth_date = COALESCE($7::date, birth_date),
        email = CASE WHEN $8::boolean THEN $9::text ELSE email END,
        city = CASE WHEN $10::boolean THEN $11::text ELSE city END,
        lead_source = CASE WHEN $12::boolean THEN $13::text ELSE lead_source END,
        color_id = CASE WHEN $14::boolean THEN $15::uuid ELSE color_id END,
        address = CASE WHEN $16::boolean THEN $17::text ELSE address END,
        notes = CASE WHEN $18::boolean THEN $19::text ELSE notes END,
        referred_by_id = CASE WHEN $20::boolean THEN $21::uuid ELSE referred_by_id END,
        updated_at = now()
      WHERE id = $1 RETURNING ${COLUMNS}`,
    [
      id,
      patch.name ?? null,
      patch.name ? searchKey(patch.name) : null,
      patch.phone ?? null,
      patch.cpf !== undefined,
      patch.cpf ?? null,
      patch.birthDate ?? null,
      patch.email !== undefined,
      patch.email ?? null,
      patch.city !== undefined,
      patch.city ?? null,
      patch.leadSource !== undefined,
      patch.leadSource ?? null,
      patch.colorId !== undefined,
      patch.colorId ?? null,
      patch.address !== undefined,
      patch.address ?? null,
      patch.notes !== undefined,
      patch.notes ?? null,
      patch.referredById !== undefined,
      patch.referredById ?? null,
    ],
  );
  return toClient(rows[0]!);
}

export async function anonymizeClient(db: Db, id: string): Promise<Client> {
  const { rows } = await db.query<ClientRow>(
    `UPDATE clients SET
        name = 'Cliente removida',
        search_name = 'cliente removida',
        phone = '+000' || replace(id::text, '-', ''),
        cpf = NULL,
        email = NULL,
        city = NULL,
        birth_date = NULL,
        anonymized_at = now(),
        updated_at = now()
      WHERE id = $1 RETURNING ${COLUMNS}`,
    [id],
  );
  return toClient(rows[0]!);
}

/** Dos telefones e CPFs informados, quais já existem no banco. */
export async function existingKeys(db: Db, phones: string[], cpfs: string[]) {
  const [p, c] = await Promise.all([
    db.query<{ phone: string; cpf: string | null }>(
      `SELECT phone, cpf FROM clients
        WHERE phone IN (SELECT jsonb_array_elements_text($1::text::jsonb))`,
      [JSON.stringify(phones)],
    ),
    db.query<{ cpf: string }>(
      `SELECT cpf FROM clients WHERE cpf IN (SELECT jsonb_array_elements_text($1::text::jsonb))`,
      [JSON.stringify(cpfs)],
    ),
  ]);
  return {
    phones: new Map(p.rows.map((r) => [r.phone, r.cpf])),
    cpfs: new Set(c.rows.map((r) => r.cpf)),
  };
}

export async function bulkInsertClients(
  db: Db,
  rows: { name: string; phone: string; cpf: string | null }[],
): Promise<void> {
  if (rows.length === 0) return;
  await db.query(
    `INSERT INTO clients (name, search_name, phone, cpf)
     SELECT x.name, x.search_name, x.phone, x.cpf
       FROM jsonb_to_recordset($1::text::jsonb) AS x(name text, search_name text, phone text, cpf text)`,
    [JSON.stringify(rows.map((r) => ({ ...r, search_name: searchKey(r.name) })))],
  );
}

export async function bulkFillCpf(db: Db, rows: { phone: string; cpf: string }[]): Promise<void> {
  if (rows.length === 0) return;
  await db.query(
    `UPDATE clients c SET cpf = x.cpf, updated_at = now()
       FROM jsonb_to_recordset($1::text::jsonb) AS x(phone text, cpf text)
      WHERE c.phone = x.phone AND c.cpf IS NULL`,
    [JSON.stringify(rows)],
  );
}

// ---------- Listas prontas (como no MinhaAgenda) ----------

const SEGMENT_LIMIT = 300;
const TODAY_SP = `(now() AT TIME ZONE 'America/Sao_Paulo')::date`;
const LAST_VISIT = `(SELECT max((a.starts_at AT TIME ZONE 'America/Sao_Paulo')::date) FROM appointments a
                      WHERE a.client_id = c.id AND a.status = 'atendido')`;
const NO_FUTURE = `NOT EXISTS (SELECT 1 FROM appointments f WHERE f.client_id = c.id
                       AND f.status IN ('agendado', 'confirmado') AND f.starts_at > now())`;
const PREFIXED = COLUMNS.replace(/\bclients\.(color_id|referred_by_id)\b/g, 'c.$1')
  .split(',')
  .map((col) => col.trim())
  .join(', ');

type SegRow = ClientRow & { last_visit: string | null; service?: string; due_date?: string };
const toItem = (r: SegRow): SegmentItem => ({
  client: toClient(r),
  lastVisit: r.last_visit,
  ...(r.service ? { service: r.service, dueDate: r.due_date } : {}),
});

/** Sumidas: a última visita foi há `days` dias ou mais e não há horário marcado. */
export async function listSumidas(db: Db, days: number): Promise<SegmentItem[]> {
  const { rows } = await db.query<SegRow>(
    `SELECT * FROM (
        SELECT ${PREFIXED.replace(/(^|, )(id|name|phone|cpf|email|city|address|notes|lead_source|anonymized_at|created_at|updated_at)\b/g, '$1c.$2')},
               to_char(${LAST_VISIT}, 'YYYY-MM-DD') AS last_visit
          FROM clients c
         WHERE c.anonymized_at IS NULL AND ${NO_FUTURE}) x
      WHERE last_visit IS NOT NULL AND last_visit::date <= ${TODAY_SP} - $1::int
      ORDER BY last_visit DESC LIMIT ${SEGMENT_LIMIT}`,
    [days],
  );
  return rows.map(toItem);
}

/** Retornos: pelo retorno sugerido de cada serviço, quem já devia (ou vai, em até 7 dias) voltar e não marcou. */
export async function listRetornos(db: Db): Promise<SegmentItem[]> {
  const { rows } = await db.query<SegRow>(
    `SELECT DISTINCT ON (c.id) ${PREFIXED.replace(/(^|, )(id|name|phone|cpf|email|city|address|notes|lead_source|anonymized_at|created_at|updated_at)\b/g, '$1c.$2')},
            to_char(${LAST_VISIT}, 'YYYY-MM-DD') AS last_visit,
            v.service, to_char(v.due, 'YYYY-MM-DD') AS due_date
       FROM clients c
       JOIN LATERAL (
         SELECT s.name AS service, max((a.starts_at AT TIME ZONE 'America/Sao_Paulo')::date) + s.return_days AS due
           FROM appointments a JOIN services s ON s.id = a.service_id
          WHERE a.client_id = c.id AND a.status = 'atendido' AND s.return_days IS NOT NULL
          GROUP BY s.id, s.name, s.return_days
       ) v ON v.due <= ${TODAY_SP} + 7
      WHERE c.anonymized_at IS NULL AND ${NO_FUTURE}
      ORDER BY c.id, v.due`,
  );
  return rows.map(toItem).sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? '')).slice(0, SEGMENT_LIMIT);
}

/** Aniversariantes do mês (1–12), em ordem de dia. */
export async function listAniversariantes(db: Db, month: number): Promise<SegmentItem[]> {
  const { rows } = await db.query<SegRow>(
    `SELECT ${PREFIXED.replace(/(^|, )(id|name|phone|cpf|email|city|address|notes|lead_source|anonymized_at|created_at|updated_at)\b/g, '$1c.$2')},
            to_char(${LAST_VISIT}, 'YYYY-MM-DD') AS last_visit
       FROM clients c
      WHERE c.anonymized_at IS NULL AND c.birth_date IS NOT NULL AND EXTRACT(MONTH FROM c.birth_date) = $1
      ORDER BY EXTRACT(DAY FROM c.birth_date), c.search_name LIMIT ${SEGMENT_LIMIT}`,
    [month],
  );
  return rows.map(toItem);
}
