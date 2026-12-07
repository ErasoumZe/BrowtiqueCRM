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
} from '@browtique/shared';
import type { Db } from '../../db/db';
import { AppError, notFound } from '../../http/errors';
import { writeAudit } from '../audit/audit.repo';
import { findAppointment } from '../schedule/schedule.repo';
import {
  commissionContext,
  deleteRow,
  insertExpense,
  insertPayment,
  listCommissionPayments,
  listExpenses,
  listPayments,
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
  const payment = await insertPayment(db, {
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
  const rows = new Map<string, CommissionRow>();
  for (const p of await listCommissionPayments(db, from, to)) {
    let row = rows.get(p.professional_id);
    if (!row) {
      row = { professional: { id: p.professional_id, name: p.professional_name }, receivedCents: 0, commissionCents: 0, items: [] };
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

export async function cashSummary(db: Db, from: string, to: string): Promise<CashSummary> {
  assertPeriod(from, to);
  const [payments, expenses] = await Promise.all([listPayments(db, from, to), listExpenses(db, from, to)]);
  const incomeByMethod = Object.fromEntries(PAYMENT_METHODS.map((m) => [m, 0])) as Record<PaymentMethod, number>;
  for (const p of payments) incomeByMethod[p.method] += p.amountCents;
  const incomeCents = payments.reduce((sum, p) => sum + p.amountCents, 0);
  const expenseCents = expenses.reduce((sum, e) => sum + e.amountCents, 0);
  return {
    from,
    to,
    incomeCents,
    expenseCents,
    balanceCents: incomeCents - expenseCents,
    incomeByMethod,
    payments,
    expenses,
  };
}
