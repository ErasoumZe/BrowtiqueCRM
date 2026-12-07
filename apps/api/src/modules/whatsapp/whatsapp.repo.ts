import type { ChatMessage, Conversation, MessageStatus, MessageType } from '@browtique/shared';
import type { Db } from '../../db/db';

interface ConversationRow {
  id: string;
  phone: string;
  contact_name: string | null;
  client_id: string | null;
  client_name: string | null;
  last_message_at: Date | null;
  last_message_preview: string;
  unread_count: number;
  assigned_id: string | null;
  assigned_name: string | null;
  status: 'aberta' | 'encerrada';
}

const CONVERSATION_SELECT = `
  SELECT cv.id, cv.phone, cv.contact_name, c.id AS client_id, c.name AS client_name,
         cv.last_message_at, cv.last_message_preview, cv.unread_count,
         u.id AS assigned_id, u.name AS assigned_name, cv.status
    FROM conversations cv
    LEFT JOIN clients c ON c.phone = cv.phone AND c.anonymized_at IS NULL
    LEFT JOIN users u ON u.id = cv.assigned_user_id`;

const toConversation = (r: ConversationRow): Conversation => ({
  id: r.id,
  phone: r.phone,
  contactName: r.contact_name,
  client: r.client_id ? { id: r.client_id, name: r.client_name ?? '' } : null,
  lastMessageAt: r.last_message_at ? new Date(r.last_message_at).toISOString() : null,
  lastMessagePreview: r.last_message_preview,
  unreadCount: r.unread_count,
  assignedTo: r.assigned_id ? { id: r.assigned_id, name: r.assigned_name ?? '' } : null,
  status: r.status,
});

export async function upsertConversation(db: Db, phone: string, contactName: string | null): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO conversations (phone, contact_name) VALUES ($1, $2)
     ON CONFLICT (phone) DO UPDATE SET contact_name = COALESCE(EXCLUDED.contact_name, conversations.contact_name)
     RETURNING id`,
    [phone, contactName],
  );
  return rows[0]!.id;
}

export async function findConversation(db: Db, id: string): Promise<Conversation | null> {
  const { rows } = await db.query<ConversationRow>(`${CONVERSATION_SELECT} WHERE cv.id = $1`, [id]);
  return rows[0] ? toConversation(rows[0]) : null;
}

export async function listConversations(
  db: Db,
  opts: { q: string; filter: 'todas' | 'nao_lidas' | 'minhas'; userId: string },
): Promise<Conversation[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (opts.filter === 'nao_lidas') where.push('cv.unread_count > 0');
  if (opts.filter === 'minhas') {
    params.push(opts.userId);
    where.push(`cv.assigned_user_id = $${params.length}`);
  }
  const q = opts.q.trim();
  if (q) {
    const digits = q.replace(/\D/g, '');
    params.push(`%${q.toLowerCase()}%`);
    const nameParam = `$${params.length}`;
    let cond = `(lower(coalesce(c.name, cv.contact_name, '')) LIKE ${nameParam})`;
    if (digits.length >= 3) {
      params.push(`%${digits}%`);
      cond = `(${cond} OR cv.phone LIKE $${params.length})`;
    }
    where.push(cond);
  }
  const { rows } = await db.query<ConversationRow>(
    `${CONVERSATION_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY cv.last_message_at DESC NULLS LAST, cv.created_at DESC LIMIT 100`,
    params,
  );
  return rows.map(toConversation);
}

interface MessageRow {
  id: string;
  conversation_id: string;
  direction: 'in' | 'out';
  type: MessageType;
  body: string;
  status: MessageStatus;
  sent_by_id: string | null;
  sent_by_name: string | null;
  via_phone: boolean;
  created_at: Date;
  delivered_at: Date | null;
  media_key: string | null;
  media_mime: string | null;
  media_name: string | null;
}

const MESSAGE_SELECT = `
  SELECT m.id, m.conversation_id, m.direction, m.type, m.body, m.status,
         u.id AS sent_by_id, u.name AS sent_by_name, m.via_phone, m.created_at, m.delivered_at,
         m.media_key, m.media_mime, m.media_name
    FROM messages m LEFT JOIN users u ON u.id = m.sent_by`;

const toMessage = (r: MessageRow): ChatMessage => ({
  id: r.id,
  conversationId: r.conversation_id,
  direction: r.direction,
  type: r.type,
  body: r.body,
  status: r.status,
  sentBy: r.sent_by_id ? { id: r.sent_by_id, name: r.sent_by_name ?? '' } : null,
  viaPhone: r.via_phone,
  createdAt: new Date(r.created_at).toISOString(),
  deliveredAt: r.delivered_at ? new Date(r.delivered_at).toISOString() : null,
  media: r.media_key ? { url: `/api/whatsapp/messages/${r.id}/media`, mime: r.media_mime ?? '', name: r.media_name } : null,
});

export async function listMessages(db: Db, conversationId: string, before: string | null): Promise<ChatMessage[]> {
  const { rows } = await db.query<MessageRow>(
    `${MESSAGE_SELECT}
      WHERE m.conversation_id = $1 AND ($2::timestamptz IS NULL OR m.created_at < $2::timestamptz)
      ORDER BY m.created_at DESC, m.id DESC LIMIT 50`,
    [conversationId, before],
  );
  return rows.map(toMessage).reverse();
}

export async function findMessage(db: Db, id: string): Promise<ChatMessage | null> {
  const { rows } = await db.query<MessageRow>(`${MESSAGE_SELECT} WHERE m.id = $1`, [id]);
  return rows[0] ? toMessage(rows[0]) : null;
}

/** Grava a mensagem; devolve null se o mesmo id do provedor já existe (evento repetido). */
export async function insertMessage(
  db: Db,
  data: {
    conversationId: string;
    direction: 'in' | 'out';
    type: MessageType;
    body: string;
    status: MessageStatus;
    providerMessageId: string | null;
    sentBy: string | null;
    viaPhone: boolean;
    at?: Date;
    media?: { key: string; mime: string; name: string | null };
  },
): Promise<string | null> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO messages (conversation_id, direction, type, body, status, provider_message_id, sent_by, via_phone, created_at,
                           media_key, media_mime, media_name)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9::timestamptz, now()), $10, $11, $12)
     ON CONFLICT (provider_message_id) DO NOTHING RETURNING id`,
    [
      data.conversationId,
      data.direction,
      data.type,
      data.body,
      data.status,
      data.providerMessageId,
      data.sentBy,
      data.viaPhone,
      data.at?.toISOString() ?? null,
      data.media?.key ?? null,
      data.media?.mime ?? null,
      data.media?.name ?? null,
    ],
  );
  return rows[0]?.id ?? null;
}

