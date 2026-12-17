import { toVoiceNote } from './voice';
import { onNewConversation } from '../funnel/funnel.service';
import {
  contactBody,
  locationBody,
  withSignature,
  DELETE_WINDOW_HOURS,
  MESSAGE_TYPE_PLACEHOLDER,
  mediaKindFromMime,
  isMuted,
  type ChatMessage,
  type Conversation,
  type MediaKind,
  type MessageType,
} from '@browtique/shared';
import type { Ctx } from '../../context';
import { detectImageType, type Storage } from '../../storage/storage';
import { storeFile } from './media';
import { mediaInfo } from './baileys-format';
import type { Db } from '../../db/db';
import { emitEvent } from '../integrations/integrations.service';
import { AppError } from '../../http/errors';
import { writeAudit } from '../audit/audit.repo';
import type { EventHub } from './events';
import { ProviderError, type InboundEvent, type MessageRef, type SendOptions, type SendResult } from './provider';
import { runInboundHooks } from './hooks';
import { ingestSync, pushChatChange, setMessagePin } from './whatsapp.sync';
import { getDeskSettings } from '../desk/desk.settings';
import {
  advanceStatus,
  findAvatar,
  findConversation,
  findConversationIdByPhone,
  findMessage,
  findMessageByProviderId,
  findMessageMedia,
  findMessageRef,
  insertMessage,
  markDeleted,
  setAvatar,
  setMessageMedia,
  setMessageSent,
  setPinned,
  setAttention,
  setReaction,
  type MessageRefRow,
  toRef,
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

/** Processa eventos do provedor: mensagens (sem duplicar), mídia, status, reações, apagadas e "digitando…". */
export async function ingest(
  ctx: Ctx,
  inbound: InboundEvent[],
): Promise<number> {
  const { db, events, storage } = ctx;
  let saved = 0;
  // Conversas que receberam mensagens antigas (histórico): no fim, a última mensagem vira a prévia.
  const historyTouched = new Set<string>();
  for (const e of inbound) {
    if (e.kind === 'status') {
      const conversationId = await advanceStatus(db, e.providerMessageId, e.status);
      if (conversationId) events.emit({ type: 'message', conversationId });
      continue;
    }
    if (e.kind === 'reaction') {
      const target = await findMessageByProviderId(db, e.targetId);
      if (!target) continue;
      await setReaction(db, target.id, e.fromMe ? 'out' : 'in', e.emoji);
      events.emit({ type: 'message', conversationId: target.conversation_id });
      continue;
    }
    if (e.kind === 'revoke') {
      const target = await findMessageByProviderId(db, e.targetId);
      if (!target) continue;
      await markDeleted(db, target.id);
      await removeMessageFile(storage, target.media_key);
      events.emit({ type: 'message', conversationId: target.conversation_id });
      continue;
    }
    if (e.kind === 'edit') {
      const target = await findMessageByProviderId(db, e.targetId);
      if (!target || target.deleted_at) continue;
      await db.query('UPDATE messages SET body = $2, edited_at = now() WHERE id = $1', [target.id, e.text]);
      events.emit({ type: 'message', conversationId: target.conversation_id });
      continue;
    }
    if (e.kind === 'presence') {
      const conversationId = await findConversationIdByPhone(db, e.phone);
      if (conversationId)
        events.emit({
          type: 'presence',
          conversationId,
          typing: e.typing,
          ...(e.online !== undefined ? { online: e.online } : {}),
          ...(e.lastSeen !== undefined ? { lastSeen: e.lastSeen ? e.lastSeen.toISOString() : null } : {}),
        });
      continue;
    }
    // Fixar, arquivar, estrela, etiquetas… feitos no celular do studio.
    if (e.kind !== 'message') {
      await ingestSync(ctx, e);
      continue;
    }
    if (e.history) {
      // Histórico: só guarda (sem funil, sem aviso, sem robô). Arquivos antigos são baixados quando a equipe pedir.
      const conversationId = await upsertConversation(db, e.phone, e.fromMe && !e.group ? null : e.contactName);
      if (e.group) await db.query('UPDATE conversations SET is_group = true WHERE id = $1 AND NOT is_group', [conversationId]);
      const id = await insertMessage(db, {
        conversationId,
        direction: e.fromMe ? 'out' : 'in',
        type: e.type,
        body: e.text,
        status: 'lida',
        providerMessageId: e.providerMessageId,
        sentBy: null,
        viaPhone: e.fromMe,
        at: e.at,
        replyToId: null,
        chat: e.chat ?? null,
        group: e.group ?? null,
        forwarded: e.forwarded ?? false,
        viewOnce: e.viewOnce ?? false,
        mediaRef: e.mediaRef ?? null,
        gif: e.gif ?? false,
      });
      if (id) {
        saved++;
        historyTouched.add(conversationId);
      }
      continue;
    }
    const isGroup = Boolean(e.group);
    const existed = await findConversationIdByPhone(db, e.phone);
    const isNew = !e.fromMe && !existed;
    const conversationId = await upsertConversation(db, e.phone, e.fromMe || isGroup ? null : e.contactName);
    if (isGroup && !existed) {
      // Grupo novo: guarda o nome do grupo (o "contato" da conversa).
      const name = await ctx.whatsapp.groupName?.(e.phone).catch(() => null);
      await db.query('UPDATE conversations SET is_group = true, contact_name = COALESCE($2, contact_name) WHERE id = $1', [conversationId, name ?? null]);
    }
    // Funil: quem escreve pela primeira vez entra em "Novo contato" (grupo não é contato).
    if (isNew && !isGroup) await onNewConversation(db, e.phone, e.contactName).catch((err) => console.warn(`[funil] ${(err as Error).message}`));
    const quoted = e.quotedId ? await findMessageByProviderId(db, e.quotedId) : null;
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
      replyToId: quoted?.conversation_id === conversationId ? quoted.id : null,
      chat: e.chat ?? null,
      group: e.group ?? null,
      linkPreview: e.linkPreview ?? null,
      gif: e.gif ?? false,
      forwarded: e.forwarded ?? false,
      viewOnce: e.viewOnce ?? false,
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
    const shown = isGroup && e.group?.senderName ? `${e.group.senderName}: ${preview(e.type, e.text)}` : preview(e.type, e.text);
    await touchConversation(db, conversationId, shown, !e.fromMe);
    // Conversa silenciada: atualiza a tela, mas sem som nem aviso de mensagem nova.
    const conv = e.fromMe ? null : await findConversation(db, conversationId);
    const muted = conv ? isMuted(conv) : false;
    events.emit({
      type: 'message',
      conversationId,
      ...(e.fromMe || muted ? {} : { incoming: { name: (isGroup ? conv?.contactName : e.contactName) ?? e.phone, preview: shown } }),
    });
    if (isGroup) continue; // grupo: sem automações, robô ou integrações
    if (!e.fromMe) emitEvent(db, 'mensagem_recebida', { conversationId, phone: e.phone, name: e.contactName, type: e.type, text: e.text ?? '' });
    // Texto da cliente: automações podem reagir (ex.: "1" confirma o horário).
    if (!e.fromMe && e.type === 'texto' && e.text) await runInboundHooks(ctx, { conversationId, phone: e.phone, text: e.text });
  }
  if (historyTouched.size) {
    // A conversa fica na posição da mensagem mais recente que ela tem (antiga ou nova).
    await db.query(
      `UPDATE conversations cv SET last_message_at = last.created_at, last_message_preview = left(last.preview, 140)
         FROM (
           SELECT DISTINCT ON (m.conversation_id) m.conversation_id, m.created_at,
                  CASE WHEN m.body <> '' THEN m.body ELSE '[' || m.type || ']' END AS preview
             FROM messages m WHERE m.conversation_id = ANY($1::uuid[])
            ORDER BY m.conversation_id, m.created_at DESC
         ) last
        WHERE cv.id = last.conversation_id`,
      [[...historyTouched]],
    );
    for (const conversationId of historyTouched) events.emit({ type: 'message', conversationId });
  }
  return saved;
}

/** Só apaga arquivos das conversas; os da biblioteca de respostas rápidas continuam. */
async function removeMessageFile(storage: Storage, key: string | null) {
  if (key?.startsWith('whatsapp/msg/')) await storage.remove(key).catch(() => {});
}

export { toRef };

/** Mensagem citada: precisa ser da mesma conversa e ter id no provedor. */
async function quotedRef(db: Db, conversationId: string, replyToId: string | null | undefined) {
  if (!replyToId) return null;
  const m = await findMessageRef(db, replyToId);
  if (!m || m.conversation_id !== conversationId) throw new AppError(400, 'validation', 'Mensagem citada não encontrada.');
  return m;
}

/**
 * Grava a mensagem como "pendente", entrega pelo provedor e marca "enviada" ou "falhou".
 * Quem responde primeiro assume a conversa.
 */
async function deliverOut(
  { db, events }: SendCtx,
  /** null = enviada por automação (não "assume" a conversa por ninguém). */
  userId: string | null,
  conversation: Conversation,
  message: {
    type: MessageType;
    body: string;
    media?: { key: string; mime: string; name: string | null };
    replyTo?: MessageRefRow | null;
    gif?: boolean;
    forwarded?: boolean;
    viewOnce?: boolean;
  },
  send: (opts: SendOptions) => Promise<SendResult>,
): Promise<ChatMessage> {
  if (conversation.blocked) throw new AppError(400, 'validation', 'Este contato está bloqueado. Desbloqueie para mandar mensagem.');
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
    replyToId: message.replyTo?.id ?? null,
    automation: userId === null,
    gif: message.gif ?? false,
    forwarded: message.forwarded ?? false,
    viewOnce: message.viewOnce ?? false,
  }))!;
  try {
    const quoted = message.replyTo?.provider_message_id ? toRef(message.replyTo) : undefined;
    const result = await send({
      ...(quoted ? { quoted } : {}),
      ...(conversation.ephemeralSeconds ? { ephemeral: conversation.ephemeralSeconds } : {}),
      ...(message.forwarded ? { forwarded: true } : {}),
    });
    await setMessageSent(db, id, result.providerMessageId, 'enviada', result.chat ?? null);
    if (result.linkPreview) await db.query('UPDATE messages SET link_preview = $2::jsonb WHERE id = $1', [id, JSON.stringify(result.linkPreview)]);
  } catch (err) {
    console.warn(`[whatsapp] envio falhou: ${(err as Error).message}`);
    await setMessageSent(db, id, null, 'falhou');
    // WhatsApp desconectado: a mensagem entra na fila e sai sozinha quando reconectar.
    if (isDisconnected(err)) await db.query('UPDATE messages SET queued = true WHERE id = $1', [id]);
  }
  await touchConversation(db, conversation.id, preview(message.type, message.body), false);
  if (userId) {
    if (!conversation.assignedTo) {
      await updateConversation(db, conversation.id, { assignedUserId: userId });
      conversation.assignedTo = { id: userId, name: '' };
    }
    // Alguém da equipe respondeu: o aviso ("pediu para remarcar"...) some e o robô sai da conversa.
    if (conversation.attention) await setAttention(db, conversation.id, null);
    await db.query(`UPDATE bot_sessions SET state = 'fim', updated_at = now() WHERE conversation_id = $1 AND state <> 'fim'`, [conversation.id]);
  }
  events.emit({ type: 'message', conversationId: conversation.id });
  return (await findMessage(db, id))!;
}

