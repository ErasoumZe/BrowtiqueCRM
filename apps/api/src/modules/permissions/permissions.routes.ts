import { setAgendaAllSchema, setPermissionSchema } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import type { Ctx } from '../../context';
import { requireAdmin } from '../auth/guards';
import { getPermissionsView, setAgendaAll, setPermission } from './permissions.service';

export function registerPermissionRoutes(app: FastifyInstance, { db }: Ctx): void {
  app.get('/api/permissions', async (req) => {
    requireAdmin(req);
    return getPermissionsView(db);
  });

  app.put('/api/permissions/agenda-all', async (req) => {
    const actor = requireAdmin(req);
    const { userId, enabled } = setAgendaAllSchema.parse(req.body);
    await setAgendaAll(db, actor.id, userId, enabled);
    return getPermissionsView(db);
  });

  app.put('/api/permissions', async (req) => {
    const actor = requireAdmin(req);
    await setPermission(db, actor.id, setPermissionSchema.parse(req.body));
    return getPermissionsView(db);
  });
}
