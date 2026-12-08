import {
  isEditableReply,
  mediaKindFromMime,
  renderTemplate,
  type MediaFile,
  type QrColor,
  type QuickReply,
  type QuickReplyCategory,
  type QuickReplyInput,
  type QuickReplyProgress,
  type QuickReplySendInput,
  type QuickReplyStep,
  type QuickReplyStepInput,
} from '@browtique/shared';
import type { Ctx } from '../../context';
import type { Db } from '../../db/db';
import { AppError } from '../../http/errors';
import { writeAudit } from '../audit/audit.repo';
import type { StoredFile } from './media';
import { createCharge } from '../payments/pix.service';
import { getConversation, sendContactCard, sendMessage, sendStoredMedia } from './whatsapp.service';

const notFound = () => new AppError(404, 'not_found', 'Resposta rápida não encontrada.');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------- Arquivos da biblioteca ----------

interface MediaRow {
  id: string;
  storage_key: string;
  mime: string;
  size: number;
  file_name: string;
}
const toMediaFile = (r: MediaRow): MediaFile => ({
  id: r.id,
  mime: r.mime,
  kind: mediaKindFromMime(r.mime),
  fileName: r.file_name,
  size: r.size,
});

export async function insertMediaFile(db: Db, file: StoredFile, userId: string): Promise<MediaFile> {
  const { rows } = await db.query<MediaRow>(
    `INSERT INTO media_files (storage_key, mime, size, file_name, created_by) VALUES ($1, $2, $3, $4, $5)
     RETURNING id, storage_key, mime, size, file_name`,
    [file.key, file.mime, file.size, file.name, userId],
  );
  return toMediaFile(rows[0]!);
}

async function mediaRows(db: Db, ids: string[]): Promise<Map<string, MediaRow>> {
  if (ids.length === 0) return new Map();
  const { rows } = await db.query<MediaRow>(
    'SELECT id, storage_key, mime, size, file_name FROM media_files WHERE id = ANY($1::uuid[])',
    [ids],
  );
  return new Map(rows.map((r) => [r.id, r]));
}

export async function findMediaFile(db: Db, id: string): Promise<MediaRow | null> {
  return (await mediaRows(db, [id])).get(id) ?? null;
}

// ---------- Categorias ----------

export async function listCategories(db: Db): Promise<QuickReplyCategory[]> {
  const { rows } = await db.query<QuickReplyCategory>('SELECT id, name, color FROM quick_reply_categories ORDER BY name');
  return rows;
}

export async function createCategory(db: Db, input: { name: string; color: QrColor }): Promise<QuickReplyCategory> {
  const { rows } = await db.query<QuickReplyCategory>(
    'INSERT INTO quick_reply_categories (name, color) VALUES ($1, $2) RETURNING id, name, color',
    [input.name, input.color],
  );
  return rows[0]!;
}

export async function updateCategory(db: Db, id: string, input: { name: string; color: QrColor }) {
  const { rows } = await db.query<QuickReplyCategory>(
    'UPDATE quick_reply_categories SET name = $2, color = $3 WHERE id = $1 RETURNING id, name, color',
    [id, input.name, input.color],
  );
  if (!rows[0]) throw new AppError(404, 'not_found', 'Categoria não encontrada.');
  return rows[0];
}

export async function deleteCategory(db: Db, id: string) {
  await db.query('DELETE FROM quick_reply_categories WHERE id = $1', [id]);
}

// ---------- Respostas ----------

interface ReplyRow {
  id: string;
  title: string;
  shortcut: string;
  steps: QuickReplyStepInput[];
  usage_count: number;
  category_id: string | null;
  category_name: string | null;
  category_color: QrColor | null;
}

const REPLY_SELECT = `
  SELECT r.id, r.title, r.shortcut, r.steps, r.usage_count,
         c.id AS category_id, c.name AS category_name, c.color AS category_color
    FROM quick_replies r LEFT JOIN quick_reply_categories c ON c.id = r.category_id`;

