import { z } from 'zod';

/**
 * Automações (Fase 3 · etapa 3): confirmação de horário, aniversário, pós-atendimento,
 * follow-up do funil e mensagens agendadas. Tudo passa por uma fila com limites
 * (horário de envio, intervalo entre mensagens e teto por dia) para não parecer robô.
 */

export const AUTOMATION_KINDS = ['confirmacao', 'aniversario', 'pos_atendimento', 'follow_up', 'agendada'] as const;
export type AutomationKind = (typeof AUTOMATION_KINDS)[number];

export const AUTOMATION_KIND_LABELS: Record<AutomationKind, string> = {
  confirmacao: 'Confirmação de horário',
  aniversario: 'Aniversário',
  pos_atendimento: 'Pós-atendimento',
  follow_up: 'Follow-up do funil',
  agendada: 'Mensagem agendada',
};

/** Variáveis aceitas nos textos (além das das respostas rápidas). */
export const AUTOMATION_VARIABLES = [
  { token: '#primeiroNome', label: 'Primeiro nome' },
  { token: '#nome', label: 'Nome completo' },
  { token: '#servico', label: 'Serviço' },
  { token: '#data', label: 'Data (12/12)' },
  { token: '#diaSemana', label: 'Dia da semana' },
  { token: '#hora', label: 'Hora (15:00)' },
  { token: '#profissional', label: 'Profissional' },
] as const;

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use o formato 00:00.');

export const automationSettingsSchema = z
  .object({
    /** Pausa tudo na hora (emergência). */
    paused: z.boolean().default(false),
    windowStart: hhmm.default('08:00'),
    windowEnd: hhmm.default('20:00'),
    dailyLimit: z.number().int().min(1).max(1000).default(150),
    /** Intervalo entre duas mensagens automáticas (sorteado entre o mínimo e o máximo). */
    minGapSeconds: z.number().int().min(0).max(3600).default(25),
    maxGapSeconds: z.number().int().min(0).max(3600).default(75),

    confirmation: z
      .object({
        enabled: z.boolean().default(false),
        /** Horário de envio no dia anterior ao atendimento. */
        sendAt: hhmm.default('10:00'),
        text: z
          .string()
          .trim()
          .min(5)
          .max(1000)
          .default(
            'Oi, #primeiroNome! 💕 Passando para confirmar seu *#servico* #diaSemana (#data) às *#hora* com a #profissional.\n\nResponda *1* para confirmar ou *2* se precisar remarcar.',
          ),
        thanksText: z.string().trim().max(500).default('Perfeito, #primeiroNome! Horário confirmado ✅ Até lá!'),
        rescheduleText: z
          .string()
          .trim()
          .max(500)
          .default('Sem problemas, #primeiroNome! Já já uma das meninas te chama para remarcar 💕'),
      })
      .prefault({}),

    birthday: z
      .object({
        enabled: z.boolean().default(false),
        sendAt: hhmm.default('09:00'),
        text: z
          .string()
          .trim()
          .min(5)
          .max(1000)
          .default('Feliz aniversário, #primeiroNome! 🎂✨ Que seu dia seja lindo. Com carinho, equipe Browtique 💕'),
      })
      .prefault({}),
  })
  .refine((v) => v.windowStart < v.windowEnd, { message: 'O início do horário de envio precisa ser antes do fim.', path: ['windowEnd'] })
  .refine((v) => v.minGapSeconds <= v.maxGapSeconds, { message: 'O intervalo mínimo não pode passar do máximo.', path: ['maxGapSeconds'] });
export type AutomationSettings = z.infer<typeof automationSettingsSchema>;

export const DEFAULT_AUTOMATION_SETTINGS: AutomationSettings = automationSettingsSchema.parse({});