export async function touchConversation(db: Db, id: string, preview: string, incoming: boolean): Promise<void> {
  await db.query(
    `UPDATE conversations SET
        last_message_at = now(),
        last_message_preview = left($2, 140),
        unread_count = CASE WHEN $3 THEN unread_count + 1 ELSE unread_count END,
        status = CASE WHEN $3 THEN 'aberta' ELSE status END
      WHERE id = $1`,
    [id, preview, incoming],
  );
}

export async function setMessageSent(db: Db, id: string, providerMessageId: string | null, status: MessageStatus) {
  await db.query('UPDATE messages SET provider_message_id = COALESCE($2, provider_message_id), status = $3 WHERE id = $1', [
    id,
    providerMessageId,
    status,
  ]);
}

/** Avança o status (nunca volta: um "entregue" atrasado não desfaz o "lida"). Devolve a conversa. */
export async function advanceStatus(db: Db, providerMessageId: string, status: MessageStatus): Promise<string | null> {
  const order = "ARRAY['pendente','enviada','entregue','lida','falhou']";
  const { rows } = await db.query<{ conversation_id: string }>(
    `UPDATE messages SET status = $2,
        delivered_at = CASE WHEN $2::text IN ('entregue', 'lida') THEN COALESCE(delivered_at, now()) ELSE delivered_at END
      WHERE provider_message_id = $1 AND array_position(${order}, status) < array_position(${order}, $2::text)
      RETURNING conversation_id`,
    [providerMessageId, status],
  );
  return rows[0]?.conversation_id ?? null;
}

export async function updateConversation(
  db: Db,
  id: string,
  patch: { unreadCount?: 0; assignedUserId?: string | null; status?: 'aberta' | 'encerrada' },
): Promise<void> {
  await db.query(
    `UPDATE conversations SET
        unread_count = COALESCE($2::int, unread_count),
        assigned_user_id = CASE WHEN $3::boolean THEN $4::uuid ELSE assigned_user_id END,
        status = COALESCE($5::text, status)
      WHERE id = $1`,
    [id, patch.unreadCount ?? null, patch.assignedUserId !== undefined, patch.assignedUserId ?? null, patch.status ?? null],
  );
}

/** Guarda o arquivo de uma mensagem recebida (baixado depois de gravar a mensagem). */
export async function setMessageMedia(db: Db, id: string, media: { key: string; mime: string; name: string | null }) {
  await db.query('UPDATE messages SET media_key = $2, media_mime = $3, media_name = $4 WHERE id = $1', [
    id,
    media.key,
    media.mime,
    media.name,
  ]);
}

export async function findMessageMedia(db: Db, id: string) {
  const { rows } = await db.query<{ media_key: string; media_mime: string; media_name: string | null }>(
    'SELECT media_key, media_mime, media_name FROM messages WHERE id = $1 AND media_key IS NOT NULL',
    [id],
  );
  return rows[0] ?? null;
}