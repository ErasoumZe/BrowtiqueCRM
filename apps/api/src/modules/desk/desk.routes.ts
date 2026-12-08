import { deskSettingsSchema, transferSchema } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../context';
import { requireAdmin, requireScreen } from '../auth/guards';
import { autoCloseInactive, closeConversation, teamStats, transfer } from './desk.service';
import { getDeskSettings, saveDeskSettings } from './desk.settings';

const idParams = z.object({ id: z.uuid('Conversa inválida.') });

/** Multiatendimento: transferir, encerrar com mensagem, encerrar inativas e painel da gestora. */
export function registerDeskRoutes(app: FastifyInstance, ctx: Ctx): void {
  const { db, config } = ctx;

  if (config.automationsAutoStart) {
    let timer: NodeJS.Timeout | undefined;
    app.addHook('onReady', async () => {
      timer = setInterval(() => void autoCloseInactive(ctx).catch((err) => app.log.error({ err }, 'encerrar inativas')), 10 * 60_000);
    });
    app.addHook('onClose', async () => clearInterval(timer));
  }

  app.get('/api/desk/settings', async (req) => {
    requireAdmin(req);
    return getDeskSettings(db);
  });
  app.put('/api/desk/settings', async (req) => {
    const me = requireAdmin(req);
    return saveDeskSettings(db, me.id, deskSettingsSchema.parse(req.body));
  });
  app.get('/api/desk/stats', async (req) => {
    requireAdmin(req);
    const { days } = z.object({ days: z.coerce.number().int().min(1).max(365).default(7) }).parse(req.query);
    return teamStats(db, days);
  });
  app.get('/api/desk/agents', async (req) => {
    requireScreen(req, 'whatsapp');
    const { rows } = await db.query<{ id: string; name: string }>(
      `SELECT u.id, u.name FROM users u WHERE u.active
          AND (u.role = 'admin' OR EXISTS (SELECT 1 FROM user_permissions p WHERE p.user_id = u.id AND p.screen = 'whatsapp'))
        ORDER BY u.name`,
    );
    return rows;
  });
  app.post('/api/whatsapp/conversations/:id/transfer', async (req) => {
    const me = requireScreen(req, 'whatsapp');
    return transfer(ctx, me, idParams.parse(req.params).id, transferSchema.parse(req.body));
  });
  /** Marcar como não lida: volta a aparecer com a bolinha, para lembrar de responder. */
  app.post('/api/whatsapp/conversations/:id/unread', async (req) => {
    requireScreen(req, 'whatsapp');
    const { id } = idParams.parse(req.params);
    await db.query('UPDATE conversations SET unread_count = GREATEST(unread_count, 1) WHERE id = $1', [id]);
    ctx.events.emit({ type: 'conversation', conversationId: id });
    return { ok: true };
  });
  app.post('/api/whatsapp/conversations/:id/close', async (req) => {
    requireScreen(req, 'whatsapp');
    return closeConversation(ctx, idParams.parse(req.params).id);
  });
}
