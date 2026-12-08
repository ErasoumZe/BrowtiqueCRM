import type { CardBrand, Expense, ExpenseCategory, Payment, PaymentMethod } from '@browtique/shared';
import { utcToSp } from '@browtique/shared';
import type { Db } from '../../db/db';

interface PaymentRow {
  id: string;
  paid_on: string;
  amount_cents: number;
  method: PaymentMethod;
  description: string;
  client_id: string | null;
  client_name: string | null;
  appointment_id: string | null;
  appointment_starts_at: Date | null;
  service_name: string | null;
  professional_name: string | null;
  machine_id: string | null;
  machine_name: string | null;
  card_brand: CardBrand | null;
  installments: number | null;
  fee_cents: number;
  created_at: Date;
}

const PAYMENT_SELECT = `
  SELECT p.id, to_char(p.paid_on, 'YYYY-MM-DD') AS paid_on, p.amount_cents, p.method, p.description,
         c.id AS client_id, c.name AS client_name,
         a.id AS appointment_id, a.starts_at AS appointment_starts_at,
         s.name AS service_name, pr.name AS professional_name, p.created_at,
         p.machine_id, p.machine_name, p.card_brand, p.installments, p.fee_cents
    FROM payments p
    LEFT JOIN clients c ON c.id = p.client_id
    LEFT JOIN appointments a ON a.id = p.appointment_id
    LEFT JOIN services s ON s.id = a.service_id
    LEFT JOIN professionals pr ON pr.id = a.professional_id`;

const toPayment = (r: PaymentRow): Payment => ({
  id: r.id,
  date: r.paid_on,
  amountCents: r.amount_cents,
  method: r.method,
  description: r.description,
  machine: r.machine_name ? { id: r.machine_id ?? '', name: r.machine_name } : null,
  cardBrand: r.card_brand,
  installments: r.installments,
  feeCents: r.fee_cents,
  netCents: r.amount_cents - r.fee_cents,
  client: r.client_id ? { id: r.client_id, name: r.client_name ?? '' } : null,
  appointment:
    r.appointment_id && r.appointment_starts_at
      ? {
          id: r.appointment_id,
          start: utcToSp(r.appointment_starts_at).time,
          service: r.service_name ?? '',
          professional: r.professional_name ?? '',
        }
      : null,
  createdAt: new Date(r.created_at).toISOString(),
});