async function toReplies(db: Db, rows: ReplyRow[]): Promise<QuickReply[]> {
  const ids = rows.flatMap((r) => r.steps.flatMap((s) => (s.kind === 'midia' ? [s.mediaId] : [])));
  const media = await mediaRows(db, [...new Set(ids)]);
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    shortcut: r.shortcut,
    usageCount: r.usage_count,
    category: r.category_id ? { id: r.category_id, name: r.category_name ?? '', color: r.category_color ?? 'rosa' } : null,
    steps: r.steps.map((s): QuickReplyStep => {
      if (s.kind !== 'midia') return s;
      const m = media.get(s.mediaId);
      // Respostas antigas não têm "mode": saem normais.
      return { ...s, mode: s.mode ?? 'normal', media: m ? toMediaFile(m) : null };
    }),
  }));
}

export async function listQuickReplies(db: Db): Promise<QuickReply[]> {
  const { rows } = await db.query<ReplyRow>(`${REPLY_SELECT} ORDER BY r.usage_count DESC, r.title`);
  return toReplies(db, rows);
}

export async function getQuickReply(db: Db, id: string): Promise<QuickReply> {
  const { rows } = await db.query<ReplyRow>(`${REPLY_SELECT} WHERE r.id = $1`, [id]);
  if (!rows[0]) throw notFound();
  return (await toReplies(db, rows))[0]!;
}

async function validate(db: Db, input: QuickReplyInput, exceptId: string | null) {
  const { rows } = await db.query('SELECT 1 FROM quick_replies WHERE shortcut = $1 AND id IS DISTINCT FROM $2', [
    input.shortcut,
    exceptId,
  ]);
  if (rows.length) throw new AppError(409, 'conflict', `Já existe uma resposta com o atalho /${input.shortcut}.`);
  if (input.categoryId) {
    const cat = await db.query('SELECT 1 FROM quick_reply_categories WHERE id = $1', [input.categoryId]);
    if (!cat.rows.length) throw new AppError(400, 'validation', 'Categoria não encontrada.');
  }
  const mediaIds = input.steps.flatMap((s) => (s.kind === 'midia' ? [s.mediaId] : []));
  const found = await mediaRows(db, mediaIds);
  if (mediaIds.some((id) => !found.has(id))) throw new AppError(400, 'validation', 'Um dos arquivos não foi encontrado. Envie de novo.');
}

