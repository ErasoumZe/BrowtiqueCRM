import {
  MESSAGE_TYPE_PLACEHOLDER,
  mediaKindFromMime,
  type ChatMessage,
  type Conversation,
  type MessageType,
} from '@browtique/shared';
import type { Ctx } from '../../context';
import type { Storage } from '../../storage/storage';
import { storeFile } from './media';
import type { Db } from '../../db/db';
import { AppError } from '../../http/errors';
import { writeAudit } from '../audit/audit.repo';
import type { EventHub } from './events';
import type { InboundEvent } from './provider';
import {
  advanceStatus,
  findConversation,
  findMessage,
  findMessageMedia,
  insertMessage,
  setMessageMedia,
  setMessageSent,
  touchConversation,
  updateConversation,
  upsertConversation,
} from './whatsapp.repo';

const preview = (type: MessageType, text: string) =>
  [MESSAGE_TYPE_PLACEHOLDER[type], text].filter(Boolean).join(' ') || MESSAGE_TYPE_PLACEHOLDER.outro;

export async function getConversation(db: Db, id: string): Promise<Conversation> {
  const conversation = await findConversation(db, id);
  if (!conversation) throw new AppError(404, 'not_found', 'Conversa não encontrada.');
  return conversation;
}

type SendCtx = Pick<Ctx, 'db' | 'events' | 'storage' | 'whatsapp'>;

/** Processa eventos do webhook: mensagens novas (sem duplicar), mídia e status de entrega. */
export async function ingest(
  { db, events, storage }: Pick<Ctx, 'db' | 'events' | 'storage'>,
  inbound: InboundEvent[],
): Promise<number> {
  let saved = 0;
  for (const e of inbound) {
    if (e.kind === 'status') {
      const conversationId = await advanceStatus(db, e.providerMessageId, e.status);
      if (conversationId) events.emit({ type: 'message', conversationId });
      continue;
    }
    const conversationId = await upsertConversation(db, e.phone, e.fromMe ? null : e.contactName);
    const id = await insertMessage(db, {
      conversationId,
      direction: e.fromMe ? 'out' : 'in',
      type: e.type,
      body: e.text,
      status: e.fromMe ? 'enviada' : 'lida',
      providerMessageId: e.providerMessageId,
      sentBy: null,
      viaPhone: e.fromMe,
      at: e.at,
    });
    if (!id) continue; // evento repetido
    saved++;
    if (e.media) {
      // Se o download falhar, a mensagem continua aparecendo como "[foto]".
      try {
        const data = await e.media.load();
        const file = await storeFile(storage, `whatsapp/msg/${conversationId}`, data, e.media.mime, e.media.fileName ?? e.type);
        await setMessageMedia(db, id, { key: file.key, mime: file.mime, name: e.media.fileName });
      } catch (err) {
        console.warn(`[whatsapp] mídia não baixada (${e.providerMessageId}): ${(err as Error).message}`);
      }
    }
    await touchConversation(db, conversationId, preview(e.type, e.text), !e.fromMe);
    events.emit({ type: 'message', conversationId });
  }
  return saved;
}

/**
 * Grava a mensagem como "pendente", entrega pelo provedor e marca "enviada" ou "falhou".
 * Quem responde primeiro assume a conversa.
 */
async function deliverOut(
  { db, events }: SendCtx,
  userId: string,
  conversation: Conversation,
  message: { type: MessageType; body: string; media?: { key: string; mime: string; name: string | null } },
  send: () => Promise<{ providerMessageId: string }>,
): Promise<ChatMessage> {
  const id = (await insertMessage(db, {
    conversationId: conversation.id,
    direction: 'out',
    type: message.type,
    body: message.body,
    status: 'pendente',
    providerMessageId: null,
    sentBy: userId,
    viaPhone: false,
    media: message.media,
  }))!;
  try {
    const { providerMessageId } = await send();
    await setMessageSent(db, id, providerMessageId, 'enviada');
  } catch (err) {
    console.warn(`[whatsapp] envio falhou: ${(err as Error).message}`);
    await setMessageSent(db, id, null, 'falhou');
  }
  await touchConversation(db, conversation.id, preview(message.type, message.body), false);
  if (!conversation.assignedTo) {
    await updateConversation(db, conversation.id, { assignedUserId: userId });
    conversation.assignedTo = { id: userId, name: '' };
  }
  events.emit({ type: 'message', conversationId: conversation.id });
  return (await findMessage(db, id))!;
}

