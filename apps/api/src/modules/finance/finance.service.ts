import {
  PAYMENT_METHODS,
  type CashSummary,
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
import { deleteRow, insertExpense, insertPayment, listExpenses, listPayments } from './finance.repo';

export const MAX_SUMMARY_DAYS = 92;

export async function recordPayment(db: Db, actorId: string, input: PaymentInput): Promise<Payment> {
  let clientId: string | null = null;
  let description = input.description ?? '';
  if (input.appointmentId) {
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

export async function cashSummary(db: Db, from: string, to: string): Promise<CashSummary> {
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
  if (days < 0) throw new AppError(400, 'validation', 'A data final é antes da inicial.');
  if (days >= MAX_SUMMARY_DAYS) {
    throw new AppError(400, 'validation', `Período máximo de ${MAX_SUMMARY_DAYS} dias.`);
  }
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
