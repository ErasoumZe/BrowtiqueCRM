import { acceptInviteSchema, forgotPasswordSchema, loginSchema } from '@browtique/shared';
import { AppError } from '../../http/errors';
import { requestPasswordReset } from '../users/users.service';
import type { FastifyInstance } from 'fastify';
import type { Ctx } from '../../context';
import { acceptInvite, getSessionUser, login, logout } from './auth.service';
import { requireAuth, SESSION_COOKIE } from './guards';

export function registerAuthRoutes(app: FastifyInstance, { db, config, mailer }: Ctx): void {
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

  // Esqueci a senha: responde igual exista ou não o e-mail.
  app.post('/api/auth/forgot-password', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (req, reply) => {
    const body = forgotPasswordSchema.parse(req.body);
    if (!mailer) {
      throw new AppError(503, 'email_off', 'O envio de e-mail ainda não está ligado. Peça um link novo para a administradora.');
    }
    await requestPasswordReset(db, config, mailer, body.email);
    return reply.status(204).send();
  });

  app.post('/api/auth/accept-invite', { config: limited }, async (req, reply) => {
    const body = acceptInviteSchema.parse(req.body);
    const token = await acceptInvite(db, config, body.token, body.password);
    reply.setCookie(SESSION_COOKIE, token, cookieOptions);
    return getSessionUser(db, token);
  });
}
