import { MESSAGE_TYPE_PLACEHOLDER } from '@browtique/shared';
import type { MessageRef } from './provider';
import type { AttachmentKind, ChatAttachment, ChatMessage, ChatSearchHit, Conversation, MessageStatus, MessageType } from '@browtique/shared';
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
  pinned_at: Date | null;
  attention: string | null;
  attention_at: Date | null;
  tags: { id: string; name: string; color: string }[] | null;
  archived_at: Date | null;
  muted_until: string | null;
  blocked_at: Date | null;
  is_group: boolean;
  ephemeral_seconds: number | null;
  hit_id?: string | null;
  hit_body?: string | null;
}

const CONVERSATION_SELECT = `
  SELECT cv.id, cv.phone, cv.contact_name, c.id AS client_id, c.name AS client_name,
         cv.last_message_at, cv.last_message_preview, cv.unread_count,
         u.id AS assigned_id, u.name AS assigned_name, cv.status, cv.pinned_at, cv.attention, cv.attention_at,
         cv.archived_at, cv.muted_until::text AS muted_until, cv.blocked_at, cv.is_group, cv.ephemeral_seconds,
         (SELECT json_agg(json_build_object('id', t.id, 'name', t.name, 'color', t.color) ORDER BY t.name)
            FROM conversation_tags ct JOIN tags t ON t.id = ct.tag_id WHERE ct.conversation_id = cv.id) AS tags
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
  pinned: r.pinned_at !== null,
  attention: r.attention ? { text: r.attention, at: new Date(r.attention_at ?? Date.now()).toISOString() } : null,
  tags: (r.tags ?? []) as Conversation['tags'],
  archived: r.archived_at !== null,
  mutedUntil: r.muted_until === null ? null : r.muted_until === 'infinity' ? 'infinity' : new Date(r.muted_until).toISOString(),
  blocked: r.blocked_at !== null,
  isGroup: r.is_group,
  ephemeralSeconds: r.ephemeral_seconds,
  ...(r.hit_id ? { searchHit: { messageId: r.hit_id, body: r.hit_body ?? '' } } : {}),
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

export const CONVERSATION_FILTERS = ['todas', 'nao_lidas', 'minhas', 'sem_atendimento', 'robo', 'arquivadas', 'grupos'] as const;
/** Conversas por página na lista (o resto vem com "carregar mais"). */
export const CONVERSATIONS_PAGE = 100;
export type ConversationFilter = (typeof CONVERSATION_FILTERS)[number];

export async function listConversations(
  db: Db,
  opts: { q: string; filter: ConversationFilter; userId: string; stageId?: string | null; tagId?: string | null; offset?: number },
): Promise<Conversation[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  // Arquivadas só aparecem na aba delas (como no WhatsApp).
  where.push(opts.filter === 'arquivadas' ? 'cv.archived_at IS NOT NULL' : 'cv.archived_at IS NULL');
  if (opts.filter === 'grupos') where.push('cv.is_group');
  if (opts.filter === 'nao_lidas') where.push('cv.unread_count > 0');
  if (opts.filter === 'sem_atendimento') where.push(`cv.assigned_user_id IS NULL AND cv.status = 'aberta'`);
  if (opts.filter === 'robo')
    where.push(
      `EXISTS (SELECT 1 FROM bot_sessions b WHERE b.conversation_id = cv.id AND b.state NOT IN ('atendente', 'fim') AND b.updated_at > now() - interval '12 hours')`,
    );
  if (opts.filter === 'minhas') {
    params.push(opts.userId);
    where.push(`cv.assigned_user_id = $${params.length}`);
  }
  // Abas do funil (pastas) e etiquetas.
  if (opts.stageId) {
    params.push(opts.stageId);
    where.push(`EXISTS (SELECT 1 FROM deals d WHERE d.phone = cv.phone AND d.stage_id = $${params.length})`);
  }
  if (opts.tagId) {
    params.push(opts.tagId);
    where.push(`EXISTS (SELECT 1 FROM conversation_tags ct WHERE ct.conversation_id = cv.id AND ct.tag_id = $${params.length})`);
  }
  const q = opts.q.trim();
  let hitSelect = '';
  if (q) {
    const digits = q.replace(/\D/g, '');
    params.push(`%${q.toLowerCase()}%`);
    const nameParam = `$${params.length}`;
    let cond = `(lower(coalesce(c.name, cv.contact_name, '')) LIKE ${nameParam})`;
    if (digits.length >= 3) {
      params.push(`%${digits}%`);
      cond = `(${cond} OR cv.phone LIKE $${params.length})`;
    }
    // Busca também dentro das mensagens (a mais recente que bateu aparece na lista).
    if (q.length >= 3) {
      const hit = `(SELECT m.id, m.body FROM messages m WHERE m.conversation_id = cv.id AND m.deleted_at IS NULL AND lower(m.body) LIKE ${nameParam}
                     ORDER BY m.created_at DESC LIMIT 1)`;
      cond = `(${cond} OR EXISTS ${hit})`;
      hitSelect = `, (SELECT h.id FROM ${hit} h) AS hit_id, (SELECT h.body FROM ${hit} h) AS hit_body`;
    }
    where.push(cond);
  }
  params.push(CONVERSATIONS_PAGE, Math.max(0, opts.offset ?? 0));
  const select = hitSelect ? CONVERSATION_SELECT.replace('    FROM conversations cv', `${hitSelect}\n    FROM conversations cv`) : CONVERSATION_SELECT;
  const { rows } = await db.query<ConversationRow>(
    `${select} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY cv.pinned_at DESC NULLS LAST, cv.last_message_at DESC NULLS LAST, cv.created_at DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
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
  reaction_in: string | null;
  reaction_out: string | null;
  deleted_at: Date | null;
  automation: boolean;
  starred: boolean;
  pinned_at: Date | null;
  q_id: string | null;
  q_direction: 'in' | 'out' | null;
  q_type: MessageType | null;
  q_body: string | null;
  q_deleted_at: Date | null;
  edited_at: Date | null;
  sender_name: string | null;
  sender_phone: string | null;
  link_preview: { url: string; title: string; description: string } | null;
  gif: boolean;
  transcript: string | null;
  queued: boolean;
  forwarded: boolean;
  view_once: boolean;
  pin_until: Date | null;
  media_pending: boolean;
}

