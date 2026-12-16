import { notificationPrefsSchema } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../context';
import { requireAuth } from '../auth/guards';
import { tick } from './notifications.engine';
import { getPrefs, listNotifications, markRead, savePrefs } from './notifications.service';

const idParams = z.object({ id: z.uuid('Aviso inválido.') });

export function registerNotificationRoutes(app: FastifyInstance, ctx: Ctx): void {
  const { db, config } = ctx;

  app.get('/api/notifications', async (req) => listNotifications(db, requireAuth(req).id));
  app.post('/api/notifications/:id/read', async (req) => {
    await markRead(db, requireAuth(req).id, idParams.parse(req.params).id);
    return listNotifications(db, requireAuth(req).id);
  });
  app.post('/api/notifications/read-all', async (req) => {
    await markRead(db, requireAuth(req).id, null);
    return listNotifications(db, requireAuth(req).id);
  });
  app.get('/api/notifications/prefs', async (req) => getPrefs(db, requireAuth(req).id));
  app.put('/api/notifications/prefs', async (req) => savePrefs(db, requireAuth(req).id, notificationPrefsSchema.parse(req.body)));

  if (config.automationsAutoStart) {
    let timer: NodeJS.Timeout | undefined;
    app.addHook('onReady', async () => {
      const log = (err: unknown) => app.log.error({ err }, 'avisos');
      timer = setInterval(() => void tick(ctx).catch(log), 60_000);
      void tick(ctx).catch(log);
    });
    app.addHook('onClose', async () => clearInterval(timer));
  }
}
