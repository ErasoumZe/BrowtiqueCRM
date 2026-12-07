import { timingSafeEqual } from 'node:crypto';
import {
  assignSchema,
  sendMessageSchema,
  simulateIncomingSchema,
  startConversationSchema,
  type WhatsAppStatus,
} from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../context';
import { AppError } from '../../http/errors';
import { requireAdmin, requireScreen } from '../auth/guards';
import { listConversations, listMessages } from './whatsapp.repo';
import {
  assign,
  getConversation,
  ingest,
  markRead,
  sendMessage,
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

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function registerWhatsAppRoutes(app: FastifyInstance, { db, config, whatsapp, events }: Ctx): void {
  // Webhook do provedor: sem sessão, protegido pelo segredo na URL.
  app.post('/api/whatsapp/webhook/:secret', { bodyLimit: 10 * 1024 * 1024 }, async (req) => {
    const { secret } = req.params as { secret: string };
    if (!config.whatsapp.webhookSecret || !sameSecret(secret, config.whatsapp.webhookSecret)) {
      throw new AppError(404, 'not_found', 'Rota não encontrada.');
    }
    const saved = await ingest(db, events, whatsapp.parseWebhook(req.body));
    return { ok: true, saved };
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
    return reply.status(201).send(await sendMessage(db, whatsapp, events, user.id, id, text));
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
    await ingest(db, events, [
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
