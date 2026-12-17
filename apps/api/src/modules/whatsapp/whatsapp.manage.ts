import {
  bulkSchema,
  editMessageSchema,
  EDIT_WINDOW_MINUTES,
  ATTACHMENT_KINDS,
  ephemeralSchema,
  locationSchema,
  muteSchema,
  pollSchema,
  type ChatMessage,
  type Conversation,
} from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../context';
import { AppError } from '../../http/errors';
import { writeAudit } from '../audit/audit.repo';
import { requireAdmin, requireScreen } from '../auth/guards';
import { findMessage, findMessageMedia, findMessageRef, listAttachments, listPinned, searchMessages } from './whatsapp.repo';
import { downloadPendingMedia, getConversation, sendChoice, sendLocation, toRef } from './whatsapp.service';
import { muteUntilFor, pushChatChange } from './whatsapp.sync';

/**
 * Funções do WhatsApp Web que faltavam (comparativo de 17/12/2026):
 * conversa — arquivar, silenciar, bloquear, apagar, limpar e mensagens temporárias;
 * mensagem — editar, apagar para mim (uma ou várias), enquete e transcrição de áudio.
 */

type SendCtx = Pick<Ctx, 'db' | 'events' | 'storage' | 'whatsapp'> & Partial<Pick<Ctx, 'ai'>>;

const changed = async (ctx: SendCtx, id: string): Promise<Conversation> => {
  ctx.events.emit({ type: 'conversation', conversationId: id });
  return getConversation(ctx.db, id);
};

// ---------------- Conversa ----------------

/** Arquiva (sai da lista principal; volta sozinha quando a cliente manda mensagem) ou desarquiva. */
export async function archiveConversation(ctx: SendCtx, id: string, archived: boolean) {
  await getConversation(ctx.db, id);
  await ctx.db.query('UPDATE conversations SET archived_at = CASE WHEN $2 THEN now() ELSE NULL END WHERE id = $1', [id, archived]);
  await pushChatChange(ctx, id, { archive: archived });
  return changed(ctx, id);
}

/** Silencia por X horas (-1 = sempre; 0 = tira o silêncio): sem som nem aviso de mensagem nova. */
export async function muteConversation(ctx: SendCtx, id: string, hours: number) {
  await getConversation(ctx.db, id);
  await ctx.db.query(
    `UPDATE conversations SET muted_until = CASE WHEN $2 = 0 THEN NULL WHEN $2 < 0 THEN 'infinity'::timestamptz ELSE now() + make_interval(hours => $2) END
      WHERE id = $1`,
    [id, hours],
  );
  await pushChatChange(ctx, id, { muteUntil: muteUntilFor(hours) });
  return changed(ctx, id);
}

/** Bloqueia ou desbloqueia o contato no WhatsApp (ela não consegue mais mandar mensagem). */
export async function blockConversation(ctx: SendCtx, userId: string, id: string, blocked: boolean) {
  const c = await getConversation(ctx.db, id);
  if (c.isGroup) throw new AppError(400, 'validation', 'Grupo não pode ser bloqueado. Saia do grupo pelo celular.');
  if (!ctx.whatsapp.setBlocked) throw new AppError(400, 'unsupported', 'Esta conexão não bloqueia contatos.');
  await ctx.whatsapp.setBlocked(c.phone, blocked);
  await ctx.db.query('UPDATE conversations SET blocked_at = CASE WHEN $2 THEN now() ELSE NULL END WHERE id = $1', [id, blocked]);
  await writeAudit(ctx.db, { actorUserId: userId, action: blocked ? 'whatsapp.blocked' : 'whatsapp.unblocked', target: id });
  return changed(ctx, id);
}

