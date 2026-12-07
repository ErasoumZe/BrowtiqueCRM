import type { Role } from '@browtique/shared';
import type { Db } from '../../db/db';
import { hashToken, newToken } from './tokens';

export async function findLoginUser(db: Db, email: string) {
  const { rows } = await db.query<{ id: string; password_hash: string | null }>(
    'SELECT id, password_hash FROM users WHERE lower(email) = $1 AND active',
    [email.toLowerCase()],
  );
  return rows[0];
}

export async function insertSession(db: Db, userId: string, days: number): Promise<string> {
  const token = newToken();
  await db.query(
    `INSERT INTO sessions (token_hash, user_id, expires_at)
     VALUES ($1, $2, now() + make_interval(days => $3::int))`,
    [hashToken(token), userId, days],
  );
  return token;
}

export async function findSessionUser(db: Db, token: string) {
  const { rows } = await db.query<{ id: string; name: string; email: string; role: Role }>(
    `SELECT u.id, u.name, u.email, u.role
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active`,
    [hashToken(token)],
  );
  return rows[0];
}

export async function deleteSession(db: Db, token: string): Promise<void> {
  await db.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
}

export async function deleteSessionsOf(db: Db, userId: string): Promise<void> {
  await db.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
}

export async function insertUserToken(db: Db, userId: string, hours: number): Promise<string> {
  const token = newToken();
  await db.query(
    `INSERT INTO user_tokens (token_hash, user_id, expires_at)
     VALUES ($1, $2, now() + make_interval(hours => $3::int))`,
    [hashToken(token), userId, hours],
  );
  return token;
}

/** Marca o token como usado e devolve a usuária dona dele, se ainda for válido. */
export async function consumeUserToken(db: Db, token: string): Promise<string | undefined> {
  const { rows } = await db.query<{ user_id: string }>(
    `UPDATE user_tokens t SET used_at = now()
       FROM users u
      WHERE t.token_hash = $1 AND t.used_at IS NULL AND t.expires_at > now()
        AND u.id = t.user_id AND u.active
  RETURNING t.user_id`,
    [hashToken(token)],
  );
  return rows[0]?.user_id;
}

export async function invalidateUserTokens(db: Db, userId: string): Promise<void> {
  await db.query('UPDATE user_tokens SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [
    userId,
  ]);
}

export async function setPassword(db: Db, userId: string, passwordHash: string): Promise<void> {
  await db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [passwordHash, userId]);
}