const MESSAGE_SELECT = `
  SELECT m.id, m.conversation_id, m.direction, m.type, m.body, m.status,
         u.id AS sent_by_id, u.name AS sent_by_name, m.via_phone, m.created_at, m.delivered_at,
         m.media_key, m.media_mime, m.media_name, m.reaction_in, m.reaction_out, m.deleted_at, m.automation, m.starred, m.pinned_at,
         m.edited_at, m.sender_name, m.sender_phone, m.link_preview, m.gif, m.transcript, m.queued,
         m.forwarded, m.view_once, m.pin_until, (m.media_ref IS NOT NULL AND m.media_key IS NULL) AS media_pending,
         q.id AS q_id, q.direction AS q_direction, q.type AS q_type, q.body AS q_body, q.deleted_at AS q_deleted_at
    FROM messages m
    LEFT JOIN users u ON u.id = m.sent_by
    LEFT JOIN messages q ON q.id = m.reply_to_id`;

const toMessage = (r: MessageRow): ChatMessage => ({
  id: r.id,
  conversationId: r.conversation_id,
  direction: r.direction,
  type: r.type,
  body: r.deleted_at ? '' : r.body,
  status: r.status,
  sentBy: r.sent_by_id ? { id: r.sent_by_id, name: r.sent_by_name ?? '' } : null,
  viaPhone: r.via_phone,
  createdAt: new Date(r.created_at).toISOString(),
  deliveredAt: r.delivered_at ? new Date(r.delivered_at).toISOString() : null,
  replyTo: r.q_id
    ? { id: r.q_id, direction: r.q_direction!, type: r.q_type!, body: r.q_deleted_at ? '' : (r.q_body ?? ''), deleted: r.q_deleted_at !== null }
    : null,
  reactions: { in: r.reaction_in, out: r.reaction_out },
  deleted: r.deleted_at !== null,
  automation: r.automation,
  starred: r.starred,
  // Fixada com prazo (24h, 7 ou 30 dias): depois do prazo, deixa de aparecer como fixada.
  pinned: r.pinned_at !== null && (r.pin_until === null || new Date(r.pin_until).getTime() > Date.now()),
  pinnedUntil: r.pin_until ? new Date(r.pin_until).toISOString() : null,
  media: r.media_key && !r.deleted_at ? { url: `/api/whatsapp/messages/${r.id}/media`, mime: r.media_mime ?? '', name: r.media_name } : null,
  editedAt: r.edited_at ? new Date(r.edited_at).toISOString() : null,
  sender: r.sender_name || r.sender_phone ? { name: r.sender_name, phone: r.sender_phone } : null,
  linkPreview: r.deleted_at ? null : r.link_preview,
  gif: r.gif,
  transcript: r.deleted_at ? null : r.transcript,
  queued: r.queued,
  forwarded: r.forwarded,
  viewOnce: r.view_once,
  mediaPending: r.media_pending && !r.deleted_at,
});

