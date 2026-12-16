import {
  addDays,
  DEFAULT_LAYOUT,
  layoutSchema,
  spToUtc,
  utcToSp,
  weekdayOf,
  type DashboardData,
  type DashboardPeriod,
  type Me,
  type Screen,
  type Widget,
} from '@browtique/shared';
import type { Db } from '../../db/db';

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const iso = (d: Date | string) => new Date(d).toISOString();

/** Período escolhido e o período anterior equivalente (para comparar). */
export function periodRange(key: DashboardPeriod, today: string): DashboardData['period'] {
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  const pad = (n: number) => String(n).padStart(2, '0');
  const daysIn = (yy: number, mm: number) => new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  if (key === 'semana') {
    const monday = addDays(today, -((weekdayOf(today) + 6) % 7));
    return { key, from: monday, to: today, prevFrom: addDays(monday, -7), prevTo: addDays(today, -7) };
  }
  if (key === '30d') return { key, from: addDays(today, -29), to: today, prevFrom: addDays(today, -59), prevTo: addDays(today, -30) };
  if (key === 'ano') return { key, from: `${y}-01-01`, to: today, prevFrom: `${y - 1}-01-01`, prevTo: `${y - 1}-${pad(m)}-${pad(Math.min(d, daysIn(y - 1, m)))}` };
  // mês: do dia 1 até hoje, comparado com o mesmo trecho do mês anterior
  const pm = m === 1 ? 12 : m - 1;
  const py = m === 1 ? y - 1 : y;
  return { key, from: `${y}-${pad(m)}-01`, to: today, prevFrom: `${py}-${pad(pm)}-01`, prevTo: `${py}-${pad(pm)}-${pad(Math.min(d, daysIn(py, pm)))}` };
}

const has = (screens: Screen[], ...need: Screen[]) => need.some((s) => screens.includes(s));

/** Datas de [from, to] (inclusive). */
function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

const minutes = (t: string) => {
  const [h, mm] = t.split(':').map(Number);
  return h! * 60 + mm!;
};