/** O envio falhou porque o WhatsApp estava desconectado (e não por um erro da mensagem). */
const isDisconnected = (err: unknown) => err instanceof ProviderError && /desconectado/i.test(err.message);

/** Envia texto (opcionalmente respondendo uma mensagem). Se falhar, fica marcada como "falhou". */
export async function sendMessage(
  ctx: SendCtx,
  userId: string | null,
  conversationId: string,
  text: string,
  replyToId?: string | null,
): Promise<ChatMessage> {
  const conversation = await getConversation(ctx.db, conversationId);
  const replyTo = await quotedRef(ctx.db, conversationId, replyToId);
  // Assinatura automática (Multiatendimento): só nas mensagens escritas por alguém da equipe.
  if (userId && (await getDeskSettings(ctx.db)).signature) {
    const { rows } = await ctx.db.query<{ name: string }>('SELECT name FROM users WHERE id = $1', [userId]);
    if (rows[0]) text = withSignature(rows[0].name, text);
  }
  return deliverOut(ctx, userId, conversation, { type: 'texto', body: text, replyTo }, (opts) =>
    ctx.whatsapp.sendText(conversation.phone, text, opts),
  );
}

/**
 * Pergunta com opções para tocar (lembrete: "Sim, confirmo" / "Não, quero remarcar").
 * Se a conexão não tiver esse recurso, vai como texto com as opções numeradas.
 */