export async function listMessages(db: Db, conversationId: string, before: string | null, sinceId: string | null = null): Promise<ChatMessage[]> {
  // sinceId: tudo desde aquela mensagem (até "before"), para pular direto até um resultado da busca.
  const { rows } = await db.query<MessageRow>(
    `${MESSAGE_SELECT}
      WHERE m.conversation_id = $1 AND ($2::timestamptz IS NULL OR m.created_at < $2::timestamptz)
        AND ($3::uuid IS NULL OR m.created_at >= (SELECT s.created_at FROM messages s WHERE s.id = $3::uuid AND s.conversation_id = $1))
      ORDER BY m.created_at DESC, m.id DESC LIMIT ${sinceId ? 3000 : 50}`,
    [conversationId, before, sinceId],
  );
  return rows.map(toMessage).reverse();
}

/** Busca em todas as mensagens da conversa (não só nas que estão na tela); mais recentes primeiro. */
export async function searchMessages(db: Db, conversationId: string, q: string): Promise<ChatSearchHit[]> {
  const like = `%${q.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const { rows } = await db.query<{ id: string; body: string; created_at: Date; direction: 'in' | 'out' }>(
    `SELECT id, body, created_at, direction FROM messages
      WHERE conversation_id = $1 AND deleted_at IS NULL AND (lower(body) LIKE $2 OR lower(coalesce(transcript, '')) LIKE $2)
      ORDER BY created_at DESC LIMIT 200`,
    [conversationId, like],
  );
  return rows.map((r) => ({ id: r.id, body: r.body, createdAt: new Date(r.created_at).toISOString(), direction: r.direction }));
}

/** Abas do painel do contato: fotos e vídeos, documentos ou links da conversa (mais recentes primeiro). */
export async function listAttachments(db: Db, conversationId: string, kind: AttachmentKind, offset = 0): Promise<ChatAttachment[]> {
  const where =
    kind === 'midia'
      ? `m.media_key IS NOT NULL AND m.type IN ('imagem', 'video')`
      : kind === 'docs'
        ? `m.media_key IS NOT NULL AND m.type = 'documento'`
        : `m.body ~* 'https?://'`;
  const { rows } = await db.query<{ id: string; type: MessageType; direction: 'in' | 'out'; body: string; created_at: Date; media_key: string | null; media_mime: string | null; media_name: string | null }>(
    `SELECT m.id, m.type, m.direction, m.body, m.created_at, m.media_key, m.media_mime, m.media_name FROM messages m
      WHERE m.conversation_id = $1 AND m.deleted_at IS NULL AND ${where}
      ORDER BY m.created_at DESC, m.id DESC LIMIT 200 OFFSET $2`,
    [conversationId, offset],
  );
  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    direction: r.direction,
    body: r.body,
    createdAt: new Date(r.created_at).toISOString(),
    media: r.media_key ? { url: `/api/whatsapp/messages/${r.id}/media`, mime: r.media_mime ?? '', name: r.media_name } : null,
  }));
}

/** Última mensagem da conversa com id no WhatsApp (o celular pede para arquivar e marcar lida/não lida). */
export async function lastMessageRef(db: Db, conversationId: string): Promise<MessageRefRow | null> {
  const { rows } = await db.query<MessageRefRow>(
    `SELECT id, conversation_id, direction, status, reply_to_id, type, body, provider_message_id, provider_chat, created_at, deleted_at, media_key, provider_participant
       FROM messages WHERE conversation_id = $1 AND provider_message_id IS NOT NULL ORDER BY created_at DESC LIMIT 1`,
    [conversationId],
  );
  return rows[0] ?? null;
}

/** Mensagens fixadas no topo da conversa (até 3, a mais recente primeiro), mesmo as que não estão na tela. */
export async function listPinned(db: Db, conversationId: string): Promise<ChatMessage[]> {
  const { rows } = await db.query<MessageRow>(
    `${MESSAGE_SELECT}
      WHERE m.conversation_id = $1 AND m.pinned_at IS NOT NULL AND m.deleted_at IS NULL AND (m.pin_until IS NULL OR m.pin_until > now())
      ORDER BY m.pinned_at DESC LIMIT 3`,
    [conversationId],
  );
  return rows.map(toMessage);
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
    replyToId?: string | null;
    chat?: string | null;
    automation?: boolean;
    group?: { senderName: string | null; senderPhone: string | null; participant: string | null } | null;
    linkPreview?: { url: string; title: string; description: string } | null;
    gif?: boolean;
    forwarded?: boolean;
    viewOnce?: boolean;
    mediaRef?: string | null;
  },
): Promise<string | null> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO messages (conversation_id, direction, type, body, status, provider_message_id, sent_by, via_phone, created_at,
                           media_key, media_mime, media_name, reply_to_id, provider_chat, automation,
                           sender_name, sender_phone, provider_participant, link_preview, gif, forwarded, view_once, media_ref)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9::timestamptz, now()), $10, $11, $12, $13, $14, $15, $16, $17, $18, $19::jsonb, $20, $21, $22, $23)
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
      data.replyToId ?? null,
      data.chat ?? null,
      data.automation ?? false,
      data.group?.senderName ?? null,
      data.group?.senderPhone ?? null,
      data.group?.participant ?? null,
      data.linkPreview ? JSON.stringify(data.linkPreview) : null,
      data.gif ?? false,
      data.forwarded ?? false,
      data.viewOnce ?? false,
      data.mediaRef ?? null,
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
        status = CASE WHEN $3 THEN 'aberta' ELSE status END,
        archived_at = CASE WHEN $3 THEN NULL ELSE archived_at END
      WHERE id = $1`,
    [id, preview, incoming],
  );
}

