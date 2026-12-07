import type { CreateUserInput, UpdateUserInput, UserSummary } from '@browtique/shared';
import type { Config } from '../../config';
import type { Db } from '../../db/db';
import { AppError, notFound } from '../../http/errors';
import { writeAudit } from '../audit/audit.repo';
import { deleteSessionsOf, insertUserToken } from '../auth/auth.repo';
import {
  emailExists,
  findUser,
  insertUser,
  lockOtherActiveAdmins,
  setUserFields,
} from './users.repo';

export const inviteUrl = (config: Config, token: string) => `${config.appUrl}/convite/${token}`;

export async function createUser(
  db: Db,
  config: Config,
  actorId: string | null,
  input: CreateUserInput,
): Promise<{ user: UserSummary; inviteUrl: string }> {
  if (await emailExists(db, input.email)) {
    throw new AppError(409, 'email_taken', 'Já existe uma usuária com este e-mail.');
  }
  return db.transaction(async (tx) => {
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
): Promise<{ inviteUrl: string }> {
  const user = await findUser(db, id);
  if (!user || !user.active) throw notFound('Usuária');
  const token = await insertUserToken(db, id, config.inviteHours);
  await writeAudit(db, { actorUserId: actorId, action: 'user.reset_link', target: id });
  return { inviteUrl: inviteUrl(config, token) };
}
