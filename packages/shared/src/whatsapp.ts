import { z } from 'zod';
import { normalizePhone } from './clients';

export const WA_PROVIDERS = ['simulador', 'baileys', 'evolution', 'meta'] as const;
export type WaProvider = (typeof WA_PROVIDERS)[number];

export const MESSAGE_TYPES = ['texto', 'imagem', 'audio', 'video', 'documento', 'figurinha', 'contato', 'localizacao', 'outro'] as const;
export type MessageType = (typeof MESSAGE_TYPES)[number];

/** Como mídias aparecem no texto da conversa (o arquivo em si entra numa etapa futura). */
export const MESSAGE_TYPE_PLACEHOLDER: Record<MessageType, string> = {
  texto: '',
  imagem: '[foto]',
  audio: '[áudio]',
  video: '[vídeo]',
  documento: '[documento]',
  figurinha: '[figurinha]',
  contato: '[contato]',
  localizacao: '[localização]',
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
  replyToId: z.uuid().nullable().optional(),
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
  /** Fixada no topo da lista. */
  pinned: boolean;
  /** Aviso para a equipe (ex.: "pediu para remarcar"); some quando alguém responde. */
  attention: { text: string; at: string } | null;
  /** Etiquetas de interesse. */
  tags: Tag[];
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
  /** Mensagem que esta responde (citação), resumida. */
  replyTo: { id: string; direction: 'in' | 'out'; type: MessageType; body: string; deleted: boolean } | null;
  /** Reação da cliente e reação do studio. */
  reactions: { in: string | null; out: string | null };
  /** Apagada para todos: o conteúdo não é mais mostrado. */
  deleted: boolean;
  /** Enviada por automação (confirmação, aniversário, follow-up…). */
  automation: boolean;
  /** Favoritada (estrela) e fixada no topo da conversa: só no sistema, a cliente não vê. */
  starred: boolean;
  pinned: boolean;
}

/** Cartão de contato: o corpo da mensagem guarda "Nome", quebra de linha, "+55telefone". */
export const contactBody = (name: string, phone: string) => `${name.trim()}\n${phone}`;
export function parseContactBody(body: string): { name: string; phone: string } | null {
  const [name, phone] = body.split('\n');
  return name && phone ? { name, phone } : null;
}

/** Localização: o corpo guarda "lat,lng", quebra de linha, nome ou endereço. */
export const locationBody = (lat: number, lng: number, label: string) => `${lat},${lng}\n${label.trim()}`;
export function parseLocationBody(body: string): { lat: number; lng: number; label: string } | null {
  const [coords, ...rest] = body.split('\n');
  const [lat, lng] = (coords ?? '').split(',').map(Number);
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat: lat!, lng: lng!, label: rest.join(' ') } : null;
}

export const sendContactSchema = z.object({
  name: z.string().trim().min(1, 'Informe o nome do contato.').max(80),
  phone: z.string().transform((value, ctx) => {
    const phone = normalizePhone(value);
    if (!phone) {
      ctx.addIssue({ code: 'custom', message: 'Telefone inválido.' });
      return z.NEVER;
    }
    return phone;
  }),
});

/** Emojis do atalho de reação, como no WhatsApp. */
export const QUICK_REACTIONS = ['❤️', '😂', '👍', '🙏', '😍', '😮'] as const;

/** Até quando o studio pode apagar uma mensagem para todos (o WhatsApp permite ~2 dias). */
export const DELETE_WINDOW_HOURS = 48;

export const reactSchema = z.object({ emoji: z.string().max(16) });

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
  /** Histórico da conexão (mais recente primeiro): quando conectou, caiu e por quê. */
  history?: ConnectionEvent[];
}

export interface ConnectionEvent {
  /** Data e hora (ISO). */
  at: string;
  /** O que aconteceu, em português ("Caiu: o celular tirou este aparelho…"). */
  event: string;
}

export interface WhatsAppStatus {
  provider: WaProvider;
  connected: boolean;
  detail: string;
  /** O que esta conexão permite (a tela esconde o resto). */
  features: { react: boolean; deleteForEveryone: boolean; avatar: boolean; presence: boolean };
}

/** Evento de tempo real para as telas abertas. */
export type WhatsAppEvent =
  | { type: 'message' | 'conversation'; conversationId: string; /** Mensagem nova da cliente (para o aviso de mensagem). */ incoming?: { name: string; preview: string } }
  | { type: 'presence'; conversationId: string; typing: boolean }
  | { type: 'connection' }
  /** Só na tela: a conexão ao vivo voltou (ou a pessoa voltou para a aba) — buscar de novo o que pode ter chegado. */
  | { type: 'resync' };

/** Prévia como no WhatsApp: "[foto] legenda" vira "📷 legenda", "[áudio]" vira "🎤 Áudio". */
const PREVIEW_ICONS: [string, string, string][] = [
  ['[foto]', '📷', 'Foto'],
  ['[vídeo]', '🎥', 'Vídeo'],
  ['[áudio]', '🎤', 'Áudio'],
  ['[documento]', '📄', 'Documento'],
  ['[figurinha]', '🩷', 'Figurinha'],
  ['[contato]', '👤', 'Contato'],
  ['[localização]', '📍', 'Localização'],
];
export function previewLabel(preview: string): string {
  for (const [tag, icon, label] of PREVIEW_ICONS) {
    if (preview.startsWith(tag)) {
      const rest = preview.slice(tag.length).trim();
      return `${icon} ${rest || label}`;
    }
  }
  return preview;
}

/** Etiqueta de interesse da conversa. */
export const TAG_COLORS = ['bordo', 'rosa', 'dourado', 'verde', 'azul', 'cinza'] as const;
export type TagColor = (typeof TAG_COLORS)[number];
export interface Tag {
  id: string;
  name: string;
  color: TagColor;
}
export const tagSchema = z.object({
  name: z.string().trim().min(2, 'Nome da etiqueta.').max(30).transform((s) => s.toUpperCase()),
  color: z.enum(TAG_COLORS).default('rosa'),
});
export const conversationTagsSchema = z.object({ tagIds: z.array(z.uuid()).max(20) });

/** Nota do contato dentro da conversa (só a equipe vê). */
export interface ContactNote {
  id: string;
  body: string;
  createdAt: string;
  author: { id: string; name: string } | null;
}
