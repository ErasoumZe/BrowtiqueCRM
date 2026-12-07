import { z } from 'zod';
import { normalizePhone } from './clients';

export const WA_PROVIDERS = ['simulador', 'baileys', 'evolution', 'meta'] as const;
export type WaProvider = (typeof WA_PROVIDERS)[number];

export const MESSAGE_TYPES = ['texto', 'imagem', 'audio', 'video', 'documento', 'figurinha', 'outro'] as const;
export type MessageType = (typeof MESSAGE_TYPES)[number];

/** Como mídias aparecem no texto da conversa (o arquivo em si entra numa etapa futura). */
export const MESSAGE_TYPE_PLACEHOLDER: Record<MessageType, string> = {
  texto: '',
  imagem: '[foto]',
  audio: '[áudio]',
  video: '[vídeo]',
  documento: '[documento]',
  figurinha: '[figurinha]',
  outro: '[mensagem]',
};

export const MESSAGE_STATUSES = ['pendente', 'enviada', 'entregue', 'lida', 'falhou'] as const;
export type MessageStatus = (typeof MESSAGE_STATUSES)[number];

/** Ordem do status: um "entregue" atrasado não pode voltar uma mensagem já "lida". */
export const STATUS_RANK: Record<MessageStatus, number> = { pendente: 0, enviada: 1, entregue: 2, lida: 3, falhou: 4 };

const phoneField = z.string().transform((value, ctx) => {
  const phone = normalizePhone(value);
  if (!phone) {
    ctx.addIssue({ code: 'custom', message: 'Telefone inválido.' });
    return z.NEVER;
  }
  return phone;
});

export const sendMessageSchema = z.object({
  text: z.string().trim().min(1, 'Escreva a mensagem.').max(4000, 'Mensagem muito longa.'),
});

export const startConversationSchema = z.object({ phone: phoneField });

export const assignSchema = z.object({ userId: z.uuid('Usuária inválida.').nullable() });

export const simulateIncomingSchema = z.object({
  phone: phoneField,
  name: z.string().trim().max(80).optional(),
  text: z.string().trim().min(1, 'Escreva a mensagem.').max(4000),
});

export interface Conversation {
  id: string;
  phone: string;
  contactName: string | null;
  client: { id: string; name: string } | null;
  lastMessageAt: string | null;
  lastMessagePreview: string;
  unreadCount: number;
  assignedTo: { id: string; name: string } | null;
  status: 'aberta' | 'encerrada';
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  direction: 'in' | 'out';
  type: MessageType;
  body: string;
  status: MessageStatus;
  sentBy: { id: string; name: string } | null;
  /** Enviada pelo app do celular, fora do sistema. */
  viaPhone: boolean;
  createdAt: string;
  /** Quando o WhatsApp confirmou a entrega no celular da cliente (só mensagens do studio). */
  deliveredAt: string | null;
  /** Arquivo da mensagem (foto, áudio...), servido pela API com checagem de permissão. */
  media: { url: string; mime: string; name: string | null } | null;
}

/** Tempo entre o envio e a entrega, em segundos com uma casa: "0,8 s". */
export function deliverySeconds(m: Pick<ChatMessage, 'createdAt' | 'deliveredAt'>): string | null {
  if (!m.deliveredAt) return null;
  const ms = Math.max(0, new Date(m.deliveredAt).getTime() - new Date(m.createdAt).getTime());
  return `${(ms / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;
}

export const CONNECTION_STATES = ['desconectado', 'aguardando_qr', 'conectando', 'conectado'] as const;
export type ConnectionState = (typeof CONNECTION_STATES)[number];

/** Conexão direta (QR Code) com o WhatsApp. */
export interface WhatsAppConnection {
  state: ConnectionState;
  /** QR Code como imagem (data URL) enquanto espera a leitura no celular. */
  qr: string | null;
  /** Número conectado, quando houver. */
  phone: string | null;
  detail: string;
}

export interface WhatsAppStatus {
  provider: WaProvider;
  connected: boolean;
  detail: string;
}

/** Evento de tempo real para as telas abertas. */
export type WhatsAppEvent =
  | { type: 'message' | 'conversation'; conversationId: string }
  | { type: 'connection' };
