import { z } from 'zod';
import type { MessageType } from './whatsapp';

/** Mídia que dá para enviar pelo WhatsApp (até 16 MB, o limite de vídeo do WhatsApp). */
export const MEDIA_MAX_BYTES = 16 * 1024 * 1024;
export type MediaKind = Extract<MessageType, 'imagem' | 'video' | 'audio' | 'documento' | 'figurinha'>;

/** Tipos que o navegador pode abrir na própria tela; o resto vai sempre como download. */
export const INLINE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/3gpp',
  'audio/mpeg',
  'audio/mp4',
  'audio/aac',
  'audio/ogg',
  'audio/ogg; codecs=opus',
  'audio/webm',
  'audio/amr',
]);

export function mediaKindFromMime(mime: string): MediaKind {
  if (mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp') return 'imagem';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  return 'documento';
}

export const QR_COLORS = ['bordo', 'rosa', 'rosa-claro', 'dourado', 'cinza'] as const;
export type QrColor = (typeof QR_COLORS)[number];

export const quickReplyCategorySchema = z.object({
  name: z.string().trim().min(1, 'Dê um nome à categoria.').max(40),
  color: z.enum(QR_COLORS).default('rosa'),
});

const shortcut = z
  .string()
  .trim()
  .toLowerCase()
  .transform((s) => s.replace(/^\/+/, ''))
  .pipe(
    z
      .string()
      .min(2, 'O atalho precisa de pelo menos 2 letras.')
      .max(30, 'Atalho muito longo.')
      .regex(/^[a-z0-9-]+$/, 'Use só letras sem acento, números e hífen no atalho.'),
  );

/** Como o arquivo sai: normal, visualização única (foto/vídeo), vídeo redondo ou figurinha (imagem). */
export const MEDIA_SEND_MODES = ['normal', 'unica', 'redondo', 'figurinha'] as const;
export type MediaSendMode = (typeof MEDIA_SEND_MODES)[number];
export const MEDIA_SEND_MODE_LABELS: Record<MediaSendMode, string> = {
  normal: 'Normal',
  unica: 'Visualização única',
  redondo: 'Vídeo redondo',
  figurinha: 'Figurinha',
};

/** Quantos segundos aparece "digitando…" (ou "gravando áudio…") antes desta parte. */
const typingSeconds = z.number().int().min(0).max(30).default(2);

const stepInput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('texto'), text: z.string().trim().min(1, 'Escreva o texto da mensagem.').max(4000), typingSeconds }),
  z.object({
    kind: z.literal('midia'),
    mediaId: z.uuid('Arquivo inválido.'),
    caption: z.string().trim().max(1000).default(''),
    mode: z.enum(MEDIA_SEND_MODES).default('normal'),
    typingSeconds,
  }),
  z.object({
    kind: z.literal('contato'),
    name: z.string().trim().min(2, 'Nome do contato.').max(80),
    phone: z.string().trim().min(8, 'Telefone do contato.').max(30),
    typingSeconds,
  }),
  z.object({
    kind: z.literal('pix'),
    amountCents: z.number().int().min(100, 'Valor mínimo de R$ 1,00.').max(10_000_000),
    description: z.string().trim().min(2, 'Descreva a cobrança.').max(80),
    typingSeconds,
  }),
]);
export type QuickReplyStepInput = z.infer<typeof stepInput>;

export const quickReplySchema = z.object({
  title: z.string().trim().min(1, 'Dê um título à resposta.').max(80),
  shortcut,
  categoryId: z.uuid().nullable().default(null),
  steps: z.array(stepInput).min(1, 'Adicione pelo menos uma mensagem.').max(10, 'No máximo 10 mensagens por resposta.'),
});
export type QuickReplyInput = z.infer<typeof quickReplySchema>;

export interface MediaFile {
  id: string;
  mime: string;
  kind: MediaKind;
  fileName: string;
  size: number;
}

export type QuickReplyStep =
  | { kind: 'texto'; text: string; typingSeconds?: number }
  | { kind: 'midia'; mediaId: string; caption: string; mode: MediaSendMode; media: MediaFile | null; typingSeconds?: number }
  | { kind: 'contato'; name: string; phone: string; typingSeconds?: number }
  | { kind: 'pix'; amountCents: number; description: string; typingSeconds?: number };

export interface QuickReplyCategory {
  id: string;
  name: string;
  color: QrColor;
}

export interface QuickReply {
  id: string;
  title: string;
  shortcut: string;
  category: QuickReplyCategory | null;
  steps: QuickReplyStep[];
  usageCount: number;
}

/** Só uma parte, de texto: dá para editar antes de enviar. */
export const isEditableReply = (r: Pick<QuickReply, 'steps'>) => r.steps.length === 1 && r.steps[0]!.kind === 'texto';

/**
 * Troca #primeiroNome, #nome e #atendente.
 * Sem o valor, a variável some junto com o espaço antes ("Oi #primeiroNome!" → "Oi!").
 */
export function renderTemplate(text: string, vars: { nome: string | null; atendente: string | null }): string {
  const nome = vars.nome?.trim() || null;
  const values: Record<string, string | null> = {
    primeiroNome: nome ? nome.split(/\s+/)[0]! : null,
    nome,
    atendente: vars.atendente?.trim().split(/\s+/)[0] ?? null,
  };
  return text.replace(/(\s?)#(primeiroNome|nome|atendente)\b/g, (_m, space: string, key: string) =>
    values[key] ? `${space}${values[key]}` : '',
  );
}

/** Busca do atalho "/": por atalho ou título, sem acento; atalho que começa com o termo vem primeiro. */
export function matchQuickReplies<T extends Pick<QuickReply, 'shortcut' | 'title' | 'usageCount'>>(list: T[], term: string): T[] {
  const plain = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const q = plain(term.replace(/^\//, '').trim());
  const scored = list
    .map((r) => {
      const starts = r.shortcut.startsWith(q);
      const hit = starts || r.shortcut.includes(q) || plain(r.title).includes(q);
      return { r, hit, starts };
    })
    .filter((x) => x.hit);
  return scored
    .sort((a, b) => Number(b.starts) - Number(a.starts) || b.r.usageCount - a.r.usageCount || a.r.title.localeCompare(b.r.title))
    .map((x) => x.r);
}

/** "Editar e enviar" um roteiro: tirar partes e trocar o texto de algumas antes de mandar. */
export const quickReplySendSchema = z
  .object({
    /** Índices das partes que NÃO vão (0 = primeira). */
    skip: z.array(z.number().int().min(0).max(9)).max(10).default([]),
    /** Texto novo de partes de texto (índice → texto). */
    texts: z.record(z.string(), z.string().trim().min(1).max(4000)).default({}),
  })
  .prefault({});
export type QuickReplySendInput = z.infer<typeof quickReplySendSchema>;

/** Envio de roteiro em andamento numa conversa. */
export interface QuickReplyProgress {
  title: string;
  done: number;
  total: number;
}