export async function sendChoice(ctx: SendCtx, conversationId: string, question: string, options: string[]): Promise<ChatMessage> {
  const conversation = await getConversation(ctx.db, conversationId);
  const choose = ctx.whatsapp.sendChoice?.bind(ctx.whatsapp);
  if (!choose) {
    const text = `${question}\n${options.map((o, i) => `${i + 1} - ${o}`).join('\n')}`;
    return sendMessage(ctx, null, conversationId, text);
  }
  const body = `📊 ${question}\n${options.map((o) => `○ ${o}`).join('\n')}`;
  return deliverOut(ctx, null, conversation, { type: 'texto', body }, () => choose(conversation.phone, question, options));
}

/** Envia um arquivo já guardado no armazenamento. */
export async function sendStoredMedia(
  ctx: SendCtx,
  userId: string | null,
  conversation: Conversation,
  file: {
    key: string;
    mime: string;
    name: string;
    caption: string;
    voice?: boolean;
    seconds?: number;
    kind?: MediaKind;
    viewOnce?: boolean;
    round?: boolean;
    gif?: boolean;
    forwarded?: boolean;
  },
  replyTo: MessageRefRow | null = null,
): Promise<ChatMessage> {
  const data = await ctx.storage.get(file.key);
  if (!data) throw new AppError(404, 'not_found', 'Arquivo não encontrado.');
  const kind = file.kind ?? mediaKindFromMime(file.mime);
  return deliverOut(
    ctx,
    userId,
    conversation,
    {
      type: kind,
      body: kind === 'audio' ? '' : file.caption,
      media: { key: file.key, mime: file.mime, name: file.name },
      replyTo,
      gif: kind === 'video' && file.gif,
      forwarded: file.forwarded,
      viewOnce: (kind === 'imagem' || kind === 'video') && file.viewOnce,
    },
    (opts) =>
      ctx.whatsapp.sendMedia(
        conversation.phone,
        {
          kind,
          data,
          mime: file.mime,
          fileName: file.name,
          caption: file.caption,
          voice: file.voice,
          seconds: file.seconds,
          viewOnce: file.viewOnce,
          round: file.round,
          gif: kind === 'video' && file.gif,
        },
        opts,
      ),
  );
}