export async function dashboard(
  db: Db,
  me: Me,
  opts: { period: DashboardPeriod; professionalId: string | null; now?: Date },
): Promise<DashboardData> {
  const now = opts.now ?? new Date();
  const today = utcToSp(now).date;
  const period = periodRange(opts.period, today);
  const prof = opts.professionalId;
  const screens = me.screens;
  const money = has(screens, 'financeiro');
  const agendaOk = has(screens, 'agenda');
  const startOf = (date: string) => spToUtc(date, '00:00').toISOString();
  const endOf = (date: string) => spToUtc(addDays(date, 1), '00:00').toISOString();

  const professionals = (
    await db.query<{ id: string; name: string }>('SELECT id, name FROM professionals WHERE active ORDER BY name')
  ).rows;
  const data: DashboardData = { period, professionalId: prof, professionals };

  // ---------- Hoje ----------
  if (money || agendaOk) {
    const appts = await db.query<{ starts_at: Date; ends_at: Date; status: string; client: string; service: string }>(
      `SELECT a.starts_at, a.ends_at, a.status, c.name AS client, s.name AS service
         FROM appointments a JOIN clients c ON c.id = a.client_id JOIN services s ON s.id = a.service_id
        WHERE a.status NOT IN ('cancelado') AND a.starts_at >= $1 AND a.starts_at < $2 AND ($3::uuid IS NULL OR a.professional_id = $3::uuid)
        ORDER BY a.starts_at`,
      [startOf(today), endOf(today), prof],
    );
    const list = agendaOk ? appts.rows.filter((a) => a.status !== 'faltou') : [];
    const next = list.find((a) => new Date(a.starts_at) > now);
    let revenueCents: number | null = null;
    if (money) {
      const r = await db.query<{ total: number }>(
        `SELECT COALESCE(sum(amount_cents), 0)::int AS total FROM payments WHERE paid_on = $1 AND ($2::uuid IS NULL OR professional_id = $2::uuid)`,
        [today, prof],
      );
      revenueCents = r.rows[0]!.total;
    }
    data.today = {
      revenueCents,
      appointments: list.length,
      done: list.filter((a) => a.status === 'atendido' || new Date(a.ends_at) <= now).length,
      next: next ? { start: utcToSp(next.starts_at).time, client: next.client.split(' ')[0]!, service: next.service } : null,
    };
  }

  // ---------- Vendas ----------
  if (money) {
    const totals = await db.query<{ cur: number; prev: number; n: number }>(
      `SELECT COALESCE(sum(amount_cents) FILTER (WHERE paid_on BETWEEN $1 AND $2), 0)::int AS cur,
              COALESCE(sum(amount_cents) FILTER (WHERE paid_on BETWEEN $3 AND $4), 0)::int AS prev,
              count(*) FILTER (WHERE paid_on BETWEEN $1 AND $2)::int AS n
         FROM payments WHERE ($5::uuid IS NULL OR professional_id = $5::uuid)`,
      [period.from, period.to, period.prevFrom, period.prevTo, prof],
    );
    const bucket = opts.period === 'ano' ? 'mes' : 'dia';
    const rows = await db.query<{ k: string; cents: number }>(
      `SELECT ${bucket === 'mes' ? `to_char(paid_on, 'YYYY-MM')` : `to_char(paid_on, 'YYYY-MM-DD')`} AS k, sum(amount_cents)::int AS cents
         FROM payments WHERE paid_on BETWEEN $1 AND $2 AND ($3::uuid IS NULL OR professional_id = $3::uuid) GROUP BY 1`,
      [period.from, period.to, prof],
    );
    const byKey = new Map(rows.rows.map((r) => [r.k, r.cents]));
    const series =
      bucket === 'mes'
        ? Array.from({ length: Number(today.slice(5, 7)) }, (_, i) => {
            const k = `${today.slice(0, 4)}-${String(i + 1).padStart(2, '0')}`;
            return { label: MONTHS[i]!, date: `${k}-01`, cents: byKey.get(k) ?? 0 };
          })
        : datesBetween(period.from, period.to).map((date) => ({ label: `${date.slice(8)}/${date.slice(5, 7)}`, date, cents: byKey.get(date) ?? 0 }));
    const t = totals.rows[0]!;
    data.sales = { totalCents: t.cur, prevTotalCents: t.prev, count: t.n, ticketCents: t.n ? Math.round(t.cur / t.n) : 0, series, bucket };

    const services = await db.query<{ name: string; count: number; revenue: number }>(
      `SELECT s.name, count(DISTINCT p.appointment_id)::int AS count, sum(p.amount_cents)::int AS revenue
         FROM payments p JOIN appointments a ON a.id = p.appointment_id JOIN services s ON s.id = a.service_id
        WHERE p.paid_on BETWEEN $1 AND $2 AND ($3::uuid IS NULL OR p.professional_id = $3::uuid)
        GROUP BY s.name ORDER BY revenue DESC LIMIT 6`,
      [period.from, period.to, prof],
    );
    data.services = services.rows.map((r) => ({ name: r.name, count: r.count, revenueCents: r.revenue }));
  }

  // ---------- Equipe ----------
  // Atendimentos e ocupação contam o período inteiro (o que já está agendado também), não só até hoje.
  const [py, pm] = today.split('-').map(Number) as [number, number];
  const teamEnd =
    opts.period === 'mes'
      ? `${today.slice(0, 7)}-${String(new Date(Date.UTC(py, pm, 0)).getUTCDate()).padStart(2, '0')}`
      : opts.period === 'semana'
        ? addDays(period.from, 6)
        : opts.period === 'ano'
          ? `${py}-12-31`
          : period.to;
  if (money || agendaOk) {
    const appts = await db.query<{ professional_id: string; n: number; booked: number }>(
      `SELECT professional_id, count(*)::int AS n, COALESCE(sum(EXTRACT(EPOCH FROM (ends_at - starts_at)) / 60), 0)::int AS booked
         FROM appointments WHERE status NOT IN ('cancelado', 'faltou') AND starts_at >= $1 AND starts_at < $2 GROUP BY 1`,
      [startOf(period.from), endOf(teamEnd)],
    );
    const revenue = money
      ? (
          await db.query<{ professional_id: string; cents: number }>(
            `SELECT professional_id, sum(amount_cents)::int AS cents FROM payments
              WHERE professional_id IS NOT NULL AND paid_on BETWEEN $1 AND $2 GROUP BY 1`,
            [period.from, period.to],
          )
        ).rows
      : [];
    const hours = await db.query<{ professional_id: string; weekday: number; start_time: string; end_time: string }>(
      'SELECT professional_id, weekday, start_time::text, end_time::text FROM professional_hours',
    );
    const days = datesBetween(period.from, teamEnd);
    data.team = professionals
      .map((p) => {
        const a = appts.rows.find((r) => r.professional_id === p.id);
        const available = days.reduce((sum, date) => {
          const h = hours.rows.find((r) => r.professional_id === p.id && r.weekday === weekdayOf(date));
          return sum + (h ? minutes(h.end_time) - minutes(h.start_time) : 0);
        }, 0);
        return {
          id: p.id,
          name: p.name,
          revenueCents: money ? (revenue.find((r) => r.professional_id === p.id)?.cents ?? 0) : null,
          appointments: a?.n ?? 0,
          occupancyPct: available ? Math.min(100, Math.round(((a?.booked ?? 0) / available) * 100)) : null,
        };
      })
      .sort((x, y) => (y.revenueCents ?? y.appointments) - (x.revenueCents ?? x.appointments));
  }

  // ---------- Agenda ----------
  if (agendaOk) {
    const monthStart = `${today.slice(0, 7)}-01`;
    const nextMonth = addDays(monthStart, 32).slice(0, 7) + '-01';
    const perDay = await db.query<{ d: string; n: number }>(
      `SELECT to_char(starts_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS d, count(*)::int AS n
         FROM appointments WHERE status NOT IN ('cancelado') AND starts_at >= $1 AND starts_at < $2 AND ($3::uuid IS NULL OR professional_id = $3::uuid)
        GROUP BY 1`,
      [startOf(monthStart), startOf(nextMonth), prof],
    );
    const next = await db.query<{ id: string; starts_at: Date; status: string; client: string; service: string; professional: string }>(
      `SELECT a.id, a.starts_at, a.status, c.name AS client, s.name AS service, p.name AS professional
         FROM appointments a JOIN clients c ON c.id = a.client_id JOIN services s ON s.id = a.service_id JOIN professionals p ON p.id = a.professional_id
        WHERE a.status IN ('agendado', 'confirmado') AND a.starts_at >= $1 AND ($2::uuid IS NULL OR a.professional_id = $2::uuid)
        ORDER BY a.starts_at LIMIT 8`,
      [iso(now), prof],
    );
    data.agenda = {
      month: today.slice(0, 7),
      days: Object.fromEntries(perDay.rows.map((r) => [r.d, r.n])),
      next: next.rows.map((r) => {
        const sp = utcToSp(r.starts_at);
        return { id: r.id, date: sp.date, start: sp.time, client: r.client, service: r.service, professional: r.professional, status: r.status };
      }),
    };
  }

  // ---------- Sem resposta (WhatsApp) ----------
  if (has(screens, 'whatsapp')) {
    const waiting = await db.query<{ id: string; name: string; since: Date; preview: string; total: number }>(
      `SELECT cv.id, COALESCE(c.name, cv.contact_name, cv.phone) AS name, last.created_at AS since, cv.last_message_preview AS preview,
              count(*) OVER ()::int AS total
         FROM conversations cv
         LEFT JOIN clients c ON c.phone = cv.phone AND c.anonymized_at IS NULL
         JOIN LATERAL (SELECT direction, created_at FROM messages m WHERE m.conversation_id = cv.id ORDER BY m.created_at DESC LIMIT 1) last ON true
        WHERE cv.status = 'aberta' AND last.direction = 'in' AND last.created_at < $1
        ORDER BY last.created_at ASC LIMIT 6`,
      [new Date(now.getTime() - 30 * 60_000).toISOString()],
    );
    data.leads = {
      total: waiting.rows[0]?.total ?? 0,
      items: waiting.rows.map((r) => ({ conversationId: r.id, name: r.name, waitingSince: iso(r.since), preview: r.preview })),
    };
  }

  // ---------- Galeria: fotos do studio (todas veem) + antes e depois (quem tem a ficha clínica) ----------
  const studio = await db.query<{ id: string; album: string; caption: string; created_at: Date }>(
    'SELECT id, album, caption, created_at FROM studio_photos ORDER BY created_at DESC LIMIT 30',
  );
  data.photos = studio.rows.map((r) => ({
    id: r.id,
    url: `/api/gallery/${r.id}/file`,
    clientId: null,
    clientName: r.caption || r.album,
    kind: 'studio' as const,
    createdAt: iso(r.created_at),
    consent: true,
  }));
  if (has(screens, 'ficha_clinica')) {
    const photos = await db.query<{ id: string; client_id: string; name: string; kind: 'antes' | 'depois'; created_at: Date; consent: boolean }>(
      `SELECT p.id, p.client_id, c.name, p.kind, p.created_at, c.image_consent AS consent FROM client_photos p JOIN clients c ON c.id = p.client_id
        WHERE c.anonymized_at IS NULL ORDER BY p.created_at DESC LIMIT 30`,
    );
    const clinical = photos.rows.map((r) => ({ id: r.id, url: `/api/photos/${r.id}`, clientId: r.client_id, clientName: r.name, kind: r.kind, createdAt: iso(r.created_at), consent: r.consent }));
    data.photos = [...data.photos, ...clinical].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 30);
  }

  // ---------- Funil ----------
  if (has(screens, 'funil')) {
    const f = await db.query<{ funnel: string; name: string; color: string; count: number }>(
      `SELECT f.name AS funnel, s.name, s.color, count(d.id)::int AS count
         FROM funnels f JOIN funnel_stages s ON s.funnel_id = f.id LEFT JOIN deals d ON d.stage_id = s.id
        WHERE f.is_default AND s.kind <> 'perdida' GROUP BY f.name, s.id, s.name, s.color, s.position ORDER BY s.position`,
    );
    if (f.rows.length) data.funnel = { name: f.rows[0]!.funnel, stages: f.rows.map((r) => ({ name: r.name, color: r.color, count: r.count })) };
  }

  // ---------- Aniversários (próximos 7 dias) ----------
  if (has(screens, 'clientes')) {
    const next7 = datesBetween(today, addDays(today, 6));
    const md = next7.map((d) => d.slice(5));
    const b = await db.query<{ id: string; name: string; birth: string }>(
      `SELECT id, name, to_char(birth_date, 'YYYY-MM-DD') AS birth FROM clients
        WHERE anonymized_at IS NULL AND birth_date IS NOT NULL AND to_char(birth_date, 'MM-DD') = ANY($1::text[])`,
      [md],
    );
    data.birthdays = b.rows
      .map((r) => {
        const inDays = md.indexOf(r.birth.slice(5));
        const date = next7[inDays]!;
        return { id: r.id, name: r.name, date, age: Number(date.slice(0, 4)) - Number(r.birth.slice(0, 4)), inDays };
      })
      .sort((x, y) => x.inDays - y.inDays);
  }

  // ---------- Estoque baixo ----------
  if (has(screens, 'estoque')) {
    const s = await db.query<{ id: string; name: string; stock: number; min_stock: number }>(
      `SELECT p.id, p.name, COALESCE(sum(m.quantity), 0)::int AS stock, p.min_stock FROM products p
         LEFT JOIN stock_movements m ON m.product_id = p.id WHERE p.active AND p.track_stock
        GROUP BY p.id HAVING COALESCE(sum(m.quantity), 0) <= p.min_stock ORDER BY stock, p.name LIMIT 8`,
    );
    data.lowStock = s.rows.map((r) => ({ id: r.id, name: r.name, stock: r.stock, minStock: r.min_stock }));
  }

  return data;
}

// ---------- Layout por pessoa ----------

export async function getLayout(db: Db, userId: string): Promise<Widget[]> {
  const { rows } = await db.query<{ layout: unknown }>('SELECT layout FROM user_dashboards WHERE user_id = $1', [userId]);
  const parsed = rows[0] ? layoutSchema.safeParse(rows[0].layout) : null;
  return parsed?.success ? parsed.data : DEFAULT_LAYOUT;
}

export async function saveLayout(db: Db, userId: string, layout: Widget[]): Promise<Widget[]> {
  await db.query(
    `INSERT INTO user_dashboards (user_id, layout, updated_at) VALUES ($1, $2::jsonb, now())
     ON CONFLICT (user_id) DO UPDATE SET layout = EXCLUDED.layout, updated_at = now()`,
    [userId, JSON.stringify(layout)],
  );
  return layout;
}

