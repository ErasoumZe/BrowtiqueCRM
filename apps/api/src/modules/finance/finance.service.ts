import { onPaymentRecorded } from '../funnel/funnel.service';
import {
  commissionOf,
  PAYMENT_METHODS,
  type CashSummary,
  type CommissionReport,
  type CommissionRow,
  type Expense,
  type ExpenseInput,
  type Payment,
  type PaymentInput,
  type PaymentMethod,
  type PayoutInput,
} from '@browtique/shared';
import type { Db } from '../../db/db';
import { emitEvent } from '../integrations/integrations.service';
import { AppError, notFound } from '../../http/errors';
import { writeAudit } from '../audit/audit.repo';
import { findProfessional } from '../catalog/catalog.repo';
import { findAppointment } from '../schedule/schedule.repo';
import { machineFee } from '../payments/card-machines';
import {
  commissionContext,
  deleteRow,
  insertExpense,
  insertPayment,
  insertPayout,
  listCommissionPayments,
  listExpenses,
  listPayments,
  settledByProfessional,
} from './finance.repo';

export const MAX_SUMMARY_DAYS = 92;

export async function recordPayment(db: Db, actorId: string, input: PaymentInput): Promise<Payment> {
  let clientId: string | null = null;
  let professionalId: string | null = null;
  let commissionPct: number | null = null;
  let description = input.description ?? '';
  if (input.appointmentId) {
    const ctx = await commissionContext(db, input.appointmentId);
    professionalId = ctx?.professional_id ?? null;
    commissionPct = ctx?.pct ?? null;
    const appointment = await findAppointment(db, input.appointmentId);
    if (!appointment) throw notFound('Agendamento');
    if (appointment.status === 'cancelado') {
      throw new AppError(400, 'validation', 'Não dá para receber por um atendimento cancelado.');
    }
    clientId = appointment.client.id;
    description ||= appointment.service.name;
  }
  const card = await machineFee(db, input);
  const payment = await insertPayment(db, {
    ...card,
    date: input.date,
    amountCents: input.amountCents,
    method: input.method,
    description,
    clientId,
    appointmentId: input.appointmentId ?? null,
    professionalId,
    commissionPct,
    createdBy: actorId,
  });
  await writeAudit(db, {
    actorUserId: actorId,
    action: 'finance.payment_created',
    target: payment.id,
    details: { amountCents: payment.amountCents, method: payment.method },
  });
  // Funil: pagamento de cliente leva o cartão para "Atendida".
  if (clientId) {
    const { rows } = await db.query<{ phone: string; name: string }>('SELECT phone, name FROM clients WHERE id = $1', [clientId]);
    if (rows[0]) await onPaymentRecorded(db, actorId, rows[0].phone, rows[0].name);
    if (rows[0]) emitEvent(db, 'pagamento_recebido', { id: payment.id, phone: rows[0].phone, name: rows[0].name, valueCents: payment.amountCents, method: payment.method });
  }
  return payment;
}

export async function recordExpense(db: Db, actorId: string, input: ExpenseInput): Promise<Expense> {
  const expense = await insertExpense(db, { ...input, createdBy: actorId });
  await writeAudit(db, {
    actorUserId: actorId,
    action: 'finance.expense_created',
    target: expense.id,
    details: { amountCents: expense.amountCents, category: expense.category },
  });
  return expense;
}

export async function removeEntry(db: Db, actorId: string, kind: 'payment' | 'expense', id: string) {
  const removed = await deleteRow(db, kind === 'payment' ? 'payments' : 'expenses', id);
  if (!removed) throw notFound(kind === 'payment' ? 'Entrada' : 'Despesa');
  await writeAudit(db, {
    actorUserId: actorId,
    action: `finance.${kind}_deleted`,
    target: id,
    details: { amountCents: removed.amount_cents, description: removed.description },
  });
}

