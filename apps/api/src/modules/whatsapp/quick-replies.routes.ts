import { quickReplyCategorySchema, quickReplySchema, quickReplySendSchema } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../context';
import { AppError } from '../../http/errors';
import { requireScreen } from '../auth/guards';
import { sendStoredFile, storeFile } from './media';
import {
  countUse,
  createCategory,
  createQuickReply,
  deleteCategory,
  deleteQuickReply,
  findMediaFile,
  getQuickReply,
  insertMediaFile,
  listCategories,
  listQuickReplies,
  renderQuickReply,
  cancelQuickReply,
  quickReplyProgress,
  sendQuickReply,
  updateCategory,
  updateQuickReply,
} from './quick-replies';
import { readUpload } from './upload';
import { getConversation } from './whatsapp.service';

const idParams = z.object({ id: z.uuid('Item inválido.') });
const useParams = z.object({ id: z.uuid('Conversa inválida.'), replyId: z.uuid('Resposta inválida.') });

/** Respostas rápidas e biblioteca de arquivos: quem tem a tela WhatsApp cria, edita e usa. */
export function registerQuickReplyRoutes(app: FastifyInstance, ctx: Ctx): void {
  const { db, storage } = ctx;

  app.get('/api/whatsapp/quick-replies', async (req) => {
    requireScreen(req, 'whatsapp');
    return listQuickReplies(db);
  });
  app.post('/api/whatsapp/quick-replies', async (req, reply) => {
    const user = requireScreen(req, 'whatsapp');
    return reply.status(201).send(await createQuickReply(db, user.id, quickReplySchema.parse(req.body)));
  });
  app.get('/api/whatsapp/quick-replies/:id', async (req) => {
    requireScreen(req, 'whatsapp');
    return getQuickReply(db, idParams.parse(req.params).id);
  });
  app.put('/api/whatsapp/quick-replies/:id', async (req) => {
    const user = requireScreen(req, 'whatsapp');
    return updateQuickReply(db, user.id, idParams.parse(req.params).id, quickReplySchema.parse(req.body));
  });
  app.delete('/api/whatsapp/quick-replies/:id', async (req) => {
    const user = requireScreen(req, 'whatsapp');
    await deleteQuickReply(db, user.id, idParams.parse(req.params).id);
    return { ok: true };
  });

  app.get('/api/whatsapp/quick-reply-categories', async (req) => {
    requireScreen(req, 'whatsapp');
    return listCategories(db);
  });
  app.post('/api/whatsapp/quick-reply-categories', async (req, reply) => {
    requireScreen(req, 'whatsapp');
    return reply.status(201).send(await createCategory(db, quickReplyCategorySchema.parse(req.body)));
  });
  app.put('/api/whatsapp/quick-reply-categories/:id', async (req) => {
    requireScreen(req, 'whatsapp');
    return updateCategory(db, idParams.parse(req.params).id, quickReplyCategorySchema.parse(req.body));
  });
  app.delete('/api/whatsapp/quick-reply-categories/:id', async (req) => {
    requireScreen(req, 'whatsapp');
    await deleteCategory(db, idParams.parse(req.params).id);
    return { ok: true };
  });

  // Biblioteca: arquivos usados nas respostas (tabela de preços, cuidados pós...).
  app.post('/api/whatsapp/media', async (req, reply) => {
    const user = requireScreen(req, 'whatsapp');
    const upload = await readUpload(req);
    const file = await storeFile(storage, 'whatsapp/media', upload.data, upload.mime, upload.name);
    return reply.status(201).send(await insertMediaFile(db, file, user.id));
  });
  app.get('/api/whatsapp/media/:id', async (req, reply) => {
    requireScreen(req, 'whatsapp');
    const file = await findMediaFile(db, idParams.parse(req.params).id);
    const data = file && (await storage.get(file.storage_key));
    if (!file || !data) throw new AppError(404, 'not_found', 'Arquivo não encontrado.');
    return sendStoredFile(reply, data, file.mime, file.file_name);
  });

  // Uso numa conversa.
  app.get('/api/whatsapp/conversations/:id/quick-replies/:replyId', async (req) => {
    const user = requireScreen(req, 'whatsapp');
    const { id, replyId } = useParams.parse(req.params);
    return renderQuickReply(db, user.id, id, replyId);
  });
  // "Editar e enviar": o texto sai pelo envio normal; aqui só conta o uso.
  app.post('/api/whatsapp/quick-replies/:id/used', async (req) => {
    requireScreen(req, 'whatsapp');
    const { id } = idParams.parse(req.params);
    await getQuickReply(db, id);
    await countUse(db, id);
    return { ok: true };
  });
  // Envia todas as partes em segundo plano; cada uma aparece na conversa pelo tempo real.
  app.post('/api/whatsapp/conversations/:id/quick-replies/:replyId/send', async (req, reply) => {
    const user = requireScreen(req, 'whatsapp');
    const { id, replyId } = useParams.parse(req.params);
    await getConversation(db, id);
    await getQuickReply(db, replyId);
    if (quickReplyProgress(id)) throw new AppError(409, 'busy', 'Já tem uma resposta rápida sendo enviada nesta conversa. Espere terminar ou cancele.');
    const edit = quickReplySendSchema.parse(req.body ?? {});
    const job = sendQuickReply(ctx, user.id, id, replyId, edit).catch((err) => req.log.error({ err }, 'falha ao enviar resposta rápida'));
    // Nos testes (sem pausa), espera terminar para o resultado já estar no banco.
    if (ctx.config.whatsapp.stepDelayMs === 0) await job;
    return reply.status(202).send({ ok: true });
  });
  // "Enviando 2/3" e "Cancelar envio".
  app.get('/api/whatsapp/conversations/:id/quick-replies-progress', async (req) => {
    requireScreen(req, 'whatsapp');
    return { progress: quickReplyProgress(z.object({ id: z.uuid() }).parse(req.params).id) };
  });
  app.post('/api/whatsapp/conversations/:id/quick-replies-cancel', async (req) => {
    requireScreen(req, 'whatsapp');
    return { cancelled: cancelQuickReply(z.object({ id: z.uuid() }).parse(req.params).id) };
  });
}