/** Envia texto. Se falhar, a mensagem fica marcada como "falhou" na conversa. */
export async function sendMessage(ctx: SendCtx, userId: string, conversationId: string, text: string): Promise<ChatMessage> {
  const conversation = await getConversation(ctx.db, conversationId);
  return deliverOut(ctx, userId, conversation, { type: 'texto', body: text }, () => ctx.whatsapp.sendText(conversation.phone, text));
}

/** Envia um arquivo já guardado no armazenamento. */
export async function sendStoredMedia(
  ctx: SendCtx,
  userId: string,
  conversation: Conversation,
  file: { key: string; mime: string; name: string; caption: string },
): Promise<ChatMessage> {
  const data = await ctx.storage.get(file.key);
  if (!data) throw new AppError(404, 'not_found', 'Arquivo não encontrado.');
  const kind = mediaKindFromMime(file.mime);
  return deliverOut(
    ctx,
    userId,
    conversation,
    { type: kind, body: kind === 'audio' ? '' : file.caption, media: { key: file.key, mime: file.mime, name: file.name } },
    () => ctx.whatsapp.sendMedia(conversation.phone, { kind, data, mime: file.mime, fileName: file.name, caption: file.caption }),
  );
}

/** Arquivo anexado no campo de digitar. */
export async function sendUploadedMedia(
  ctx: SendCtx,
  userId: string,
  conversationId: string,
  upload: { data: Buffer; mime: string | undefined; name: string | undefined; caption: string },
): Promise<ChatMessage> {
  const conversation = await getConversation(ctx.db, conversationId);
  const file = await storeFile(ctx.storage, `whatsapp/msg/${conversationId}`, upload.data, upload.mime, upload.name);
  return sendStoredMedia(ctx, userId, conversation, { ...file, caption: upload.caption });
}

export async function readMessageMedia(db: Db, storage: Storage, messageId: string) {
  const media = await findMessageMedia(db, messageId);
  const data = media && (await storage.get(media.media_key));
  if (!media || !data) throw new AppError(404, 'not_found', 'Arquivo não encontrado.');
  return { data, mime: media.media_mime, name: media.media_name };
}
export async function startConversation(db: Db, phone: string): Promise<Conversation> {
  return getConversation(db, await upsertConversation(db, phone, null));
}

export async function markRead(db: Db, events: EventHub, id: string): Promise<Conversation> {
  await getConversation(db, id);
  await updateConversation(db, id, { unreadCount: 0 });
  events.emit({ type: 'conversation', conversationId: id });
  return getConversation(db, id);
}

export async function assign(db: Db, events: EventHub, actorId: string, id: string, userId: string | null) {
  await getConversation(db, id);
  if (userId) {
    const { rows } = await db.query('SELECT 1 FROM users WHERE id = $1 AND active', [userId]);
    if (rows.length === 0) throw new AppError(400, 'validation', 'Usuária não encontrada.');
  }
  await updateConversation(db, id, { assignedUserId: userId });
  await writeAudit(db, { actorUserId: actorId, action: 'whatsapp.assigned', target: id, details: { userId } });
  events.emit({ type: 'conversation', conversationId: id });
  return getConversation(db, id);
}

export async function setConversationStatus(db: Db, events: EventHub, id: string, status: 'aberta' | 'encerrada') {
  await getConversation(db, id);
  await updateConversation(db, id, { status, ...(status === 'encerrada' ? { unreadCount: 0 as const } : {}) });
  events.emit({ type: 'conversation', conversationId: id });
  return getConversation(db, id);
}