/** Apaga os arquivos das mensagens (fotos, áudios...) guardados no sistema. */
async function removeFiles(ctx: SendCtx, conversationId: string, onlyIds?: string[]) {
  const { rows } = await ctx.db.query<{ media_key: string }>(
    `SELECT media_key FROM messages WHERE conversation_id = $1 AND media_key LIKE 'whatsapp/msg/%' AND ($2::uuid[] IS NULL OR id = ANY($2::uuid[]))`,
    [conversationId, onlyIds ?? null],
  );
  for (const r of rows) await ctx.storage.remove(r.media_key).catch(() => {});
}

/** Limpa a conversa: apaga as mensagens no sistema e mantém o contato (só a administradora). */
export async function clearConversation(ctx: SendCtx, userId: string, id: string) {
  await getConversation(ctx.db, id);
  await removeFiles(ctx, id);
  await ctx.db.query('DELETE FROM messages WHERE conversation_id = $1', [id]);
  await ctx.db.query(`UPDATE conversations SET last_message_preview = '', unread_count = 0 WHERE id = $1`, [id]);
  await writeAudit(ctx.db, { actorUserId: userId, action: 'whatsapp.conversation_cleared', target: id });
  return changed(ctx, id);
}

/** Apaga a conversa inteira do sistema (contato, mensagens, notas e etiquetas). Não apaga do celular. */
export async function deleteConversation(ctx: SendCtx, userId: string, id: string): Promise<{ ok: true }> {
  const c = await getConversation(ctx.db, id);
  await removeFiles(ctx, id);
  await ctx.db.query('DELETE FROM conversations WHERE id = $1', [id]);
  await writeAudit(ctx.db, { actorUserId: userId, action: 'whatsapp.conversation_deleted', target: id, details: { phone: c.phone } });
  ctx.events.emit({ type: 'conversation', conversationId: id });
  return { ok: true };
}

/** Liga (24h, 7 ou 90 dias) ou desliga as mensagens temporárias da conversa. */
export async function setEphemeral(ctx: SendCtx, userId: string, id: string, seconds: number) {
  const c = await getConversation(ctx.db, id);
  if (!ctx.whatsapp.setEphemeral) throw new AppError(400, 'unsupported', 'Esta conexão não tem mensagens temporárias.');
  await ctx.whatsapp.setEphemeral(c.phone, seconds);
  await ctx.db.query('UPDATE conversations SET ephemeral_seconds = $2 WHERE id = $1', [id, seconds || null]);
  await writeAudit(ctx.db, { actorUserId: userId, action: 'whatsapp.ephemeral', target: id, details: { seconds } });
  return changed(ctx, id);
}

// ---------------- Mensagem ----------------

/** Edita uma mensagem de texto (ou a legenda) do studio, até 15 minutos depois de enviada. */
export async function editMessage(ctx: SendCtx, userId: string, messageId: string, text: string): Promise<ChatMessage> {
  const ref = await findMessageRef(ctx.db, messageId);
  if (!ref || ref.deleted_at) throw new AppError(404, 'not_found', 'Mensagem não encontrada.');
  if (ref.direction !== 'out' || !ref.provider_message_id) throw new AppError(400, 'validation', 'Só dá para editar mensagem enviada pelo studio.');
  if (!['texto', 'imagem', 'video'].includes(ref.type)) throw new AppError(400, 'validation', 'Só dá para editar texto ou legenda.');
  if (Date.now() - new Date(ref.created_at).getTime() > EDIT_WINDOW_MINUTES * 60_000)
    throw new AppError(400, 'validation', `Só dá para editar até ${EDIT_WINDOW_MINUTES} minutos depois de enviar.`);
  if (!ctx.whatsapp.editMessage) throw new AppError(400, 'unsupported', 'Esta conexão não edita mensagens.');
  const c = await getConversation(ctx.db, ref.conversation_id);
  await ctx.whatsapp.editMessage(c.phone, toRef(ref), text);
  await ctx.db.query('UPDATE messages SET body = $2, edited_at = now() WHERE id = $1', [ref.id, text]);
  await writeAudit(ctx.db, { actorUserId: userId, action: 'whatsapp.message_edited', target: ref.id });
  ctx.events.emit({ type: 'message', conversationId: ref.conversation_id });
  return (await findMessage(ctx.db, ref.id))!;
}

