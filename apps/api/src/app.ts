import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import type { Config } from './config';
import type { Ctx } from './context';
import { registerAuthRoutes } from './modules/auth/auth.routes';
import { registerCatalogRoutes } from './modules/catalog/catalog.routes';
import { registerClientRoutes } from './modules/clients/clients.routes';
import { installAuth } from './modules/auth/guards';
import { registerPermissionRoutes } from './modules/permissions/permissions.routes';
import { registerScheduleRoutes } from './modules/schedule/schedule.routes';
import { registerUserRoutes } from './modules/users/users.routes';
import type { Db } from './db/db';
import { installErrorHandler } from './http/errors';

export async function buildApp({
  db,
  config,
  logger = false,
}: {
  db: Db;
  config: Config;
  logger?: boolean;
}) {
  const app = Fastify({ logger, trustProxy: true });
  // A API só aceita JSON: formulários de outros sites não chegam às rotas.
  app.removeContentTypeParser('text/plain');
  await app.register(cookie);
  await app.register(rateLimit, { global: false });
  if (config.webDistDir) {
    await app.register(fastifyStatic, { root: config.webDistDir });
  }
  installErrorHandler(app, Boolean(config.webDistDir));

  installAuth(app, db);
  const ctx: Ctx = { db, config };
  registerAuthRoutes(app, ctx);
  registerUserRoutes(app, ctx);
  registerPermissionRoutes(app, ctx);
  registerClientRoutes(app, ctx);
  registerCatalogRoutes(app, ctx);
  registerScheduleRoutes(app, ctx);

  app.get('/api/health', async () => ({ ok: true }));
  return app;
}
