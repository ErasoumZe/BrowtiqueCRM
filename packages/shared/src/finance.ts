import { z } from 'zod';
import { CARD_BRANDS, MAX_INSTALLMENTS, type CardBrand } from './card-machines';

export const PAYMENT_METHODS = ['pix', 'dinheiro', 'debito', 'credito'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  pix: 'Pix',
  dinheiro: 'Dinheiro',
  debito: 'Débito',
  credito: 'Crédito',
};

export const EXPENSE_CATEGORIES = [
  'produtos',
  'aluguel',
  'contas',
  'marketing',
  'pessoal',
  'manutencao',
  'outros',
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  produtos: 'Produtos',
  aluguel: 'Aluguel',
  contas: 'Contas',
  marketing: 'Marketing',
  pessoal: 'Pessoal',
  manutencao: 'Manutenção',
  outros: 'Outros',
};

const dateField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida.');
const amountField = z
  .number()
  .int()
  .min(1, 'Informe um valor maior que zero.')
  .max(100_000_000, 'Valor alto demais.');
const methodField = z.enum(PAYMENT_METHODS, 'Escolha a forma de pagamento.');

export const paymentInputSchema = z
  .object({
    appointmentId: z.uuid('Atendimento inválido.').optional(),
    amountCents: amountField,
    method: methodField,
    date: dateField,
    description: z.string().trim().max(120, 'Descrição muito longa.').optional(),
    /** Maquininha usada (cartão ou Pix na maquininha): a taxa é calculada e guardada. */
    machineId: z.uuid('Maquininha inválida.').nullable().optional(),
    cardBrand: z.enum(CARD_BRANDS, 'Bandeira inválida.').nullable().optional(),
    installments: z.number().int().min(1).max(MAX_INSTALLMENTS).nullable().optional(),
  })
  .refine((v) => Boolean(v.appointmentId) || (v.description?.length ?? 0) >= 2, 'Descreva o recebimento.');
export type PaymentInput = z.infer<typeof paymentInputSchema>;

export const expenseInputSchema = z.object({
  description: z.string().trim().min(2, 'Descreva a despesa.').max(120, 'Descrição muito longa.'),
  category: z.enum(EXPENSE_CATEGORIES, 'Escolha a categoria.'),
  amountCents: amountField,
  method: methodField,
  date: dateField,
});
export type ExpenseInput = z.infer<typeof expenseInputSchema>;

export interface Payment {
  id: string;
  date: string;
  amountCents: number;
  method: PaymentMethod;
  description: string;
  /** Maquininha, bandeira e parcelas (quando passou na maquininha). */
  machine: { id: string; name: string } | null;
  cardBrand: CardBrand | null;
  installments: number | null;
  /** Taxa da maquininha em centavos e o que cai na conta. */
  feeCents: number;
  netCents: number;
  client: { id: string; name: string } | null;
  appointment: { id: string; start: string; service: string; professional: string } | null;
  createdAt: string;
}

export interface Expense {
  id: string;
  date: string;
  amountCents: number;
  method: PaymentMethod;
  category: ExpenseCategory;
  description: string;
  createdAt: string;
}

export interface CashSummary {
  from: string;
  to: string;
  incomeCents: number;
  /** Taxas das maquininhas no período. */
  feeCents: number;
  expenseCents: number;
  balanceCents: number;
  incomeByMethod: Record<PaymentMethod, number>;
  payments: Payment[];
  expenses: Expense[];
}

/** Comissão de um recebimento: valor × % gravada na hora do pagamento, arredondada ao centavo. */
export const commissionOf = (amountCents: number, pct: number): number => Math.round((amountCents * pct) / 100);

export interface CommissionItem {
  paymentId: string;
  date: string;
  client: string;
  service: string;
  receivedCents: number;
  pct: number;
  commissionCents: number;
}

export interface CommissionRow {
  professional: { id: string; name: string };
  receivedCents: number;
  commissionCents: number;
  /** Quanto já foi lançado como repasse (despesa) para este período. */
  settledCents: number;
  items: CommissionItem[];
}

/** Acerto: lança como despesa o que falta repassar à profissional no período. */
export const payoutInputSchema = z.object({
  professionalId: z.uuid('Profissional inválida.'),
  from: dateField,
  to: dateField,
  method: methodField,
  date: dateField,
});
export type PayoutInput = z.infer<typeof payoutInputSchema>;

export interface CommissionReport {
  from: string;
  to: string;
  totalCommissionCents: number;
  rows: CommissionRow[];
}

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
/** "R$ 1.250,50" (com espaço comum, não o espaço rígido do Intl). */
export const formatCents = (cents: number): string => brl.format(cents / 100).replace(/ /g, ' ');