function assertPeriod(from: string, to: string) {
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
  if (days < 0) throw new AppError(400, 'validation', 'A data final é antes da inicial.');
  if (days >= MAX_SUMMARY_DAYS) {
    throw new AppError(400, 'validation', `Período máximo de ${MAX_SUMMARY_DAYS} dias.`);
  }
}

export async function commissionReport(db: Db, from: string, to: string): Promise<CommissionReport> {
  assertPeriod(from, to);
  const settled = await settledByProfessional(db, from, to);
  const rows = new Map<string, CommissionRow>();
  for (const p of await listCommissionPayments(db, from, to)) {
    let row = rows.get(p.professional_id);
    if (!row) {
      row = {
        professional: { id: p.professional_id, name: p.professional_name },
        receivedCents: 0,
        commissionCents: 0,
        settledCents: settled.get(p.professional_id) ?? 0,
        items: [],
      };
      rows.set(p.professional_id, row);
    }
    const commissionCents = commissionOf(p.amount_cents, p.commission_pct);
    row.items.push({
      paymentId: p.id,
      date: p.paid_on,
      client: p.client_name ?? '',
      service: p.service_name ?? '',
      receivedCents: p.amount_cents,
      pct: p.commission_pct,
      commissionCents,
    });
    row.receivedCents += p.amount_cents;
    row.commissionCents += commissionCents;
  }
  const list = [...rows.values()];
  return { from, to, totalCommissionCents: list.reduce((s, r) => s + r.commissionCents, 0), rows: list };
}

const ddmm = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;

/** Lança como despesa (pessoal) o que falta repassar à profissional no período. */
export async function payOut(db: Db, actorId: string, input: PayoutInput): Promise<Expense> {
  return db.transaction(async (tx) => {
    const report = await commissionReport(tx, input.from, input.to);
    const row = report.rows.find((r) => r.professional.id === input.professionalId);
    const due = row ? row.commissionCents - row.settledCents : 0;
    if (!row || due <= 0) {
      const name = row?.professional.name ?? (await findProfessional(tx, input.professionalId))?.name ?? 'a profissional';
      throw new AppError(400, 'nothing_due', `Nada a repassar para ${name} neste período.`);
    }
    const expense = await insertExpense(tx, {
      date: input.date,
      amountCents: due,
      method: input.method,
      category: 'pessoal',
      description: `Repasse ${row.professional.name} · ${ddmm(input.from)} a ${ddmm(input.to)}`,
      createdBy: actorId,
    });
    await insertPayout(tx, {
      professionalId: input.professionalId,
      from: input.from,
      to: input.to,
      amountCents: due,
      expenseId: expense.id,
      createdBy: actorId,
    });
    await writeAudit(tx, {
      actorUserId: actorId,
      action: 'finance.payout_created',
      target: input.professionalId,
      details: { amountCents: due, from: input.from, to: input.to },
    });
    return expense;
  });
}

export async function cashSummary(db: Db, from: string, to: string): Promise<CashSummary> {
  assertPeriod(from, to);
  const [payments, expenses] = await Promise.all([listPayments(db, from, to), listExpenses(db, from, to)]);
  const incomeByMethod = Object.fromEntries(PAYMENT_METHODS.map((m) => [m, 0])) as Record<PaymentMethod, number>;
  for (const p of payments) incomeByMethod[p.method] += p.amountCents;
  const incomeCents = payments.reduce((sum, p) => sum + p.amountCents, 0);
  const expenseCents = expenses.reduce((sum, e) => sum + e.amountCents, 0);
  const feeCents = payments.reduce((sum, p) => sum + p.feeCents, 0);
  return {
    from,
    to,
    incomeCents,
    feeCents,
    expenseCents,
    // O saldo é o que fica de verdade: entradas menos taxas das maquininhas menos despesas.
    balanceCents: incomeCents - feeCents - expenseCents,
    incomeByMethod,
    payments,
    expenses,
  };
}