export async function insertPayment(
  db: Db,
  data: {
    date: string;
    amountCents: number;
    method: PaymentMethod;
    description: string;
    clientId: string | null;
    appointmentId: string | null;
    professionalId: string | null;
    commissionPct: number | null;
    machineId?: string | null;
    machineName?: string | null;
    cardBrand?: CardBrand | null;
    installments?: number | null;
    feeCents?: number;
    createdBy: string;
  },
): Promise<Payment> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO payments
       (paid_on, amount_cents, method, description, client_id, appointment_id, professional_id, commission_pct, created_by,
        machine_id, machine_name, card_brand, installments, fee_cents)
     VALUES ($1::date, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING id`,
    [
      data.date,
      data.amountCents,
      data.method,
      data.description,
      data.clientId,
      data.appointmentId,
      data.professionalId,
      data.commissionPct,
      data.createdBy,
      data.machineId ?? null,
      data.machineName ?? null,
      data.cardBrand ?? null,
      data.installments ?? null,
      data.feeCents ?? 0,
    ],
  );
  const { rows: full } = await db.query<PaymentRow>(`${PAYMENT_SELECT} WHERE p.id = $1`, [rows[0]!.id]);
  return toPayment(full[0]!);
}

export async function listPayments(db: Db, from: string, to: string): Promise<Payment[]> {
  const { rows } = await db.query<PaymentRow>(
    `${PAYMENT_SELECT} WHERE p.paid_on BETWEEN $1::date AND $2::date ORDER BY p.paid_on, p.created_at`,
    [from, to],
  );
  return rows.map(toPayment);
}

interface ExpenseRow {
  id: string;
  paid_on: string;
  amount_cents: number;
  method: PaymentMethod;
  category: ExpenseCategory;
  description: string;
  created_at: Date;
}

const EXPENSE_COLUMNS = `id, to_char(paid_on, 'YYYY-MM-DD') AS paid_on, amount_cents, method, category, description, created_at`;

const toExpense = (r: ExpenseRow): Expense => ({
  id: r.id,
  date: r.paid_on,
  amountCents: r.amount_cents,
  method: r.method,
  category: r.category,
  description: r.description,
  createdAt: new Date(r.created_at).toISOString(),
});

export async function insertExpense(
  db: Db,
  data: { date: string; amountCents: number; method: PaymentMethod; category: ExpenseCategory; description: string; createdBy: string },
): Promise<Expense> {
  const { rows } = await db.query<ExpenseRow>(
    `INSERT INTO expenses (paid_on, amount_cents, method, category, description, created_by)
     VALUES ($1::date, $2, $3, $4, $5, $6) RETURNING ${EXPENSE_COLUMNS}`,
    [data.date, data.amountCents, data.method, data.category, data.description, data.createdBy],
  );
  return toExpense(rows[0]!);
}

export async function listExpenses(db: Db, from: string, to: string): Promise<Expense[]> {
  const { rows } = await db.query<ExpenseRow>(
    `SELECT ${EXPENSE_COLUMNS} FROM expenses
      WHERE paid_on BETWEEN $1::date AND $2::date ORDER BY paid_on, created_at`,
    [from, to],
  );
  return rows.map(toExpense);
}

/** Profissional do atendimento e a % que vale agora (0 se ela não recebe comissão). */
export async function commissionContext(db: Db, appointmentId: string) {
  const { rows } = await db.query<{ professional_id: string; pct: number }>(
    `SELECT a.professional_id, CASE WHEN p.earns_commission THEN s.commission_pct ELSE 0 END AS pct
       FROM appointments a
       JOIN professionals p ON p.id = a.professional_id
       JOIN services s ON s.id = a.service_id
      WHERE a.id = $1`,
    [appointmentId],
  );
  return rows[0];
}

export async function listCommissionPayments(db: Db, from: string, to: string) {
  const { rows } = await db.query<{
    id: string;
    paid_on: string;
    amount_cents: number;
    commission_pct: number;
    professional_id: string;
    professional_name: string;
    client_name: string | null;
    service_name: string | null;
  }>(
    `SELECT pay.id, to_char(pay.paid_on, 'YYYY-MM-DD') AS paid_on, pay.amount_cents, pay.commission_pct,
            pr.id AS professional_id, pr.name AS professional_name,
            c.name AS client_name, s.name AS service_name
       FROM payments pay
       JOIN professionals pr ON pr.id = pay.professional_id
       LEFT JOIN clients c ON c.id = pay.client_id
       LEFT JOIN appointments a ON a.id = pay.appointment_id
       LEFT JOIN services s ON s.id = a.service_id
      WHERE pay.paid_on BETWEEN $1::date AND $2::date AND pay.commission_pct > 0
      ORDER BY lower(pr.name), pay.paid_on, pay.created_at`,
    [from, to],
  );
  return rows;
}

/** Quanto já foi lançado como repasse, por profissional, para exatamente este período. */
export async function settledByProfessional(db: Db, from: string, to: string): Promise<Map<string, number>> {
  const { rows } = await db.query<{ professional_id: string; total: number }>(
    `SELECT professional_id, sum(amount_cents)::int AS total FROM payouts
      WHERE period_from = $1::date AND period_to = $2::date GROUP BY professional_id`,
    [from, to],
  );
  return new Map(rows.map((r) => [r.professional_id, r.total]));
}

export async function insertPayout(
  db: Db,
  data: { professionalId: string; from: string; to: string; amountCents: number; expenseId: string; createdBy: string },
): Promise<void> {
  await db.query(
    `INSERT INTO payouts (professional_id, period_from, period_to, amount_cents, expense_id, created_by)
     VALUES ($1, $2::date, $3::date, $4, $5, $6)`,
    [data.professionalId, data.from, data.to, data.amountCents, data.expenseId, data.createdBy],
  );
}

export async function deleteRow(db: Db, table: 'payments' | 'expenses', id: string) {
  const { rows } = await db.query<{ amount_cents: number; description: string }>(
    `DELETE FROM ${table} WHERE id = $1 RETURNING amount_cents, description`,
    [id],
  );
  return rows[0];
}
