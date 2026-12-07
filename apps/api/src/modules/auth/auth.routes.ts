import { acceptInviteSchema, loginSchema } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import type { Ctx } from '../../context';
import { acceptInvite, getSessionUser, login, logout } from './auth.service';
import { requireAuth, SESSION_COOKIE } from './guards';

export function registerAuthRoutes(app: FastifyInstance, { db, config }: Ctx): void {
  const limited = { rateLimit: { max: config.loginMaxPerMinute, timeWindow: '1 minute' } };
  const cookieOptions = {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: config.cookieSecure,
    path: '/',
    maxAge: config.sessionDays * 24 * 60 * 60,
  };

  app.post('/api/auth/login', { config: limited }, async (req, reply) => {
    const body = loginSchema.parse(req.body);
    const token = await login(db, config, body.email, body.password);
    reply.setCookie(SESSION_COOKIE, token, cookieOptions);
    return getSessionUser(db, token);
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (token) await logout(db, token);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/api/auth/me', async (req) => requireAuth(req));

  app.post('/api/auth/accept-invite', { config: limited }, async (req, reply) => {
    const body = acceptInviteSchema.parse(req.body);
    const token = await acceptInvite(db, config, body.token, body.password);
    reply.setCookie(SESSION_COOKIE, token, cookieOptions);
    return getSessionUser(db, token);
  });
}
