import { MESSAGE_TYPE_PLACEHOLDER, type ChatMessage, type Conversation, type MessageType } from '@browtique/shared';
import type { Db } from '../../db/db';
import { AppError } from '../../http/errors';
import { writeAudit } from '../audit/audit.repo';
import type { EventHub } from './events';
import type { InboundEvent, WhatsAppProvider } from './provider';
import {
  advanceStatus,
  findConversation,
  findMessage,
  insertMessage,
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

/** Processa eventos do webhook: mensagens novas (sem duplicar) e status de entrega. */
export async function ingest(db: Db, events: EventHub, inbound: InboundEvent[]): Promise<number> {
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
    await touchConversation(db, conversationId, preview(e.type, e.text), !e.fromMe);
    events.emit({ type: 'message', conversationId });
  }
  return saved;
}

/** Envia pelo provedor. Se falhar, a mensagem fica marcada como "falhou" na conversa. */
export async function sendMessage(
  db: Db,
  provider: WhatsAppProvider,
  events: EventHub,
  userId: string,
  conversationId: string,
  text: string,
): Promise<ChatMessage> {
  const conversation = await getConversation(db, conversationId);
  const id = (await insertMessage(db, {
    conversationId,
    direction: 'out',
    type: 'texto',
    body: text,
    status: 'pendente',
    providerMessageId: null,
    sentBy: userId,
    viaPhone: false,
  }))!;
  try {
    const { providerMessageId } = await provider.sendText(conversation.phone, text);
    await setMessageSent(db, id, providerMessageId, 'enviada');
  } catch {
    await setMessageSent(db, id, null, 'falhou');
  }
  await touchConversation(db, conversationId, text, false);
  // Quem responde primeiro assume a conversa.
  if (!conversation.assignedTo) await updateConversation(db, conversationId, { assignedUserId: userId });
  events.emit({ type: 'message', conversationId });
  return (await findMessage(db, id))!;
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
