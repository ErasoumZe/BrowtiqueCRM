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
  return { ...user, screens: await screensFor(db, user.id, user.role) };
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
