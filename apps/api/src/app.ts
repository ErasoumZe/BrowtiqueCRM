import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import Fastify from 'fastify';
import type { Config } from './config';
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
  await app.register(cookie);
  await app.register(rateLimit, { global: false });
  installErrorHandler(app);

  const ctx = { db, config };
  void ctx;

  app.get('/api/health', async () => ({ ok: true }));
  return app;
}