export async function createQuickReply(db: Db, userId: string, input: QuickReplyInput): Promise<QuickReply> {
  await validate(db, input, null);
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO quick_replies (title, shortcut, category_id, steps, created_by) VALUES ($1, $2, $3, $4::jsonb, $5) RETURNING id`,
    [input.title, input.shortcut, input.categoryId, JSON.stringify(input.steps), userId],
  );
  await writeAudit(db, { actorUserId: userId, action: 'quick_reply.created', target: rows[0]!.id });
  return getQuickReply(db, rows[0]!.id);
}

export async function updateQuickReply(db: Db, userId: string, id: string, input: QuickReplyInput): Promise<QuickReply> {
  await getQuickReply(db, id);
  await validate(db, input, id);
  await db.query(
    `UPDATE quick_replies SET title = $2, shortcut = $3, category_id = $4, steps = $5::jsonb, updated_at = now() WHERE id = $1`,
    [id, input.title, input.shortcut, input.categoryId, JSON.stringify(input.steps)],
  );
  await writeAudit(db, { actorUserId: userId, action: 'quick_reply.updated', target: id });
  return getQuickReply(db, id);
}

export async function deleteQuickReply(db: Db, userId: string, id: string) {
  await getQuickReply(db, id);
  await db.query('DELETE FROM quick_replies WHERE id = $1', [id]);
  await writeAudit(db, { actorUserId: userId, action: 'quick_reply.deleted', target: id });
}

// ---------- Uso numa conversa ----------

/** Nome da cliente (da ficha ou do WhatsApp) e da atendente, para trocar as variáveis. */
async function templateVars(db: Db, userId: string | null, conversationId: string) {
  const conversation = await getConversation(db, conversationId);
  const { rows } = await db.query<{ name: string }>('SELECT name FROM users WHERE id = $1', [userId]);
  return { conversation, vars: { nome: conversation.client?.name ?? conversation.contactName, atendente: rows[0]?.name ?? null } };
}

/** Prévia com as variáveis já trocadas (para "editar e enviar"). */
export async function renderQuickReply(db: Db, userId: string, conversationId: string, replyId: string) {
  const reply = await getQuickReply(db, replyId);
  const { vars } = await templateVars(db, userId, conversationId);
  return {
    ...reply,
    editable: isEditableReply(reply),
    steps: reply.steps.map((s) =>
      s.kind === 'texto' ? { ...s, text: renderTemplate(s.text, vars) } : s.kind === 'midia' ? { ...s, caption: renderTemplate(s.caption, vars) } : s,
    ),
  };
}

export async function countUse(db: Db, replyId: string) {
  await db.query('UPDATE quick_replies SET usage_count = usage_count + 1 WHERE id = $1', [replyId]);
}

/**
 * Envia todas as partes em sequência, com "digitando…" entre elas.
 * Roda em segundo plano: cada parte aparece na conversa conforme é enviada.
 */
/** Roteiros sendo enviados agora, por conversa (para mostrar "2/3" e poder cancelar). */
const running = new Map<string, QuickReplyProgress & { cancelled: boolean }>();
export const quickReplyProgress = (conversationId: string): QuickReplyProgress | null => {
  const r = running.get(conversationId);
  return r ? { title: r.title, done: r.done, total: r.total } : null;
};
export const cancelQuickReply = (conversationId: string) => {
  const r = running.get(conversationId);
  if (r) r.cancelled = true;
  return Boolean(r);
};

export async function sendQuickReply(
  ctx: Ctx,
  userId: string | null,
  conversationId: string,
  replyId: string,
  edit: QuickReplySendInput = { skip: [], texts: {} },
): Promise<void> {
  const { db, whatsapp, config } = ctx;
  const reply = await getQuickReply(db, replyId);
  const { conversation, vars } = await templateVars(db, userId, conversationId);
  await countUse(db, replyId);
  const media = await mediaRows(db, reply.steps.flatMap((s) => (s.kind === 'midia' ? [s.mediaId] : [])));
  // "Editar e enviar": partes tiradas não vão; textos trocados substituem os do roteiro.
  const steps = reply.steps.flatMap((s, i) => (edit.skip.includes(i) ? [] : [s.kind === 'texto' && edit.texts[String(i)] ? { ...s, text: edit.texts[String(i)]! } : s]));
  const job = { title: reply.title, done: 0, total: steps.length, cancelled: false };
  running.set(conversationId, job);

  try {
    for (const [i, step] of steps.entries()) {
      if (job.cancelled) break;
      const m = step.kind === 'midia' ? media.get(step.mediaId) : undefined;
      if (i > 0 && config.whatsapp.stepDelayMs > 0) {
        // Antes de um áudio aparece "gravando áudio…"; antes do resto, "digitando…", pelo tempo escolhido na parte.
        await whatsapp.setTyping?.(conversation.phone, true, m?.mime.startsWith('audio/') ? 'audio' : 'texto');
        await sleep((step.typingSeconds ?? 2) * 1000);
        if (job.cancelled) break;
      }
      await sendStep(ctx, userId, conversationId, conversation, step, m, vars);
      job.done++;
    }
  } finally {
    running.delete(conversationId);
    await whatsapp.setTyping?.(conversation.phone, false);
  }
}

async function sendStep(
  ctx: Ctx,
  userId: string | null,
  conversationId: string,
  conversation: Awaited<ReturnType<typeof templateVars>>['conversation'],
  step: QuickReplyStep,
  m: MediaRow | undefined,
  vars: Awaited<ReturnType<typeof templateVars>>['vars'],
) {
  {
    if (step.kind === 'texto') {
      await sendMessage(ctx, userId, conversationId, renderTemplate(step.text, vars));
    } else if (step.kind === 'midia') {
      if (!m) return;
      const mode = step.mode ?? 'normal';
      await sendStoredMedia(ctx, userId, conversation, {
        key: m.storage_key,
        mime: m.mime,
        name: m.file_name,
        caption: mode === 'figurinha' || mode === 'redondo' ? '' : renderTemplate(step.caption, vars),
        ...(mode === 'figurinha' ? { kind: 'figurinha' as const } : {}),
        viewOnce: mode === 'unica',
        round: mode === 'redondo',
      });
    } else if (step.kind === 'contato') {
      await sendContactCard(ctx, userId, conversationId, { name: step.name, phone: step.phone });
    } else {
      // Cobrança Pix de verdade (QR + copia e cola), registrada em Cobranças como as do chat.
      await createCharge(ctx, userId, conversationId, { amountCents: step.amountCents, description: step.description });
    }
  }
}
