import { z } from 'zod';

/**
 * Campanhas (Fase 3 · etapa 5): envio em massa com público filtrado, intervalo entre mensagens,
 * pausas, horário permitido e relatório. Quem pediu "SAIR" nunca recebe.
 */

export const AUDIENCE_KINDS = ['todas', 'aniversariantes', 'sem_visita', 'servico', 'etapa', 'lista'] as const;
export type AudienceKind = (typeof AUDIENCE_KINDS)[number];
export const AUDIENCE_LABELS: Record<AudienceKind, string> = {
  todas: 'Todas as clientes',
  aniversariantes: 'Aniversariantes do mês',
  sem_visita: 'Sem vir ao studio há um tempo',
  servico: 'Quem já fez um serviço',
  etapa: 'Contatos numa etapa do funil',
  lista: 'Lista de números (colar)',
};

export const audienceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('todas') }),
  z.object({ kind: z.literal('aniversariantes'), month: z.number().int().min(1).max(12) }),
  z.object({ kind: z.literal('sem_visita'), days: z.number().int().min(7, 'Use pelo menos 7 dias.').max(3650) }),
  z.object({ kind: z.literal('servico'), serviceId: z.uuid('Escolha o serviço.') }),
  z.object({ kind: z.literal('etapa'), stageId: z.uuid('Escolha a etapa.') }),
  z.object({ kind: z.literal('lista'), phones: z.string().trim().min(8, 'Cole pelo menos um número.').max(50000) }),
]);
export type Audience = z.infer<typeof audienceSchema>;

export const campaignSchema = z
  .object({
    name: z.string().trim().min(2, 'Dê um nome à campanha.').max(80),
    audience: audienceSchema,
    text: z.string().trim().max(2000).default(''),
    quickReplyId: z.uuid().nullable().default(null),
    /** Intervalo sorteado entre uma mensagem e outra (segundos). */
    minGapSeconds: z.number().int().min(10, 'Pelo menos 10 segundos entre mensagens.').max(3600).default(40),
    maxGapSeconds: z.number().int().min(10).max(3600).default(90),
    /** Pausa de `pauseMinutes` a cada `pauseEvery` mensagens (0 = sem pausa). */
    pauseEvery: z.number().int().min(0).max(1000).default(20),
    pauseMinutes: z.number().int().min(1).max(240).default(10),
  })
  .refine((c) => Boolean(c.text) || Boolean(c.quickReplyId), { message: 'Escreva a mensagem ou escolha uma resposta rápida.', path: ['text'] })
  .refine((c) => c.minGapSeconds <= c.maxGapSeconds, { message: 'O intervalo mínimo não pode passar do máximo.', path: ['maxGapSeconds'] });
export type CampaignInput = z.infer<typeof campaignSchema>;

export const CAMPAIGN_STATUSES = ['rascunho', 'enviando', 'pausada', 'concluida', 'cancelada'] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];
export const CAMPAIGN_STATUS_LABELS: Record<CampaignStatus, string> = {
  rascunho: 'Rascunho',
  enviando: 'Enviando',
  pausada: 'Pausada',
  concluida: 'Concluída',
  cancelada: 'Cancelada',
};

export const RECIPIENT_STATUSES = ['pendente', 'enviada', 'falhou', 'pulada'] as const;
export type RecipientStatus = (typeof RECIPIENT_STATUSES)[number];

export interface Campaign extends CampaignInput {
  id: string;
  status: CampaignStatus;
  createdBy: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  quickReplyTitle: string | null;
  counts: Record<RecipientStatus, number>;
}

export interface CampaignRecipient {
  id: string;
  phone: string;
  name: string;
  status: RecipientStatus;
  note: string | null;
  sentAt: string | null;
  conversationId: string | null;
}

export interface AudiencePreview {
  count: number;
  /** Quantas ficaram de fora por terem pedido para não receber (SAIR). */
  optedOut: number;
  sample: { name: string; phone: string }[];
}

const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\s]/gu, '')
    .trim();

/** A cliente pediu para não receber mais mensagens de divulgação ("SAIR", "parar", "não quero receber"…). */
export function isOptOut(text: string): boolean {
  return /^(sair|parar|pare|cancelar inscricao|descadastrar|nao quero (mais )?receber( mensagens)?|stop)$/.test(plain(text));
}

/** "VOLTAR A RECEBER" / "quero receber" desfaz o SAIR. */
export function isOptIn(text: string): boolean {
  return /^(voltar a receber|quero receber|receber de novo)$/.test(plain(text));
}