/** Apaga para mim: some do sistema (e do celular do studio, quando a conexão permite). A cliente continua vendo. */
export async function deleteForMe(ctx: SendCtx, userId: string, messageIds: string[]): Promise<{ deleted: number }> {
  let deleted = 0;
  const touched = new Set<string>();
  for (const id of [...new Set(messageIds)]) {
    const ref = await findMessageRef(ctx.db, id);
    if (!ref) continue;
    if (ref.provider_message_id && ctx.whatsapp.deleteForMe) {
      const c = await getConversation(ctx.db, ref.conversation_id);
      await ctx.whatsapp.deleteForMe(c.phone, toRef(ref), new Date(ref.created_at)).catch(() => {});
    }
    await removeFiles(ctx, ref.conversation_id, [ref.id]);
    // Citações que apontavam para ela passam a não ter mais a original.
    await ctx.db.query('UPDATE messages SET reply_to_id = NULL WHERE reply_to_id = $1', [ref.id]);
    await ctx.db.query('DELETE FROM messages WHERE id = $1', [ref.id]);
    touched.add(ref.conversation_id);
    deleted++;
  }
  await writeAudit(ctx.db, { actorUserId: userId, action: 'whatsapp.deleted_for_me', details: { count: deleted } });
  for (const id of touched) ctx.events.emit({ type: 'message', conversationId: id });
  return { deleted };
}

/** Enquete feita pela atendente (os votos voltam como mensagem com a opção escolhida). */
export async function sendPoll(ctx: SendCtx, userId: string, conversationId: string, question: string, options: string[]): Promise<ChatMessage> {
  if (!ctx.whatsapp.sendChoice) throw new AppError(400, 'unsupported', 'Esta conexão não envia enquetes.');
  const m = await sendChoice(ctx, conversationId, question, options);
  await ctx.db.query('UPDATE messages SET sent_by = $2, automation = false WHERE id = $1', [m.id, userId]);
  return (await findMessage(ctx.db, m.id))!;
}

/** Transcreve um áudio com a IA (a atendente pede; o áudio vai para a IA só nessa hora). */
export async function transcribeMessage(ctx: SendCtx, userId: string, messageId: string): Promise<ChatMessage> {
  const ref = await findMessageRef(ctx.db, messageId);
  if (!ref || ref.deleted_at || ref.type !== 'audio') throw new AppError(404, 'not_found', 'Áudio não encontrado.');
  if (!ctx.ai?.transcribe) throw new AppError(503, 'ai_off', 'A IA não está configurada para transcrever áudios.');
  const media = await findMessageMedia(ctx.db, ref.id);
  const data = media && (await ctx.storage.get(media.media_key));
  if (!media || !data) throw new AppError(404, 'not_found', 'O arquivo do áudio não está guardado.');
  if (data.length > 15 * 1024 * 1024) throw new AppError(400, 'too_large', 'Áudio grande demais para transcrever.');
  const text = (await ctx.ai.transcribe(data, media.media_mime)).trim();
  await ctx.db.query('UPDATE messages SET transcript = $2 WHERE id = $1', [ref.id, text || '(sem fala)']);
  await writeAudit(ctx.db, { actorUserId: userId, action: 'whatsapp.transcribed', target: ref.id });
  ctx.events.emit({ type: 'message', conversationId: ref.conversation_id });
  return (await findMessage(ctx.db, ref.id))!;
}

// ---------------- Rotas ----------------

const idParams = z.object({ id: z.uuid('Inválido.') });
const flag = (name: string) => z.object({ [name]: z.boolean() });

