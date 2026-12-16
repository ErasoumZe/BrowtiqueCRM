import { aftercareRuleSchema, automationSettingsSchema, fillTemplate, followUpRuleSchema, scheduleMessageSchema } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../context';
import { AppError } from '../../http/errors';
import { requireAdmin, requireAuth, requireScreen } from '../auth/guards';
import { onInboundText } from '../whatsapp/hooks';
import { setAttention } from '../whatsapp/whatsapp.repo';
import {
  cancelQueued,
  deleteRule,
  enqueue,
  getSettings,
  appointmentMessages,
  handleInbound,
  listAftercare,
  listFollowUps,
  listQueue,
  plan,
  saveAftercare,
  saveFollowUp,
  saveSettings,
  scheduleMessage,
  sendNext,
} from './automations.service';

const idParams = z.object({ id: z.uuid('Item inválido.') });

export function registerAutomationRoutes(app: FastifyInstance, ctx: Ctx): void {
  const { db, config, events } = ctx;

  // Mensagens prontas do horário (botão WhatsApp na agenda).
  app.get('/api/appointments/:id/messages', async (req) => {
    const me = requireScreen(req, 'agenda');
    return appointmentMessages(db, idParams.parse(req.params).id, me.id);
  });

  // Mensagem de aniversário pronta para a equipe mandar à mão (Clientes › Aniversariantes › ficha).
  // Usa o texto de Automações › Aniversário, mesmo com o envio automático desligado.
  app.get('/api/clients/:id/birthday-message', async (req) => {
    requireScreen(req, 'whatsapp');
    const { id } = idParams.parse(req.params);
    const { rows } = await db.query<{ name: string; phone: string }>(
      'SELECT name, phone FROM clients WHERE id = $1 AND anonymized_at IS NULL',
      [id],
    );
    const client = rows[0];
    if (!client) throw new AppError(404, 'not_found', 'Cliente não encontrada.');
    const settings = await getSettings(db);
    const text = fillTemplate(settings.birthday.text, { primeiroNome: client.name.split(' ')[0], nome: client.name });
    return { phone: client.phone, text };
  });

  // Resposta "1"/"2" da confirmação chega pelo WhatsApp.
  onInboundText(ctx, handleInbound);

  // Relógio: planeja a cada minuto e envia no máximo uma mensagem a cada 10 s (respeitando os limites).
  if (config.automationsAutoStart) {
    let planTimer: NodeJS.Timeout | undefined;
    let sendTimer: NodeJS.Timeout | undefined;
    app.addHook('onReady', async () => {
      const log = (err: unknown) => app.log.error({ err }, 'automações');
      planTimer = setInterval(() => void plan(ctx).catch(log), 60_000);
      sendTimer = setInterval(() => void sendNext(ctx).catch(log), 10_000);
      void plan(ctx).catch(log);
    });
    app.addHook('onClose', async () => {
      clearInterval(planTimer);
      clearInterval(sendTimer);
    });
  }

  // ---------- Configuração (só a administradora) ----------
  app.get('/api/automations/settings', async (req) => {
    requireAdmin(req);
    return getSettings(db);
  });
  app.put('/api/automations/settings', async (req) => {
    const user = requireAdmin(req);
    return saveSettings(db, user.id, automationSettingsSchema.parse(req.body));
  });

  app.get('/api/automations/aftercare', async (req) => {
    requireAdmin(req);
    return listAftercare(db);
  });
  app.post('/api/automations/aftercare', async (req, reply) => {
    requireAdmin(req);
    return reply.status(201).send(await saveAftercare(db, null, aftercareRuleSchema.parse(req.body)));
  });
  app.put('/api/automations/aftercare/:id', async (req) => {
    requireAdmin(req);
    return saveAftercare(db, idParams.parse(req.params).id, aftercareRuleSchema.parse(req.body));
  });
  app.delete('/api/automations/aftercare/:id', async (req) => {
    requireAdmin(req);
    await deleteRule(db, 'aftercare_rules', idParams.parse(req.params).id);
    return listAftercare(db);
  });

  app.get('/api/automations/followups', async (req) => {
    requireAdmin(req);
    return listFollowUps(db);
  });
  app.post('/api/automations/followups', async (req, reply) => {
    requireAdmin(req);
    return reply.status(201).send(await saveFollowUp(db, null, followUpRuleSchema.parse(req.body)));
  });
  app.put('/api/automations/followups/:id', async (req) => {
    requireAdmin(req);
    return saveFollowUp(db, idParams.parse(req.params).id, followUpRuleSchema.parse(req.body));
  });
  app.delete('/api/automations/followups/:id', async (req) => {
    requireAdmin(req);
    await deleteRule(db, 'followup_rules', idParams.parse(req.params).id);
    return listFollowUps(db);
  });

  // ---------- Fila ----------
  app.get('/api/automations/queue', async (req) => {
    requireAdmin(req);
    const { status } = z.object({ status: z.enum(['pendente', 'historico']).default('pendente') }).parse(req.query);
    return listQueue(db, { status });
  });
  // Cancelar: a admin cancela qualquer uma; a equipe, as agendadas dentro da conversa.
  app.post('/api/automations/queue/:id/cancel', async (req) => {
    const user = requireAuth(req);
    const { id } = idParams.parse(req.params);
    if (user.role !== 'admin') {
      requireScreen(req, 'whatsapp');
      const { rows } = await db.query<{ kind: string }>('SELECT kind FROM automation_queue WHERE id = $1', [id]);
      if (rows[0]?.kind !== 'agendada') throw new AppError(403, 'forbidden', 'Só a administradora cancela automações.');
    }
    await cancelQueued(db, id);
    return { ok: true };
  });
  // "Pedir confirmação agora" no horário: manda o lembrete com Sim/Não na hora (horário de hoje, ou para testar).
  app.post('/api/appointments/:id/request-confirmation', async (req) => {
    const user = requireScreen(req, 'agenda');
    const { id } = idParams.parse(req.params);
    const { rows } = await db.query<{ phone: string; name: string; status: string; future: boolean }>(
      `SELECT c.phone, c.name, a.status, a.starts_at > now() AS future FROM appointments a JOIN clients c ON c.id = a.client_id WHERE a.id = $1`,
      [id],
    );
    const a = rows[0];
    if (!a) throw new AppError(404, 'not_found', 'Agendamento não encontrado.');
    if (a.status !== 'agendado') throw new AppError(400, 'validation', 'Só dá para pedir confirmação de horário ainda "Agendado".');
    if (!a.future) throw new AppError(400, 'validation', 'Este horário já passou.');
    const item = { kind: 'confirmacao' as const, phone: a.phone, name: a.name, dueAt: new Date(), appointmentId: id, awaitingReply: true, createdBy: user.id };
    // Usa a mesma chave do lembrete da véspera (assim ele não sai de novo); se já saiu, manda outra vez.
    const queued = (await enqueue(db, { ...item, dedupeKey: `confirmacao:${id}` })) ?? (await enqueue(db, { ...item, dedupeKey: `confirmacao:${id}:${Date.now()}` }));
    return { ok: true, queued: Boolean(queued) };
  });

  app.post('/api/automations/run', async (req) => {
    requireAdmin(req);
    return { planned: await plan(ctx) };
  });

  // ---------- Dentro da conversa ----------
  app.get('/api/whatsapp/conversations/:id/scheduled', async (req) => {
    requireScreen(req, 'whatsapp');
    return listQueue(db, { status: 'pendente', conversationId: idParams.parse(req.params).id });
  });
  app.post('/api/whatsapp/conversations/:id/scheduled', async (req, reply) => {
    const user = requireScreen(req, 'whatsapp');
    const { id } = idParams.parse(req.params);
    const created = await scheduleMessage(db, user.id, id, scheduleMessageSchema.parse(req.body));
    events.emit({ type: 'conversation', conversationId: id });
    return reply.status(201).send(created);
  });
  app.post('/api/whatsapp/conversations/:id/attention/clear', async (req) => {
    requireScreen(req, 'whatsapp');
    const { id } = idParams.parse(req.params);
    await setAttention(db, id, null);
    events.emit({ type: 'conversation', conversationId: id });
    return { ok: true };
  });
}
