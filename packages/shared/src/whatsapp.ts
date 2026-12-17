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
  /** Arquivada: sai da lista principal (volta sozinha quando chega mensagem nova). */
  archived: boolean;
  /** Silenciada até (ISO); "infinity" = sempre. Sem som nem aviso de mensagem nova. */
  mutedUntil: string | null;
  /** Contato bloqueado no WhatsApp. */
  blocked: boolean;
  /** Conversa de grupo (o "telefone" guarda o identificador do grupo). */
  isGroup: boolean;
  /** Mensagens temporárias ligadas: somem depois de tantos segundos. */
  ephemeralSeconds: number | null;
  /** Busca no conteúdo: a mensagem que bateu com o termo. */
  searchHit?: { messageId: string; body: string } | null;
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
  /** Editada (texto trocado depois de enviado). */
  editedAt: string | null;
  /** Em grupo: quem mandou. */
  sender: { name: string | null; phone: string | null } | null;
  /** Prévia do link (título, descrição) quando a mensagem tem um endereço. */
  linkPreview: { url: string; title: string; description: string } | null;
  /** Vídeo curto que toca sozinho, sem som (GIF). */
  gif: boolean;
  /** Áudio transcrito pela IA. */
  transcript: string | null;
  /** Esperando o WhatsApp reconectar para sair sozinha. */
  queued: boolean;
  /** Encaminhada (o WhatsApp mostra o selo "Encaminhada"). */
  forwarded: boolean;
  /** Foto ou vídeo de visualização única. */
  viewOnce: boolean;
  /** Fixada até (ISO); null = sem prazo. Só vale com pinned. */
  pinnedUntil: string | null;
  /** Mensagem antiga (histórico) com arquivo que ainda não foi baixado: dá para pedir. */
  mediaPending: boolean;
}

/** Arquivo, documento ou link de uma conversa (abas do painel do contato e visualizador de fotos). */
export interface ChatAttachment {
  id: string;
  type: MessageType;
  direction: 'in' | 'out';
  body: string;
  createdAt: string;
  media: { url: string; mime: string; name: string | null } | null;
}
export const ATTACHMENT_KINDS = ['midia', 'docs', 'links'] as const;
export type AttachmentKind = (typeof ATTACHMENT_KINDS)[number];

/** Resultado da busca dentro da conversa (no servidor, em todas as mensagens). */
export interface ChatSearchHit {
  id: string;
  body: string;
  createdAt: string;
  direction: 'in' | 'out';
}

/** Fixar mensagem: até 3 por conversa, por 24 horas, 7 ou 30 dias (como no WhatsApp). */
export const MAX_PINNED = 3;
export const PIN_OPTIONS = [
  { seconds: 86_400, label: '24 horas' },
  { seconds: 604_800, label: '7 dias' },
  { seconds: 2_592_000, label: '30 dias' },
] as const;
export const pinMessageSchema = z.object({
  pinned: z.boolean(),
  seconds: z.union([z.literal(86_400), z.literal(604_800), z.literal(2_592_000)]).default(604_800),
});

/** Localização para enviar (pino no mapa). */
export const locationSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  name: z.string().trim().max(100).default(''),
  address: z.string().trim().max(200).default(''),
});

/**
 * Coordenadas de um texto colado: "-21.76, -43.35" ou um link do Google Maps
 * (".../@-21.76,-43.35,17z", "?q=-21.76,-43.35", "!3d-21.76!4d-43.35").
 */
export function parseCoordinates(text: string): { lat: number; lng: number } | null {
  const t = text.trim();
  const num = '(-?\\d{1,3}(?:\\.\\d+)?)';
  const patterns = [
    new RegExp(`!3d${num}!4d${num}`),
    new RegExp(`@${num},${num}`),
    new RegExp(`[?&](?:q|query|ll|destination)=${num}(?:,|%2C)\\s*${num}`, 'i'),
    new RegExp(`^${num}\\s*[,;\\s]\\s*${num}$`),
  ];
  for (const p of patterns) {
    const m = p.exec(t);
    if (!m) continue;
    const lat = Number(m[1]);
    const lng = Number(m[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
  }
  return null;
}

/** Até quando dá para editar uma mensagem enviada (igual ao WhatsApp). */
export const EDIT_WINDOW_MINUTES = 15;
export const editMessageSchema = z.object({ text: z.string().trim().min(1, 'Escreva a mensagem.').max(4000, 'Mensagem muito longa.') });

/** Silenciar: 8 horas, 1 semana ou sempre; 0 tira o silêncio. */
export const MUTE_OPTIONS = [
  { hours: 8, label: '8 horas' },
  { hours: 24 * 7, label: '1 semana' },
  { hours: -1, label: 'Sempre' },
] as const;
export const muteSchema = z.object({ hours: z.number().int().min(-1).max(24 * 365) });
export const isMuted = (c: Pick<Conversation, 'mutedUntil'>, now = Date.now()) =>
  c.mutedUntil !== null && (c.mutedUntil === 'infinity' || new Date(c.mutedUntil).getTime() > now);

/** Mensagens temporárias: desligado, 24 horas, 7 dias ou 90 dias (as opções do WhatsApp). */
export const EPHEMERAL_OPTIONS = [
  { seconds: 0, label: 'Desligadas' },
  { seconds: 86_400, label: '24 horas' },
  { seconds: 604_800, label: '7 dias' },
  { seconds: 7_776_000, label: '90 dias' },
] as const;
export const ephemeralSchema = z.object({ seconds: z.union([z.literal(0), z.literal(86_400), z.literal(604_800), z.literal(7_776_000)]) });

/** Enquete feita pela atendente (até 12 opções, como no WhatsApp). */
export const pollSchema = z.object({
  question: z.string().trim().min(1, 'Escreva a pergunta.').max(255),
  options: z.array(z.string().trim().min(1).max(100)).min(2, 'Pelo menos 2 opções.').max(12, 'No máximo 12 opções.'),
});

/** Várias mensagens de uma vez (selecionar várias). */
export const bulkSchema = z.object({ messageIds: z.array(z.uuid()).min(1).max(100) });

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

/** Até quando o studio pode apagar uma mensagem para todos (o WhatsApp permite 2 dias e 12 horas). */
export const DELETE_WINDOW_HOURS = 60;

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
  features: {
    react: boolean;
    deleteForEveryone: boolean;
    avatar: boolean;
    presence: boolean;
    edit: boolean;
    block: boolean;
    poll: boolean;
    ephemeral: boolean;
    /** IA configurada (transcrever áudio). */
    transcribe: boolean;
    /** Enviar localização. */
    location: boolean;
  };
}

/** Evento de tempo real para as telas abertas. */
export type WhatsAppEvent =
  | { type: 'message' | 'conversation'; conversationId: string; /** Mensagem nova da cliente (para o aviso de mensagem). */ incoming?: { name: string; preview: string } }
  | { type: 'presence'; conversationId: string; typing: boolean; /** Online agora; visto por último (ISO), quando a cliente deixa ver. */ online?: boolean; lastSeen?: string | null }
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