export function registerWhatsAppManageRoutes(app: FastifyInstance, ctx: Ctx): void {
  const id = (req: { params: unknown }) => idParams.parse(req.params).id;

  app.post('/api/whatsapp/conversations/:id/archive', async (req) => {
    requireScreen(req, 'whatsapp');
    return archiveConversation(ctx, id(req), (flag('archived').parse(req.body) as { archived: boolean }).archived);
  });
  app.post('/api/whatsapp/conversations/:id/mute', async (req) => {
    requireScreen(req, 'whatsapp');
    return muteConversation(ctx, id(req), muteSchema.parse(req.body).hours);
  });
  app.post('/api/whatsapp/conversations/:id/block', async (req) => {
    const user = requireScreen(req, 'whatsapp');
    return blockConversation(ctx, user.id, id(req), (flag('blocked').parse(req.body) as { blocked: boolean }).blocked);
  });
  app.post('/api/whatsapp/conversations/:id/ephemeral', async (req) => {
    const user = requireScreen(req, 'whatsapp');
    return setEphemeral(ctx, user.id, id(req), ephemeralSchema.parse(req.body).seconds);
  });
  // Apagar e limpar mexem no histórico de todo mundo: só a administradora.
  app.post('/api/whatsapp/conversations/:id/clear', async (req) => {
    const user = requireAdmin(req);
    return clearConversation(ctx, user.id, id(req));
  });
  app.delete('/api/whatsapp/conversations/:id', async (req) => {
    const user = requireAdmin(req);
    return deleteConversation(ctx, user.id, id(req));
  });
  app.post('/api/whatsapp/conversations/:id/poll', async (req, reply) => {
    const user = requireScreen(req, 'whatsapp');
    const { question, options } = pollSchema.parse(req.body);
    return reply.status(201).send(await sendPoll(ctx, user.id, id(req), question, options));
  });

  app.post('/api/whatsapp/messages/:id/edit', async (req) => {
    const user = requireScreen(req, 'whatsapp');
    return editMessage(ctx, user.id, id(req), editMessageSchema.parse(req.body).text);
  });
  app.post('/api/whatsapp/messages/delete-for-me', async (req) => {
    const user = requireScreen(req, 'whatsapp');
    return deleteForMe(ctx, user.id, bulkSchema.parse(req.body).messageIds);
  });
  app.post('/api/whatsapp/messages/:id/transcribe', async (req) => {
    const user = requireScreen(req, 'whatsapp');
    return transcribeMessage(ctx, user.id, id(req));
  });

  // Parecidos do comparativo: localização, busca em toda a conversa, abas de mídia e arquivo do histórico.
  app.post('/api/whatsapp/conversations/:id/location', async (req, reply) => {
    const user = requireScreen(req, 'whatsapp');
    return reply.status(201).send(await sendLocation(ctx, user.id, id(req), locationSchema.parse(req.body)));
  });
  app.get('/api/whatsapp/conversations/:id/search', async (req) => {
    requireScreen(req, 'whatsapp');
    const { q } = z.object({ q: z.string().trim().min(2, 'Digite pelo menos 2 letras.').max(100) }).parse(req.query);
    await getConversation(ctx.db, id(req));
    return searchMessages(ctx.db, id(req), q);
  });
  app.get('/api/whatsapp/conversations/:id/attachments', async (req) => {
    requireScreen(req, 'whatsapp');
    const { kind, offset } = z.object({ kind: z.enum(ATTACHMENT_KINDS), offset: z.coerce.number().int().min(0).max(100_000).default(0) }).parse(req.query);
    await getConversation(ctx.db, id(req));
    return listAttachments(ctx.db, id(req), kind, offset);
  });
  app.get('/api/whatsapp/conversations/:id/pinned', async (req) => {
    requireScreen(req, 'whatsapp');
    await getConversation(ctx.db, id(req));
    return listPinned(ctx.db, id(req));
  });
  app.post('/api/whatsapp/messages/:id/download', async (req) => {
    requireScreen(req, 'whatsapp');
    return downloadPendingMedia(ctx, id(req));
  });
}