/** Mensagem da regra: texto próprio ou uma resposta rápida (com várias partes, fotos…). */
const ruleMessage = {
  text: z.string().trim().max(1000).default(''),
  quickReplyId: z.uuid().nullable().default(null),
};
const needsMessage = (v: { text: string; quickReplyId: string | null }) => Boolean(v.text) || Boolean(v.quickReplyId);
const MESSAGE_REQUIRED = { message: 'Escreva o texto ou escolha uma resposta rápida.', path: ['text'] };

export const aftercareRuleSchema = z
  .object({
    name: z.string().trim().min(2, 'Dê um nome à regra.').max(60),
    daysAfter: z.number().int().min(0, 'Use 0 ou mais dias.').max(365),
    /** Só para este serviço (null = todos). */
    serviceId: z.uuid().nullable().default(null),
    sendAt: hhmm.default('10:00'),
    enabled: z.boolean().default(true),
    ...ruleMessage,
  })
  .refine(needsMessage, MESSAGE_REQUIRED);
export type AftercareRuleInput = z.infer<typeof aftercareRuleSchema>;

export const followUpRuleSchema = z
  .object({
    stageId: z.uuid('Escolha a etapa.'),
    afterHours: z.number().int().min(1, 'Pelo menos 1 hora.').max(24 * 60),
    /** Para onde o cartão vai depois do envio (null = fica onde está). */
    moveToStageId: z.uuid().nullable().default(null),
    enabled: z.boolean().default(true),
    ...ruleMessage,
  })
  .refine(needsMessage, MESSAGE_REQUIRED);
export type FollowUpRuleInput = z.infer<typeof followUpRuleSchema>;

export const scheduleMessageSchema = z
  .object({
    dueAt: z.iso.datetime({ offset: true, message: 'Data e hora inválidas.' }),
    ...ruleMessage,
  })
  .refine(needsMessage, MESSAGE_REQUIRED);

export interface AftercareRule extends AftercareRuleInput {
  id: string;
  serviceName: string | null;
  quickReplyTitle: string | null;
}
export interface FollowUpRule extends FollowUpRuleInput {
  id: string;
  stageName: string;
  moveToStageName: string | null;
  funnelName: string;
  quickReplyTitle: string | null;
}

export const QUEUE_STATUSES = ['pendente', 'enviada', 'falhou', 'cancelada'] as const;
export type QueueStatus = (typeof QUEUE_STATUSES)[number];

export interface QueuedMessage {
  id: string;
  kind: AutomationKind;
  phone: string;
  name: string;
  conversationId: string | null;
  preview: string;
  dueAt: string;
  status: QueueStatus;
  /** Motivo do cancelamento/falha ("a cliente respondeu antes", "fora do limite do dia"...). */
  note: string | null;
  sentAt: string | null;
  createdBy: string | null;
}

/** Aviso na conversa para a equipe (ex.: "pediu para remarcar"). */
export interface ConversationAttention {
  text: string;
  at: string;
}

/** Troca as variáveis do texto; a que não tiver valor some junto com o espaço antes. */
export function fillTemplate(text: string, vars: Record<string, string | null | undefined>): string {
  return text.replace(/(\s?)#([a-zA-Z]+)\b/g, (whole, space: string, key: string) => {
    if (!(key in vars)) return whole;
    const value = vars[key]?.trim();
    return value ? `${space}${value}` : '';
  });
}

const plain = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();

/** Resposta à confirmação: "1", "sim", "confirmo"… → confirmar; "2", "remarcar", "não posso"… → remarcar. */
export function confirmationAnswer(text: string): 'confirmar' | 'remarcar' | null {
  const t = plain(text).replace(/[!.\s👍✅]+$/u, '');
  if (!t) return null;
  if (/^(1|1️⃣|sim|s|confirmo|confirmado|confirmada|ok|pode ser|confirmar|confirma|beleza|certo)\b/.test(t)) return 'confirmar';
  if (/^(2|2️⃣|nao|n|remarcar|remarca|desmarcar|cancelar|nao vou|nao posso|preciso remarcar)\b/.test(t)) return 'remarcar';
  return null;
}

const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
export const weekdayName = (weekday: number) => WEEKDAYS[weekday] ?? '';
