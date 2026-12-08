import { z } from 'zod';

/** Integrações: webhooks, API própria e Meta Pixel (API de Conversões). */
export const INTEGRATION_EVENTS = ['mensagem_recebida', 'cliente_cadastrada', 'horario_marcado', 'pagamento_recebido', 'cartao_movido'] as const;
export type IntegrationEvent = (typeof INTEGRATION_EVENTS)[number];
export const INTEGRATION_EVENT_LABELS: Record<IntegrationEvent, string> = {
  mensagem_recebida: 'Mensagem recebida no WhatsApp',
  cliente_cadastrada: 'Cliente cadastrada',
  horario_marcado: 'Horário marcado',
  pagamento_recebido: 'Pagamento recebido',
  cartao_movido: 'Cartão mudou de etapa no funil',
};

export const webhookSchema = z.object({
  url: z
    .url('Endereço inválido.')
    .refine((u) => u.startsWith('https://'), 'Use um endereço https://'),
  events: z.array(z.enum(INTEGRATION_EVENTS)).min(1, 'Escolha pelo menos um evento.'),
  active: z.boolean().default(true),
});
export type WebhookInput = z.infer<typeof webhookSchema>;

export interface Webhook extends WebhookInput {
  id: string;
  /** Segredo para conferir a assinatura (cabeçalho X-Browtique-Signature). */
  secret: string;
  lastStatus: number | null;
  lastError: string | null;
  lastSentAt: string | null;
}

export const apiKeySchema = z.object({ name: z.string().trim().min(2, 'Dê um nome à chave.').max(60) });
export interface ApiKey {
  id: string;
  name: string;
  /** Começo da chave, para reconhecer ("btq_ab12…"). */
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revoked: boolean;
}

export const metaPixelSchema = z.object({
  enabled: z.boolean().default(false),
  pixelId: z.string().trim().max(40).default(''),
  accessToken: z.string().trim().max(400).default(''),
  /** Código de teste do Gerenciador de Eventos (opcional, para conferir sem contar de verdade). */
  testEventCode: z.string().trim().max(40).default(''),
});
export type MetaPixelSettings = z.infer<typeof metaPixelSchema>;
