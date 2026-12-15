import type { CreateUserInput, UpdateUserInput, UserSummary } from '@browtique/shared';
import type { Config } from '../../config';
import type { Db } from '../../db/db';
import { AppError, notFound } from '../../http/errors';
import { writeAudit } from '../audit/audit.repo';
import { deleteSessionsOf, insertUserToken } from '../auth/auth.repo';
import type { Mailer } from '../email/mailer';
import { inviteEmail, resetEmail } from '../email/templates';
import {
  emailExists,
  findUser,
  insertUser,
  lockOtherActiveAdmins,
  setUserFields,
} from './users.repo';

export const inviteUrl = (config: Config, token: string) => `${config.appUrl}/convite/${token}`;

/** Manda o e-mail sem derrubar a ação: se a Resend falhar, a tela ainda mostra o link para copiar. */
async function trySend(mailer: Mailer | null, build: () => Parameters<Mailer>[0]): Promise<boolean> {
  if (!mailer) return false;
  try {
    await mailer(build());
    return true;
  } catch (err) {
    console.error('[email] falha ao enviar:', err instanceof Error ? err.message : err);
    return false;
  }
}

export async function createUser(
  db: Db,
  config: Config,
  actorId: string | null,
  input: CreateUserInput,
  mailer: Mailer | null = null,
): Promise<{ user: UserSummary; inviteUrl: string; emailSent: boolean }> {
  if (await emailExists(db, input.email)) {
    throw new AppError(409, 'email_taken', 'Já existe uma usuária com este e-mail.');
  }
  const created = await db.transaction(async (tx) => {
    const user = await insertUser(tx, input);
    const token = await insertUserToken(tx, user.id, config.inviteHours);
    await writeAudit(tx, {
      actorUserId: actorId,
      action: 'user.created',
      target: user.id,
      details: { email: user.email, role: user.role },
    });
    return { user, inviteUrl: inviteUrl(config, token) };
  });
  const emailSent = await trySend(mailer, () =>
    inviteEmail({ appUrl: config.appUrl, to: created.user.email, name: created.user.name, url: created.inviteUrl, hours: config.inviteHours }),
  );
  return { ...created, emailSent };
}

export async function updateUser(
  db: Db,
  actorId: string,
  id: string,
  input: UpdateUserInput,
): Promise<UserSummary> {
  return db.transaction(async (tx) => {
    const current = await findUser(tx, id);
    if (!current) throw notFound('Usuária');
    const losesAdmin =
      current.role === 'admin' &&
      current.active &&
      (input.role === 'user' || input.active === false);
    if (losesAdmin && (await lockOtherActiveAdmins(tx, id)) === 0) {
      throw new AppError(
        409,
        'last_admin',
        'É preciso manter pelo menos uma administradora ativa.',
      );
    }
    await setUserFields(tx, id, input);
    if (input.active === false) await deleteSessionsOf(tx, id);
    await writeAudit(tx, { actorUserId: actorId, action: 'user.updated', target: id, details: input });
    return (await findUser(tx, id))!;
  });
}

export async function createResetLink(
  db: Db,
  config: Config,
  actorId: string,
  id: string,
  mailer: Mailer | null = null,
): Promise<{ inviteUrl: string; emailSent: boolean }> {
  const user = await findUser(db, id);
  if (!user || !user.active) throw notFound('Usuária');
  const token = await insertUserToken(db, id, config.inviteHours);
  await writeAudit(db, { actorUserId: actorId, action: 'user.reset_link', target: id });
  const url = inviteUrl(config, token);
  const emailSent = await trySend(mailer, () =>
    user.hasPassword
      ? resetEmail({ appUrl: config.appUrl, to: user.email, name: user.name, url, hours: config.inviteHours })
      : inviteEmail({ appUrl: config.appUrl, to: user.email, name: user.name, url, hours: config.inviteHours }),
  );
  return { inviteUrl: url, emailSent };
}

/** Horas de validade do link de "esqueci a senha" pedido pela própria pessoa. */
export const FORGOT_HOURS = 2;

/**
 * "Esqueci a senha": manda o link para o e-mail, se ele for de uma usuária ativa.
 * Não diz se o e-mail existe (para ninguém descobrir quem tem acesso).
 */
export async function requestPasswordReset(db: Db, config: Config, mailer: Mailer, email: string): Promise<void> {
  const { rows } = await db.query<{ id: string; name: string; email: string }>(
    'SELECT id, name, email FROM users WHERE lower(email) = $1 AND active',
    [email.toLowerCase()],
  );
  const user = rows[0];
  if (!user) return;
  const token = await insertUserToken(db, user.id, FORGOT_HOURS);
  await writeAudit(db, { actorUserId: user.id, action: 'user.forgot_password', target: user.id });
  await trySend(mailer, () =>
    resetEmail({ appUrl: config.appUrl, to: user.email, name: user.name, url: inviteUrl(config, token), hours: FORGOT_HOURS }),
  );
}