/** Arquivo anexado no campo de digitar. */
export async function sendUploadedMedia(
  ctx: SendCtx,
  userId: string,
  conversationId: string,
  upload: {
    data: Buffer;
    mime: string | undefined;
    name: string | undefined;
    caption: string;
    replyToId?: string | null;
    gif?: boolean;
    /** Foto ou vídeo que some depois de aberto. */
    viewOnce?: boolean;
    /** Vídeo redondo (recado em vídeo, sem legenda). */
    round?: boolean;
  },
): Promise<ChatMessage> {
  const conversation = await getConversation(ctx.db, conversationId);
  const replyTo = await quotedRef(ctx.db, conversationId, upload.replyToId);
  const file = await storeFile(ctx.storage, `whatsapp/msg/${conversationId}`, upload.data, upload.mime, upload.name);
  const kind = mediaKindFromMime(file.mime);
  if (upload.round && kind !== 'video') throw new AppError(400, 'validation', 'Só vídeo pode ir como vídeo redondo.');
  if (upload.viewOnce && kind !== 'imagem' && kind !== 'video') throw new AppError(400, 'validation', 'Só foto ou vídeo pode ser de visualização única.');
  return sendStoredMedia(
    ctx,
    userId,
    conversation,
    { ...file, caption: upload.round ? '' : upload.caption, gif: upload.gif && !upload.round, viewOnce: upload.viewOnce && !upload.round, round: upload.round },
    replyTo,
  );
}

async function messageWithRef(db: Db, messageId: string) {
  const m = await findMessageRef(db, messageId);
  if (!m) throw new AppError(404, 'not_found', 'Mensagem não encontrada.');
  const conversation = await getConversation(db, m.conversation_id);
  return { m, conversation };
}

/** Reação do studio (emoji vazio remove), como no WhatsApp. */
export async function reactToMessage(ctx: SendCtx, messageId: string, emoji: string): Promise<ChatMessage> {
  const { db, whatsapp, events } = ctx;
  const { m, conversation } = await messageWithRef(db, messageId);
  if (!whatsapp.react) throw new AppError(400, 'unsupported', 'Esta conexão não permite reagir.');
  if (!m.provider_message_id || m.deleted_at) throw new AppError(400, 'validation', 'Não dá para reagir a esta mensagem.');
  await whatsapp.react(conversation.phone, toRef(m), emoji).catch((err) => {
    throw new AppError(502, 'provider', `O WhatsApp recusou a reação: ${(err as Error).message}`);
  });
  await setReaction(db, m.id, 'out', emoji);
  events.emit({ type: 'message', conversationId: m.conversation_id });
  return (await findMessage(db, m.id))!;
}

/** Apaga para todos uma mensagem do studio (até 48 h depois, como o WhatsApp). */
export async function deleteForEveryone(ctx: SendCtx, userId: string, messageId: string): Promise<ChatMessage> {
  const { db, whatsapp, events, storage } = ctx;
  const { m, conversation } = await messageWithRef(db, messageId);
  if (!whatsapp.deleteForEveryone) throw new AppError(400, 'unsupported', 'Esta conexão não permite apagar para todos.');
  if (m.direction !== 'out' || !m.provider_message_id || m.deleted_at) {
    throw new AppError(400, 'validation', 'Só dá para apagar mensagens enviadas pelo studio.');
  }
  if (Date.now() - new Date(m.created_at).getTime() > DELETE_WINDOW_HOURS * 3600_000) {
    throw new AppError(400, 'validation', `O WhatsApp só deixa apagar para todos até ${DELETE_WINDOW_HOURS} horas depois.`);
  }
  await whatsapp.deleteForEveryone(conversation.phone, toRef(m)).catch((err) => {
    throw new AppError(502, 'provider', `O WhatsApp não apagou: ${(err as Error).message}`);
  });
  await markDeleted(db, m.id);
  await removeMessageFile(storage, m.media_key);
  await writeAudit(db, { actorUserId: userId, action: 'whatsapp.message_deleted', target: m.id });
  events.emit({ type: 'message', conversationId: m.conversation_id });
  return (await findMessage(db, m.id))!;
}

