import { timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';
import {
  assignSchema,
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
import { writeAudit } from '../audit/audit.repo';
import { requireAdmin, requireScreen } from '../auth/guards';
import { sendStoredFile } from './media';
import { readUpload, fieldValue } from './upload';
import { listConversations, listMessages } from './whatsapp.repo';
import {
  assign,
  getConversation,
  ingest,
  markRead,
  readMessageMedia,
  sendMessage,
  sendUploadedMedia,
  setConversationStatus,
  startConversation,
} from './whatsapp.service';

const idParams = z.object({ id: z.uuid('Conversa inválida.') });
const listQuery = z.object({
  q: z.string().max(100).default(''),
  filter: z.enum(['todas', 'nao_lidas', 'minhas']).default('todas'),
});
const messagesQuery = z.object({ before: z.iso.datetime().optional() });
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
    return { provider: whatsapp.name, ...(await whatsapp.status()) };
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
      await live.start(
        async (inbound) => {
          await ingest(ctx, inbound);
        },
        () => events.emit({ type: 'connection' }),
      );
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
    const { q, filter } = listQuery.parse(req.query);
    return listConversations(db, { q, filter, userId: user.id });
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
    return listMessages(db, id, messagesQuery.parse(req.query).before ?? null);
  });

  app.post('/api/whatsapp/conversations/:id/messages', async (req, reply) => {
    const user = requireScreen(req, 'whatsapp');
    const { id } = idParams.parse(req.params);
    const { text } = sendMessageSchema.parse(req.body);
    return reply.status(201).send(await sendMessage(ctx, user.id, id, text));
  });

  // Arquivo anexado no campo de digitar (foto, vídeo, áudio, documento) com legenda opcional.
  app.post('/api/whatsapp/conversations/:id/media', async (req, reply) => {
    const user = requireScreen(req, 'whatsapp');
    const { id } = idParams.parse(req.params);
    const upload = await readUpload(req);
    const caption = z.string().trim().max(1000).parse(fieldValue(upload.fields, 'caption') ?? '');
    return reply.status(201).send(await sendUploadedMedia(ctx, user.id, id, { ...upload, caption }));
  });

  app.get('/api/whatsapp/messages/:id/media', async (req, reply) => {
    requireScreen(req, 'whatsapp');
    const { data, mime, name } = await readMessageMedia(db, storage, idParams.parse(req.params).id);
    return sendStoredFile(reply, data, mime, name);
  });

  app.post('/api/whatsapp/conversations/:id/read', async (req) => {
    requireScreen(req, 'whatsapp');
    return markRead(db, events, idParams.parse(req.params).id);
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
