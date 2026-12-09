import type { Me } from '@browtique/shared';
import type { Config } from '../../config';
import type { Db } from '../../db/db';
import { AppError } from '../../http/errors';
import { screensFor } from '../permissions/permissions.repo';
import {
  consumeUserToken,
  deleteSession,
  deleteSessionsOf,
  findLoginUser,
  findSessionUser,
  insertSession,
  invalidateUserTokens,
  setPassword,
} from './auth.repo';
import { hashPassword, verifyPassword } from './password';

export async function login(db: Db, config: Config, email: string, password: string) {
  const user = await findLoginUser(db, email);
  const ok = user?.password_hash ? await verifyPassword(user.password_hash, password) : false;
  if (!user || !ok) {
    throw new AppError(401, 'invalid_credentials', 'E-mail ou senha incorretos.');
  }
  return insertSession(db, user.id, config.sessionDays);
}

export async function getSessionUser(db: Db, token: string): Promise<Me | null> {
  const user = await findSessionUser(db, token);
  if (!user) return null;
  return { ...user, screens: await screensFor(db, user.id, user.role), agendaOnly: await agendaScope(db, user.id, user.role) };
}

/** Agenda restrita à profissional ligada ao login, a não ser admin ou "ver a agenda de todas" ligado. */
async function agendaScope(db: Db, userId: string, role: string): Promise<Me['agendaOnly']> {
  if (role === 'admin') return null;
  const { rows } = await db.query<{ agenda_all: boolean; id: string | null; name: string | null }>(
    'SELECT u.agenda_all, p.id, p.name FROM users u LEFT JOIN professionals p ON p.user_id = u.id WHERE u.id = $1',
    [userId],
  );
  const r = rows[0];
  return r && !r.agenda_all && r.id ? { id: r.id, name: r.name ?? '' } : null;
}

export async function logout(db: Db, token: string): Promise<void> {
  await deleteSession(db, token);
}

export async function acceptInvite(db: Db, config: Config, token: string, password: string) {
  const passwordHash = await hashPassword(password);
  const userId = await db.transaction(async (tx) => {
    const id = await consumeUserToken(tx, token);
    if (!id) {
      throw new AppError(
        400,
        'invalid_token',
        'Este link expirou ou já foi usado. Peça um novo para a administradora.',
      );
    }
    await setPassword(tx, id, passwordHash);
    await deleteSessionsOf(tx, id);
    await invalidateUserTokens(tx, id);
    return id;
  });
  return insertSession(db, userId, config.sessionDays);
}
