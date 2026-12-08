import { z } from 'zod';
import { normalizePhone } from './clients';

/**
 * Papel da etapa no funil: é ele que permite mover os cartões sozinhos
 * (conversa nova → entrada; horário marcado → agendada; pagamento → ganha).
 */
export const STAGE_KINDS = ['entrada', 'normal', 'agendada', 'ganha', 'perdida'] as const;
export type StageKind = (typeof STAGE_KINDS)[number];

export const STAGE_KIND_LABELS: Record<StageKind, string> = {
  entrada: 'Entrada (contatos novos chegam aqui)',
  normal: 'Etapa comum',
  agendada: 'Agendada (horário marcado na agenda)',
  ganha: 'Atendida (pagamento lançado no caixa)',
  perdida: 'Perdida',
};

export const STAGE_COLORS = ['bordo', 'rosa', 'rosa-claro', 'dourado', 'verde', 'azul', 'cinza'] as const;
export type StageColor = (typeof STAGE_COLORS)[number];

/** Etapas criadas no funil padrão (inspiradas no que o studio usava no WaSeller). */
export const DEFAULT_STAGES: { name: string; color: StageColor; kind: StageKind }[] = [
  { name: 'Novo contato', color: 'azul', kind: 'entrada' },
  { name: 'Em conversa', color: 'rosa-claro', kind: 'normal' },
  { name: 'Orçamento enviado', color: 'dourado', kind: 'normal' },
  { name: '1º follow-up', color: 'rosa', kind: 'normal' },
  { name: '2º follow-up', color: 'rosa', kind: 'normal' },
  { name: 'Agendada', color: 'bordo', kind: 'agendada' },
  { name: 'Atendida', color: 'verde', kind: 'ganha' },
  { name: 'Perdida', color: 'cinza', kind: 'perdida' },
];

export const funnelSchema = z.object({
  name: z.string().trim().min(1, 'Dê um nome ao funil.').max(40),
});

export const stageSchema = z.object({
  name: z.string().trim().min(1, 'Dê um nome à etapa.').max(40),
  color: z.enum(STAGE_COLORS).default('rosa'),
  kind: z.enum(STAGE_KINDS).default('normal'),
  /** Some do quadro (fica uma faixa com o número de cartões). */
  hidden: z.boolean().default(false),
});
export type StageInput = z.infer<typeof stageSchema>;

export const reorderSchema = z.object({ ids: z.array(z.uuid()).min(1) });

const phoneField = z.string().transform((value, ctx) => {
  const phone = normalizePhone(value);
  if (!phone) {
    ctx.addIssue({ code: 'custom', message: 'Telefone inválido.' });
    return z.NEVER;
  }
  return phone;
});

export const dealCreateSchema = z.object({
  phone: phoneField,
  name: z.string().trim().max(80).optional(),
  stageId: z.uuid().optional(),
});

export const dealPatchSchema = z.object({
  valueCents: z.number().int().min(0).max(100_000_000).nullable().optional(),
  serviceId: z.uuid().nullable().optional(),
  assignedUserId: z.uuid().nullable().optional(),
  notes: z.string().max(2000).optional(),
});
export type DealPatch = z.infer<typeof dealPatchSchema>;

export const dealMoveSchema = z.object({ stageId: z.uuid('Etapa inválida.') });

export interface FunnelStage {
  id: string;
  name: string;
  color: StageColor;
  kind: StageKind;
  position: number;
  hidden: boolean;
}

export interface Funnel {
  id: string;
  name: string;
  isDefault: boolean;
  stages: FunnelStage[];
}

export interface Deal {
  id: string;
  funnelId: string;
  stageId: string;
  phone: string;
  /** Nome da ficha, ou do WhatsApp, ou o que foi digitado ao criar. */
  name: string;
  client: { id: string; name: string } | null;
  conversationId: string | null;
  lastMessagePreview: string | null;
  lastMessageAt: string | null;
  valueCents: number | null;
  service: { id: string; name: string } | null;
  assignedTo: { id: string; name: string } | null;
  notes: string;
  /** Quando entrou na etapa atual (base dos follow-ups automáticos). */
  stageEnteredAt: string;
  createdAt: string;
}

export interface DealHistoryItem {
  fromStage: string | null;
  toStage: string;
  at: string;
  by: string | null;
  /** manual, conversa nova, agenda, caixa. */
  reason: 'manual' | 'conversa' | 'agenda' | 'caixa' | 'criado' | 'automacao';
}

export interface FunnelBoard {
  funnel: Funnel;
  deals: Deal[];
}

export interface FunnelReportStage {
  stageId: string;
  name: string;
  kind: StageKind;
  /** Cartões nesta etapa agora. */
  current: number;
  valueCents: number;
  /** Quantos cartões passaram por esta etapa no período. */
  reached: number;
  /** % dos que chegaram na etapa anterior e chegaram nesta. */
  conversionPct: number | null;
  /** Tempo médio que os cartões ficam nesta etapa, em horas. */
  avgHours: number | null;
}

export interface FunnelReport {
  funnelId: string;
  from: string;
  to: string;
  stages: FunnelReportStage[];
  /** Entraram no período / chegaram em "Atendida". */
  entered: number;
  won: number;
  lost: number;
  wonValueCents: number;
}

/** "há 3 h", "há 2 d" — tempo na etapa, para o cartão. */
export function timeInStage(enteredAt: string, now = new Date()): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - new Date(enteredAt).getTime()) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h`;
  return `${Math.floor(hours / 24)} d`;
}

/** Ações em vários cartões de uma vez. "copiar" põe o contato num funil/etapa (inclusive de outro funil) sem tirar daqui. */
export const dealBatchSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('mover'), ids: z.array(z.uuid()).min(1).max(500), stageId: z.uuid('Escolha a etapa.') }),
  z.object({ action: z.literal('copiar'), ids: z.array(z.uuid()).min(1).max(500), stageId: z.uuid('Escolha a etapa.') }),
  z.object({ action: z.literal('excluir'), ids: z.array(z.uuid()).min(1).max(500) }),
]);
export type DealBatch = z.infer<typeof dealBatchSchema>;

export interface DealBatchResult {
  done: number;
  /** Já estava no funil de destino (na cópia). */
  skipped: number;
}
