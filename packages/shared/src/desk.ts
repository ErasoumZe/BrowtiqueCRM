import { z } from 'zod';

/** Multiatendimento (Fase 3 · etapa 6): assinatura, encerramento, transferência e painel da gestora. */
export const deskSettingsSchema = z.object({
  /** Põe o nome de quem respondeu em cima da mensagem ("*Julya:*"). */
  signature: z.boolean().default(false),
  closing: z
    .object({
      enabled: z.boolean().default(false),
      text: z
        .string()
        .trim()
        .min(2)
        .max(500)
        .default('Foi um prazer te atender, #primeiroNome! 💖 Qualquer coisa é só chamar por aqui. Browtique | Sobrancelhas & Estética'),
    })
    .prefault({}),
  /** Encerra sozinho conversas sem mensagem há X horas (0 = nunca). Não manda mensagem. */
  autoCloseHours: z.number().int().min(0).max(24 * 30).default(0),
});
export type DeskSettings = z.infer<typeof deskSettingsSchema>;
export const DEFAULT_DESK_SETTINGS: DeskSettings = deskSettingsSchema.parse({});

export const transferSchema = z.object({
  userId: z.uuid('Escolha a atendente.'),
  note: z.string().trim().max(300).default(''),
  urgent: z.boolean().default(false),
});
export type TransferInput = z.infer<typeof transferSchema>;

/** "*Julya:*\nmensagem" (o WhatsApp mostra o nome em negrito). */
export function withSignature(name: string, text: string): string {
  const first = name.trim().split(/\s+/)[0];
  return first ? `*${first}:*\n${text}` : text;
}

export interface TeamStats {
  days: number;
  /** Conversas abertas em que a cliente mandou a última mensagem. */
  waitingNow: number;
  /** Conversas abertas sem ninguém responsável. */
  unassignedNow: number;
  people: {
    id: string;
    name: string;
    /** Conversas abertas com ela agora. */
    openNow: number;
    /** Conversas em que respondeu no período. */
    conversations: number;
    messages: number;
    /** Tempo médio entre a cliente escrever e ela responder (minutos), no período. */
    avgFirstResponseMin: number | null;
  }[];
}