const AVATAR_TTL_MS = 3 * 24 * 3600_000;

/** Foto de perfil da cliente, guardada e renovada a cada 3 dias. */
export async function conversationAvatar(ctx: SendCtx, conversationId: string): Promise<Buffer | null> {
  const { db, whatsapp, storage } = ctx;
  const row = await findAvatar(db, conversationId);
  if (!row) throw new AppError(404, 'not_found', 'Conversa não encontrada.');
  const fresh = row.avatar_checked_at && Date.now() - new Date(row.avatar_checked_at).getTime() < AVATAR_TTL_MS;
  if (!fresh && whatsapp.profilePicture) {
    const data = await whatsapp.profilePicture(row.phone);
    if (row.avatar_key) await storage.remove(row.avatar_key).catch(() => {});
    let key: string | null = null;
    if (data && detectImageType(data)) {
      key = `whatsapp/avatar/${conversationId}/${Date.now()}`;
      await storage.put(key, data, detectImageType(data)!);
    }
    await setAvatar(db, conversationId, key);
    return data && key ? data : null;
  }
  return row.avatar_key ? storage.get(row.avatar_key) : null;
}

/** Fixa a conversa no topo (no sistema e no celular do studio). */
export async function pinConversation(ctx: SendCtx, id: string, pinned: boolean) {
  await getConversation(ctx.db, id);
  await setPinned(ctx.db, id, pinned);
  await pushChatChange(ctx, id, { pin: pinned });
  ctx.events.emit({ type: 'conversation', conversationId: id });
  return getConversation(ctx.db, id);
}

/** Marcar como não lida: volta a aparecer com a bolinha (no sistema e no celular). */
export async function markUnread(ctx: SendCtx, id: string) {
  await getConversation(ctx.db, id);
  await ctx.db.query('UPDATE conversations SET unread_count = GREATEST(unread_count, 1) WHERE id = $1', [id]);
  await pushChatChange(ctx, id, { unread: true });
  ctx.events.emit({ type: 'conversation', conversationId: id });
  return { ok: true as const };
}

/** Figurinha: WebP (feita no navegador a partir de uma foto) ou reenvio de uma que já passou pela conversa. */
export async function sendSticker(
  ctx: SendCtx,
  userId: string,
  conversationId: string,
  source: { data: Buffer } | { messageId: string },
): Promise<ChatMessage> {
  const conversation = await getConversation(ctx.db, conversationId);
  let key: string;
  if ('data' in source) {
    if (detectImageType(source.data) !== 'image/webp') throw new AppError(400, 'validation', 'A figurinha precisa ser uma imagem WebP.');
    if (source.data.length > 500 * 1024) throw new AppError(400, 'too_large', 'Figurinha grande demais (máximo 500 KB).');
    key = `whatsapp/msg/${conversationId}/figurinha-${Date.now()}`;
    await ctx.storage.put(key, source.data, 'image/webp');
  } else {
    const media = await findMessageMedia(ctx.db, source.messageId);
    if (!media || media.media_mime !== 'image/webp') throw new AppError(404, 'not_found', 'Figurinha não encontrada.');
    key = media.media_key;
  }
  return sendStoredMedia(ctx, userId, conversation, { key, mime: 'image/webp', name: 'figurinha.webp', caption: '', kind: 'figurinha' });
}

