import type { Me, Screen } from '@browtique/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Db } from '../../db/db';
import { forbidden, unauthorized } from '../../http/errors';
import { getSessionUser } from './auth.service';

declare module 'fastify' {
  interface FastifyRequest {
    user: Me | null;
  }
}

export const SESSION_COOKIE = 'sid';

export function installAuth(app: FastifyInstance, db: Db): void {
  app.decorateRequest('user', null);
  app.addHook('onRequest', async (req) => {
    if (!req.url.startsWith('/api/')) return;
    const token = req.cookies[SESSION_COOKIE];
    req.user = token ? await getSessionUser(db, token) : null;
  });
}

export function requireAuth(req: FastifyRequest): Me {
  if (!req.user) throw unauthorized();
  return req.user;
}

export function requireAdmin(req: FastifyRequest): Me {
  const user = requireAuth(req);
  if (user.role !== 'admin') throw forbidden();
  return user;
}

export function requireScreen(req: FastifyRequest, screen: Screen): Me {
  const user = requireAuth(req);
  if (!user.screens.includes(screen)) throw forbidden();
  return user;
}

/** Libera quem tem pelo menos uma das telas. */
export function requireAnyScreen(req: FastifyRequest, screens: Screen[]): Me {
  const user = requireAuth(req);
  if (!screens.some((s) => user.screens.includes(s))) throw forbidden();
  return user;
}