export async function setMessageSent(
  db: Db,
  id: string,
  providerMessageId: string | null,
  status: MessageStatus,
  chat: string | null = null,
) {
  await db.query(
    `UPDATE messages SET provider_message_id = COALESCE($2, provider_message_id), status = $3,
        provider_chat = COALESCE($4, provider_chat) WHERE id = $1`,
    [id, providerMessageId, status, chat],
  );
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
/** Dados de uma mensagem para citar, reagir ou apagar no provedor. */
export interface MessageRefRow {
  id: string;
  conversation_id: string;
  direction: 'in' | 'out';
  status: MessageStatus;
  reply_to_id: string | null;
  type: MessageType;
  body: string;
  provider_message_id: string | null;
  provider_chat: string | null;
  created_at: Date;
  deleted_at: Date | null;
  media_key: string | null;
  provider_participant: string | null;
}

/** Mensagem como o provedor precisa para citar, reagir, apagar, fixar… */
export const toRef = (m: MessageRefRow): MessageRef => ({
  providerMessageId: m.provider_message_id!,
  fromMe: m.direction === 'out',
  chat: m.provider_chat,
  body: m.body || MESSAGE_TYPE_PLACEHOLDER[m.type] || '',
  participant: m.provider_participant,
});

export async function findMessageRef(db: Db, id: string): Promise<MessageRefRow | null> {
  const { rows } = await db.query<MessageRefRow>(
    `SELECT id, conversation_id, direction, status, reply_to_id, type, body, provider_message_id, provider_chat, created_at, deleted_at, media_key, provider_participant
       FROM messages WHERE id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

export async function findMessageByProviderId(db: Db, providerMessageId: string): Promise<MessageRefRow | null> {
  const { rows } = await db.query<MessageRefRow>(
    `SELECT id, conversation_id, direction, status, reply_to_id, type, body, provider_message_id, provider_chat, created_at, deleted_at, media_key, provider_participant
       FROM messages WHERE provider_message_id = $1`,
    [providerMessageId],
  );
  return rows[0] ?? null;
}

export async function setReaction(db: Db, id: string, side: 'in' | 'out', emoji: string | null) {
  await db.query(`UPDATE messages SET ${side === 'in' ? 'reaction_in' : 'reaction_out'} = $2 WHERE id = $1`, [id, emoji || null]);
}

/** Apagada para todos: some o texto e o arquivo (como no WhatsApp). */
export async function markDeleted(db: Db, id: string) {
  await db.query(
    `UPDATE messages SET deleted_at = COALESCE(deleted_at, now()), body = '', media_key = NULL, media_mime = NULL, media_name = NULL
      WHERE id = $1`,
    [id],
  );
}

export async function findConversationIdByPhone(db: Db, phone: string): Promise<string | null> {
  const { rows } = await db.query<{ id: string }>('SELECT id FROM conversations WHERE phone = $1', [phone]);
  return rows[0]?.id ?? null;
}

export async function setPinned(db: Db, id: string, pinned: boolean) {
  // Já fixada continua na mesma posição (o celular devolve a mesma mudança depois).
  await db.query('UPDATE conversations SET pinned_at = CASE WHEN $2 THEN COALESCE(pinned_at, now()) ELSE NULL END WHERE id = $1', [id, pinned]);
}

export async function findAvatar(db: Db, id: string) {
  const { rows } = await db.query<{ phone: string; avatar_key: string | null; avatar_checked_at: Date | null }>(
    'SELECT phone, avatar_key, avatar_checked_at FROM conversations WHERE id = $1',
    [id],
  );
  return rows[0] ?? null;
}

export async function setAvatar(db: Db, id: string, key: string | null) {
  await db.query('UPDATE conversations SET avatar_key = $2, avatar_checked_at = now() WHERE id = $1', [id, key]);
}

/** Aviso para a equipe na conversa ("pediu para remarcar"…); null apaga. */
export async function setAttention(db: Db, conversationId: string, text: string | null) {
  await db.query('UPDATE conversations SET attention = $2, attention_at = CASE WHEN $2::text IS NULL THEN NULL ELSE now() END WHERE id = $1', [
    conversationId,
    text,
  ]);
}