/** Figurinhas que já passaram pelas conversas (as mais recentes primeiro, sem repetir o arquivo). */
export async function recentStickers(db: Db): Promise<{ messageId: string; url: string }[]> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT DISTINCT ON (media_key) id, created_at FROM messages
      WHERE type = 'figurinha' AND media_key IS NOT NULL AND deleted_at IS NULL
      ORDER BY media_key, created_at DESC`,
  );
  return rows.slice(0, 200).map((r) => ({ messageId: r.id, url: `/api/whatsapp/messages/${r.id}/media` }));
}

/** Cartão de contato (ex.: o número de outra profissional ou de uma cliente indicada). */
export async function sendContactCard(
  ctx: SendCtx,
  userId: string | null,
  conversationId: string,
  contact: { name: string; phone: string },
): Promise<ChatMessage> {
  const conversation = await getConversation(ctx.db, conversationId);
  const send = ctx.whatsapp.sendContact;
  if (!send) throw new AppError(400, 'unsupported', 'Esta conexão não envia cartão de contato.');
  return deliverOut(ctx, userId, conversation, { type: 'contato', body: contactBody(contact.name, contact.phone) }, (opts) =>
    send.call(ctx.whatsapp, conversation.phone, contact, opts),
  );
}

/** Mensagem de voz gravada no navegador (WebM vira Ogg/Opus, o formato de voz do WhatsApp). */
export async function sendVoiceNote(
  ctx: SendCtx,
  userId: string,
  conversationId: string,
  upload: { data: Buffer; seconds: number | null; replyToId?: string | null },
): Promise<ChatMessage> {
  const conversation = await getConversation(ctx.db, conversationId);
  const replyTo = await quotedRef(ctx.db, conversationId, upload.replyToId);
  let voice: { data: Buffer; seconds: number | null };
  try {
    voice = toVoiceNote(upload.data);
  } catch (err) {
    throw new AppError(400, 'validation', `Não deu para usar a gravação: ${(err as Error).message}`);
  }
  const key = `whatsapp/msg/${conversationId}/voz-${Date.now()}`;
  await ctx.storage.put(key, voice.data, 'audio/ogg');
  return sendStoredMedia(
    ctx,
    userId,
    conversation,
    { key, mime: 'audio/ogg', name: 'mensagem-de-voz.ogg', caption: '', voice: true, seconds: voice.seconds ?? upload.seconds ?? undefined },
    replyTo,
  );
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

export async function markRead(ctx: SendCtx, id: string): Promise<Conversation> {
  const { db, events } = ctx;
  const conversation = await getConversation(db, id);
  // Confirma a leitura no WhatsApp (a cliente vê os tiques azuis) das que estavam sem ler.
  if (conversation.unreadCount > 0 && ctx.whatsapp.markRead) {
    const { rows } = await db.query<MessageRefRow>(
      `SELECT id, conversation_id, direction, status, reply_to_id, type, body, provider_message_id, provider_chat, created_at, deleted_at, media_key, provider_participant
         FROM messages WHERE conversation_id = $1 AND direction = 'in' AND provider_message_id IS NOT NULL
        ORDER BY created_at DESC LIMIT $2`,
      [id, Math.min(conversation.unreadCount, 100)],
    );
    await ctx.whatsapp.markRead(conversation.phone, rows.map(toRef)).catch(() => {});
  }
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

/** Favorita (estrela) ou tira a estrela, no sistema e no celular do studio. A cliente não vê. */
export async function starMessage(ctx: SendCtx, messageId: string, starred: boolean): Promise<ChatMessage> {
  const { db, events } = ctx;
  const ref = await findMessageRef(db, messageId);
  if (!ref) throw new AppError(404, 'not_found', 'Mensagem não encontrada.');
  await db.query('UPDATE messages SET starred = $2 WHERE id = $1', [messageId, starred]);
  if (ref.provider_message_id && ctx.whatsapp.starMessage) {
    const c = await getConversation(db, ref.conversation_id);
    await ctx.whatsapp.starMessage(c.phone, toRef(ref), starred).catch((err) => console.warn(`[whatsapp] estrela não foi para o celular: ${(err as Error).message}`));
  }
  events.emit({ type: 'message', conversationId: ref.conversation_id });
  return (await findMessage(db, messageId))!;
}

/**
 * Fixa a mensagem no topo da conversa por 24 horas, 7 ou 30 dias (até 3 por conversa, como no WhatsApp)
 * ou desafixa. Vai para o WhatsApp: a cliente também vê fixada.
 */
export async function pinMessage(ctx: SendCtx, messageId: string, pinned: boolean, seconds = 604_800): Promise<ChatMessage> {
  const { db, events } = ctx;
  const ref = await findMessageRef(db, messageId);
  if (!ref || ref.deleted_at) throw new AppError(404, 'not_found', 'Mensagem não encontrada.');
  if (ref.provider_message_id && ctx.whatsapp.pinMessage) {
    const c = await getConversation(db, ref.conversation_id);
    await ctx.whatsapp.pinMessage(c.phone, toRef(ref), pinned ? seconds : 0).catch((err) => {
      // Sem conexão: fixa só no sistema (como antes); outro erro do WhatsApp aparece para a equipe.
      if (!isDisconnected(err)) throw new AppError(502, 'provider', `O WhatsApp não fixou: ${(err as Error).message}`);
    });
  }
  await setMessagePin(db, ref.id, ref.conversation_id, pinned ? seconds : 0);
  events.emit({ type: 'message', conversationId: ref.conversation_id });
  return (await findMessage(db, messageId))!;
}

/** Envia uma localização (pino no mapa): o endereço do studio, a localização atual ou um link colado. */
export async function sendLocation(
  ctx: SendCtx,
  userId: string,
  conversationId: string,
  loc: { lat: number; lng: number; name: string; address: string },
): Promise<ChatMessage> {
  const conversation = await getConversation(ctx.db, conversationId);
  const send = ctx.whatsapp.sendLocation;
  if (!send) throw new AppError(400, 'unsupported', 'Esta conexão não envia localização.');
  const label = [loc.name, loc.address].filter(Boolean).join(' · ');
  return deliverOut(ctx, userId, conversation, { type: 'localizacao', body: locationBody(loc.lat, loc.lng, label) }, (opts) =>
    send.call(ctx.whatsapp, conversation.phone, loc, opts),
  );
}

/** Mensagem antiga (histórico) com arquivo: baixa do WhatsApp agora e guarda, como as novas. */
export async function downloadPendingMedia(ctx: SendCtx, messageId: string): Promise<ChatMessage> {
  const { db, storage } = ctx;
  const { rows } = await db.query<{ conversation_id: string; media_ref: string | null; media_key: string | null; type: MessageType }>(
    'SELECT conversation_id, media_ref, media_key, type FROM messages WHERE id = $1 AND deleted_at IS NULL',
    [messageId],
  );
  const m = rows[0];
  if (!m) throw new AppError(404, 'not_found', 'Mensagem não encontrada.');
  if (m.media_key) return (await findMessage(db, messageId))!;
  if (!m.media_ref || !ctx.whatsapp.downloadStored) throw new AppError(400, 'validation', 'Esta mensagem não tem arquivo para baixar.');
  let data: Buffer;
  try {
    data = await ctx.whatsapp.downloadStored(m.media_ref);
  } catch (err) {
    throw new AppError(502, 'provider', isDisconnected(err) ? 'Conecte o WhatsApp para baixar o arquivo.' : `O WhatsApp não entregou o arquivo (pode ter sido apagado do celular): ${(err as Error).message}`);
  }
  // Tipo e nome do arquivo: estão no próprio "ref" (o mesmo formato da mensagem do WhatsApp).
  let info: { mime: string; fileName: string | null } | null = null;
  try {
    info = mediaInfo((JSON.parse(m.media_ref) as { message?: unknown }).message);
  } catch {
    /* ref de teste (só o arquivo) */
  }
  const file = await storeFile(storage, `whatsapp/msg/${m.conversation_id}`, data, info?.mime, info?.fileName ?? m.type);
  await setMessageMedia(db, messageId, { key: file.key, mime: file.mime, name: info?.fileName ?? null });
  await db.query('UPDATE messages SET media_ref = NULL WHERE id = $1', [messageId]);
  ctx.events.emit({ type: 'message', conversationId: m.conversation_id });
  return (await findMessage(db, messageId))!;
}

/** Mensagem do studio que não saiu (ex.: WhatsApp desconectado): reenviar ou descartar. */
async function failedMessage(db: Db, messageId: string) {
  const ref = await findMessageRef(db, messageId);
  if (!ref || ref.deleted_at) throw new AppError(404, 'not_found', 'Mensagem não encontrada.');
  if (ref.direction !== 'out' || ref.status !== 'falhou') throw new AppError(400, 'validation', 'Só dá para fazer isso com mensagem que não foi enviada.');
  return ref;
}

/**
 * Tenta enviar de novo uma mensagem que falhou, na mesma bolha (volta a "pendente" e fica "enviada" ou "falhou").
 * Texto vai igual (com a assinatura que já tinha); arquivo vai do armazenamento, com a mesma legenda e citação.
 */
export async function retryMessage(ctx: SendCtx, userId: string | null, messageId: string): Promise<ChatMessage> {
  const { db, events } = ctx;
  const ref = await failedMessage(db, messageId);
  const conversation = await getConversation(db, ref.conversation_id);
  const media = ref.media_key ? await findMessageMedia(db, ref.id) : null;
  if (!media && ref.type !== 'texto') throw new AppError(400, 'validation', 'Este tipo de mensagem não dá para reenviar. Mande de novo.');
  const data = media ? await ctx.storage.get(media.media_key) : null;
  if (media && !data) throw new AppError(404, 'not_found', 'O arquivo desta mensagem não está mais guardado. Mande de novo.');
  const replyTo = ref.reply_to_id ? await findMessageRef(db, ref.reply_to_id) : null;
  const opts = {
    ...(replyTo?.provider_message_id ? { quoted: toRef(replyTo) } : {}),
    ...(conversation.ephemeralSeconds ? { ephemeral: conversation.ephemeralSeconds } : {}),
  };
  if (conversation.blocked) throw new AppError(400, 'validation', 'Este contato está bloqueado. Desbloqueie para mandar mensagem.');

  await db.query(`UPDATE messages SET status = 'pendente', queued = false WHERE id = $1`, [ref.id]);
  events.emit({ type: 'message', conversationId: conversation.id });
  try {
    const result =
      media && data
        ? await ctx.whatsapp.sendMedia(
            conversation.phone,
            {
              kind: ref.type as MediaKind,
              data,
              mime: media.media_mime,
              fileName: media.media_name ?? 'arquivo',
              caption: ref.body,
              voice: ref.type === 'audio' && /opus/i.test(media.media_mime),
            },
            opts,
          )
        : await ctx.whatsapp.sendText(conversation.phone, ref.body, opts);
    await setMessageSent(db, ref.id, result.providerMessageId, 'enviada', result.chat ?? null);
    if ('linkPreview' in result && result.linkPreview)
      await db.query('UPDATE messages SET link_preview = $2::jsonb WHERE id = $1', [ref.id, JSON.stringify(result.linkPreview)]);
  } catch (err) {
    console.warn(`[whatsapp] reenvio falhou: ${(err as Error).message}`);
    await setMessageSent(db, ref.id, null, 'falhou');
    if (isDisconnected(err)) await db.query('UPDATE messages SET queued = true WHERE id = $1', [ref.id]);
  }
  if (userId) await writeAudit(db, { actorUserId: userId, action: 'whatsapp.message_retried', target: ref.id });
  events.emit({ type: 'message', conversationId: conversation.id });
  return (await findMessage(db, ref.id))!;
}

let flushing = false;
/**
 * WhatsApp reconectou: manda, em ordem, as mensagens que ficaram na fila (das últimas 24 horas).
 * As mais antigas saem da fila e continuam "não enviadas" (a equipe decide se manda).
 */
export async function flushQueue(ctx: SendCtx): Promise<number> {
  if (flushing) return 0;
  flushing = true;
  try {
    await ctx.db.query(`UPDATE messages SET queued = false WHERE queued AND created_at < now() - interval '24 hours'`);
    const { rows } = await ctx.db.query<{ id: string }>('SELECT id FROM messages WHERE queued ORDER BY created_at');
    let sent = 0;
    for (const r of rows) {
      const m = await retryMessage(ctx, null, r.id).catch(() => null);
      if (m?.status === 'enviada') sent++;
      else if (m?.queued) break; // caiu de novo: espera a próxima reconexão
    }
    if (rows.length) console.warn(`[whatsapp] fila: ${sent} de ${rows.length} mensagem(ns) enviadas ao reconectar`);
    return sent;
  } finally {
    flushing = false;
  }
}

/** Descarta a mensagem que não saiu (some da conversa; a cliente nunca a recebeu). */
export async function discardFailedMessage(ctx: SendCtx, userId: string, messageId: string): Promise<{ ok: true }> {
  const ref = await failedMessage(ctx.db, messageId);
  await ctx.db.query('DELETE FROM messages WHERE id = $1', [ref.id]);
  if (ref.media_key) await ctx.storage.remove?.(ref.media_key).catch(() => {});
  await writeAudit(ctx.db, { actorUserId: userId, action: 'whatsapp.message_discarded', target: ref.id });
  ctx.events.emit({ type: 'message', conversationId: ref.conversation_id });
  return { ok: true };
}

/** Tipos que dá para encaminhar: texto e arquivos (foto, vídeo, áudio, documento). */
const FORWARDABLE: MessageType[] = ['texto', 'imagem', 'video', 'audio', 'documento'];

/** Encaminha a mensagem para outras conversas (texto ou o mesmo arquivo, com a legenda). */
export async function forwardMessage(ctx: SendCtx, userId: string, messageId: string, conversationIds: string[]): Promise<{ sent: number }> {
  const ref = await findMessageRef(ctx.db, messageId);
  if (!ref || ref.deleted_at) throw new AppError(404, 'not_found', 'Mensagem não encontrada.');
  if (!FORWARDABLE.includes(ref.type)) throw new AppError(400, 'validation', 'Este tipo de mensagem não pode ser encaminhado.');
  const media = ref.media_key ? await findMessageMedia(ctx.db, ref.id) : null;
  let sent = 0;
  for (const id of [...new Set(conversationIds)]) {
    const conversation = await getConversation(ctx.db, id);
    if (media) {
      await sendStoredMedia(ctx, userId, conversation, {
        key: media.media_key,
        mime: media.media_mime,
        name: media.media_name ?? 'arquivo',
        caption: ref.body,
        kind: ref.type === 'texto' ? undefined : (ref.type as MediaKind),
        forwarded: true,
      });
    } else {
      // Encaminhada vai igual à original (sem assinatura) e com o selo "Encaminhada".
      await deliverOut(ctx, userId, conversation, { type: 'texto', body: ref.body, forwarded: true }, (opts) =>
        ctx.whatsapp.sendText(conversation.phone, ref.body, opts),
      );
    }
    sent++;
  }
  await writeAudit(ctx.db, { actorUserId: userId, action: 'whatsapp.message_forwarded', target: messageId, details: { to: conversationIds.length } });
  return { sent };
}
