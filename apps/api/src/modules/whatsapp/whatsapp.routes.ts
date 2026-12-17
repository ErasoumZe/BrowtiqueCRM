import { timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';
import {
  pinMessageSchema,
  assignSchema,
  reactSchema,
  sendContactSchema,
  sendMessageSchema,
  simulateIncomingSchema,
  startConversationSchema,
  type WhatsAppConnection,
  type WhatsAppStatus,
} from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../context';
import { AppError } from '../../http/errors';
import { detectImageType } from '../../storage/storage';
import { writeAudit } from '../audit/audit.repo';
import { requireAdmin, requireScreen } from '../auth/guards';
import { sendStoredFile } from './media';
import { readUpload, fieldValue } from './upload';
import { CONVERSATION_FILTERS, listConversations, listMessages } from './whatsapp.repo';
import {
  assign,
  getConversation,
  ingest,
  conversationAvatar,
  deleteForEveryone,
  discardFailedMessage,
  retryMessage,
  flushQueue,
  markRead,
  pinConversation,
  reactToMessage,
  readMessageMedia,
  sendMessage,
  sendUploadedMedia,
  recentStickers,
  sendContactCard,
  sendSticker,
  sendVoiceNote,
  setConversationStatus,
  startConversation,
  forwardMessage,
  pinMessage,
  starMessage,
} from './whatsapp.service';

const idParams = z.object({ id: z.uuid('Conversa inválida.') });
const listQuery = z.object({
  q: z.string().max(100).default(''),
  filter: z.enum(CONVERSATION_FILTERS).default('todas'),
  stageId: z.uuid().optional(),
  tagId: z.uuid().optional(),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});
const messagesQuery = z.object({ before: z.iso.datetime().optional(), since: z.uuid().optional() });
const statusBody = z.object({ status: z.enum(['aberta', 'encerrada']) });
const WEBHOOK_LIMIT = 10 * 1024 * 1024;

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function registerWhatsAppRoutes(app: FastifyInstance, ctx: Ctx): void {
  const { db, config, whatsapp, events, storage } = ctx;
  const checkSecret = (params: unknown) => {
    const { secret } = params as { secret: string };
    if (!config.whatsapp.webhookSecret || !sameSecret(secret, config.whatsapp.webhookSecret)) {
      throw new AppError(404, 'not_found', 'Rota não encontrada.');
    }
  };

  // Meta: verificação da URL do webhook (responde o "desafio").
  app.get('/api/whatsapp/webhook/:secret', async (req, reply) => {
    checkSecret(req.params);
    const challenge = whatsapp.verifyWebhook?.(req.query) ?? null;
    if (challenge === null) throw new AppError(403, 'forbidden', 'Token de verificação inválido.');
    return reply.type('text/plain').send(challenge);
  });

  // Webhook do provedor: sem sessão, protegido pelo segredo na URL (e, na Meta, pela assinatura).
  app.post(
    '/api/whatsapp/webhook/:secret',
    {
      bodyLimit: WEBHOOK_LIMIT,
      // Guarda o corpo cru: a assinatura da Meta é calculada sobre os bytes exatos.
      preParsing: async (req, _reply, payload) => {
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of payload) {
          size += (chunk as Buffer).length;
          if (size > WEBHOOK_LIMIT) throw new AppError(413, 'too_large', 'Corpo grande demais.');
          chunks.push(chunk as Buffer);
        }
        const raw = Buffer.concat(chunks);
        (req as typeof req & { rawBody?: Buffer }).rawBody = raw;
        return Readable.from([raw]);
      },
    },
    async (req) => {
      checkSecret(req.params);
      if (whatsapp.verifySignature) {
        const raw = (req as typeof req & { rawBody?: Buffer }).rawBody ?? Buffer.alloc(0);
        if (!whatsapp.verifySignature(raw, req.headers['x-hub-signature-256'])) {
          throw new AppError(401, 'unauthorized', 'Assinatura inválida.');
        }
      }
      const saved = await ingest(ctx, whatsapp.parseWebhook(req.body));
      return { ok: true, saved };
    },
  );

  // Conexão direta (QR Code): só a administradora vê e mexe.
  const liveOr404 = () => {
    if (!whatsapp.live) throw new AppError(404, 'not_found', 'Esta conexão não usa QR Code.');
    return whatsapp.live;
  };
  app.get('/api/whatsapp/connection', async (req): Promise<WhatsAppConnection> => {
    requireAdmin(req);
    return liveOr404().info();
  });
  app.post('/api/whatsapp/connection/start', async (req) => {
    const user = requireAdmin(req);
    const live = liveOr404();
    await live.connect();
    await writeAudit(db, { actorUserId: user.id, action: 'whatsapp.connect', details: {} });
    return live.info();
  });
  app.post('/api/whatsapp/connection/logout', async (req) => {
    const user = requireAdmin(req);
    const live = liveOr404();
    await live.logout();
    await writeAudit(db, { actorUserId: user.id, action: 'whatsapp.logout', details: {} });
    return live.info();
  });

  app.get('/api/whatsapp/status', async (req): Promise<WhatsAppStatus> => {
    requireScreen(req, 'whatsapp');
    return {
      provider: whatsapp.name,
      ...(await whatsapp.status()),
      features: {
        react: Boolean(whatsapp.react),
        deleteForEveryone: Boolean(whatsapp.deleteForEveryone),
        avatar: Boolean(whatsapp.profilePicture),
        presence: Boolean(whatsapp.watchPresence),
        edit: Boolean(whatsapp.editMessage),
        block: Boolean(whatsapp.setBlocked),
        poll: Boolean(whatsapp.sendChoice),
        ephemeral: Boolean(whatsapp.setEphemeral),
        transcribe: Boolean(ctx.ai?.transcribe),
        location: Boolean(whatsapp.sendLocation),
      },
    };
  });

  // Tempo real: Server-Sent Events. Ao desligar o servidor, as conexões abertas são encerradas.
  const streams = new Set<NodeJS.WritableStream & { end(): void }>();
  app.addHook('onClose', async () => {
    for (const s of streams) s.end();
  });

  // Conexão direta: liga junto com o servidor e desliga com ele.
  if (whatsapp.live) {
    const live = whatsapp.live;
    app.addHook('onReady', async () => {
      // Não espera conectar: na atualização, a versão nova precisa subir (e passar na verificação de saúde)
      // enquanto espera a antiga soltar o WhatsApp (ver instance-lock.ts).
      void live
        .start(
          async (inbound) => {
            await ingest(ctx, inbound);
          },
          () => {
            events.emit({ type: 'connection' });
            // Reconectou: manda o que ficou na fila enquanto estava desconectado.
            if (live.info().state === 'conectado') void flushQueue(ctx).catch((err) => app.log.error(`[whatsapp] fila: ${(err as Error).message}`));
          },
        )
        .catch((err) => app.log.error(`[whatsapp] ${(err as Error).message}`));
    });
    app.addHook('onClose', async () => {
      await live.stop();
    });
  }

  app.get('/api/whatsapp/events', async (req, reply) => {
    requireScreen(req, 'whatsapp');
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(': conectado\n\n');
    streams.add(res);
    const off = events.subscribe((e) => res.write(`data: ${JSON.stringify(e)}\n\n`));
    const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
    req.raw.on('close', () => {
      clearInterval(ping);
      off();
      streams.delete(res);
    });
  });

  app.get('/api/whatsapp/conversations', async (req) => {
    const user = requireScreen(req, 'whatsapp');
    const { q, filter, stageId, tagId, offset } = listQuery.parse(req.query);
    return listConversations(db, { q, filter, userId: user.id, stageId: stageId ?? null, tagId: tagId ?? null, offset });
  });

  app.post('/api/whatsapp/conversations', async (req, reply) => {
    requireScreen(req, 'whatsapp');
    const { phone } = startConversationSchema.parse(req.body);
    return reply.status(201).send(await startConversation(db, phone));
  });

  app.get('/api/whatsapp/conversations/:id', async (req) => {
    requireScreen(req, 'whatsapp');
    return getConversation(db, idParams.parse(req.params).id);
  });

  app.get('/api/whatsapp/conversations/:id/messages', async (req) => {
    requireScreen(req, 'whatsapp');
    const { id } = idParams.parse(req.params);
    await getConversation(db, id);
    const q = messagesQuery.parse(req.query);
    return listMessages(db, id, q.before ?? null, q.since ?? null);
  });

  app.post('/api/whatsapp/conversations/:id/messages', async (req, reply) => {
    const user = requireScreen(req, 'whatsapp');
    const { id } = idParams.parse(req.params);
    const { text, replyToId } = sendMessageSchema.parse(req.body);
    return reply.status(201).send(await sendMessage(ctx, user.id, id, text, replyToId));
  });

  // Arquivo anexado no campo de digitar (foto, vídeo, áudio, documento) com legenda opcional.
  app.post('/api/whatsapp/conversations/:id/media', async (req, reply) => {
    const user = requireScreen(req, 'whatsapp');
    const { id } = idParams.parse(req.params);
    const upload = await readUpload(req);
    const caption = z.string().trim().max(1000).parse(fieldValue(upload.fields, 'caption') ?? '');
    const replyToId = z.uuid().optional().parse(fieldValue(upload.fields, 'replyToId'));
    const gif = fieldValue(upload.fields, 'gif') === '1';
    const viewOnce = fieldValue(upload.fields, 'viewOnce') === '1';
    const round = fieldValue(upload.fields, 'round') === '1';
    return reply.status(201).send(await sendUploadedMedia(ctx, user.id, id, { ...upload, caption, replyToId, gif, viewOnce, round }));
  });

  // Figurinha: arquivo WebP novo (multipart) ou reenvio de uma recente ({ messageId }).
  app.post('/api/whatsapp/conversations/:id/sticker', async (req, reply) => {
    const user = requireScreen(req, 'whatsapp');
    const { id } = idParams.parse(req.params);
    const source = req.isMultipart()
      ? { data: (await readUpload(req)).data }
      : z.object({ messageId: z.uuid('Figurinha inválida.') }).parse(req.body);
    return reply.status(201).send(await sendSticker(ctx, user.id, id, source));
  });
  app.get('/api/whatsapp/stickers', async (req) => {
    requireScreen(req, 'whatsapp');
    return recentStickers(db);
  });

  // Cartão de contato.
  app.post('/api/whatsapp/conversations/:id/contact', async (req, reply) => {
    const user = requireScreen(req, 'whatsapp');
    const { id } = idParams.parse(req.params);
    return reply.status(201).send(await sendContactCard(ctx, user.id, id, sendContactSchema.parse(req.body)));
  });

  // Mensagem de voz gravada no navegador.
  app.post('/api/whatsapp/conversations/:id/voice', async (req, reply) => {
    const user = requireScreen(req, 'whatsapp');
    const { id } = idParams.parse(req.params);
    const upload = await readUpload(req);
    const seconds = z.coerce.number().int().min(0).max(3600).optional().parse(fieldValue(upload.fields, 'seconds'));
    const replyToId = z.uuid().optional().parse(fieldValue(upload.fields, 'replyToId'));
    return reply.status(201).send(await sendVoiceNote(ctx, user.id, id, { data: upload.data, seconds: seconds ?? null, replyToId }));
  });

  app.get('/api/whatsapp/messages/:id/media', async (req, reply) => {
    requireScreen(req, 'whatsapp');
    const { data, mime, name } = await readMessageMedia(db, storage, idParams.parse(req.params).id);
    return sendStoredFile(reply, data, mime, name);
  });

  // Reagir e apagar para todos, como no WhatsApp.
  app.post('/api/whatsapp/messages/:id/reaction', async (req) => {
    requireScreen(req, 'whatsapp');
    const { emoji } = reactSchema.parse(req.body);
    return reactToMessage(ctx, idParams.parse(req.params).id, emoji);
  });
  app.post('/api/whatsapp/messages/:id/delete', async (req) => {
    const user = requireScreen(req, 'whatsapp');
    return deleteForEveryone(ctx, user.id, idParams.parse(req.params).id);
  });

  // Mensagem que não saiu: tentar de novo ou descartar.
  app.post('/api/whatsapp/messages/:id/retry', async (req) => {
    const user = requireScreen(req, 'whatsapp');
    return retryMessage(ctx, user.id, idParams.parse(req.params).id);
  });
  app.post('/api/whatsapp/messages/:id/discard', async (req) => {
    const user = requireScreen(req, 'whatsapp');
    return discardFailedMessage(ctx, user.id, idParams.parse(req.params).id);
  });

  // Favoritar, fixar no topo e encaminhar, como no WhatsApp.
  app.post('/api/whatsapp/messages/:id/star', async (req) => {
    requireScreen(req, 'whatsapp');
    const { starred } = z.object({ starred: z.boolean() }).parse(req.body);
    return starMessage(ctx, idParams.parse(req.params).id, starred);
  });
  app.post('/api/whatsapp/messages/:id/pin', async (req) => {
    requireScreen(req, 'whatsapp');
    const { pinned, seconds } = pinMessageSchema.parse(req.body);
    return pinMessage(ctx, idParams.parse(req.params).id, pinned, seconds);
  });
  app.post('/api/whatsapp/messages/:id/forward', async (req) => {
    const user = requireScreen(req, 'whatsapp');
    const { conversationIds } = z
      .object({ conversationIds: z.array(z.uuid('Conversa inválida.')).min(1, 'Escolha para quem encaminhar.').max(10, 'No máximo 10 conversas.') })
      .parse(req.body);
    return forwardMessage(ctx, user.id, idParams.parse(req.params).id, conversationIds);
  });

  // Foto de perfil (404 quando a cliente não tem ou esconde: a tela mostra as iniciais).
  app.get('/api/whatsapp/conversations/:id/avatar', async (req, reply) => {
    requireScreen(req, 'whatsapp');
    const data = await conversationAvatar(ctx, idParams.parse(req.params).id);
    const type = data && detectImageType(data);
    if (!data || !type) return reply.status(404).send({ code: 'not_found', message: 'Sem foto.' });
    return reply.header('Content-Type', type).header('Cache-Control', 'private, max-age=3600').header('X-Content-Type-Options', 'nosniff').send(data);
  });

  app.post('/api/whatsapp/conversations/:id/pin', async (req) => {
    requireScreen(req, 'whatsapp');
    return pinConversation(ctx, idParams.parse(req.params).id, z.object({ pinned: z.boolean() }).parse(req.body).pinned);
  });

  // Conversa aberta na tela: passa a receber o "digitando…" da cliente.
  app.post('/api/whatsapp/conversations/:id/watch', async (req) => {
    requireScreen(req, 'whatsapp');
    const conversation = await getConversation(db, idParams.parse(req.params).id);
    await whatsapp.watchPresence?.(conversation.phone).catch(() => {});
    return { ok: true };
  });
  // A equipe está digitando: a cliente vê "digitando…".
  app.post('/api/whatsapp/conversations/:id/typing', async (req) => {
    requireScreen(req, 'whatsapp');
    const conversation = await getConversation(db, idParams.parse(req.params).id);
    const { typing } = z.object({ typing: z.boolean() }).parse(req.body);
    await whatsapp.setTyping?.(conversation.phone, typing).catch(() => {});
    return { ok: true };
  });

  app.post('/api/whatsapp/conversations/:id/read', async (req) => {
    requireScreen(req, 'whatsapp');
    return markRead(ctx, idParams.parse(req.params).id);
  });

  app.post('/api/whatsapp/conversations/:id/assign', async (req) => {
    const user = requireScreen(req, 'whatsapp');
    return assign(db, events, user.id, idParams.parse(req.params).id, assignSchema.parse(req.body).userId);
  });

  app.post('/api/whatsapp/conversations/:id/status', async (req) => {
    requireScreen(req, 'whatsapp');
    return setConversationStatus(db, events, idParams.parse(req.params).id, statusBody.parse(req.body).status);
  });

  // Só no simulador: a admin "recebe" uma mensagem para testar a caixa de entrada.
  app.post('/api/whatsapp/simulator/incoming', async (req, reply) => {
    requireAdmin(req);
    if (whatsapp.name !== 'simulador') throw new AppError(404, 'not_found', 'Rota não encontrada.');
    const input = simulateIncomingSchema.parse(req.body);
    await ingest(ctx, [
      {
        kind: 'message',
        phone: input.phone,
        contactName: input.name ?? null,
        providerMessageId: `sim-in-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        type: 'texto',
        text: input.text,
        fromMe: false,
        at: new Date(),
      },
    ]);
    return reply.status(201).send({ ok: true });
  });
}
