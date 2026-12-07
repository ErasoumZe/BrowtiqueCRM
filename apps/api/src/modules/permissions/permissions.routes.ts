import { setPermissionSchema } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import type { Ctx } from '../../context';
import { requireAdmin } from '../auth/guards';
import { getPermissionsView, setPermission } from './permissions.service';

export function registerPermissionRoutes(app: FastifyInstance, { db }: Ctx): void {
  app.get('/api/permissions', async (req) => {
    requireAdmin(req);
    return getPermissionsView(db);
  });

  app.put('/api/permissions', async (req) => {
    const actor = requireAdmin(req);
    await setPermission(db, actor.id, setPermissionSchema.parse(req.body));
    return getPermissionsView(db);
  });
}
