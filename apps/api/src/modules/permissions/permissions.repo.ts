import { SCREENS, type Role, type Screen } from '@browtique/shared';
import type { Db } from '../../db/db';

export async function screensFor(db: Db, userId: string, role: Role): Promise<Screen[]> {
  if (role === 'admin') return [...SCREENS];
  const { rows } = await db.query<{ screen: string }>(
    'SELECT screen FROM user_permissions WHERE user_id = $1',
    [userId],
  );
  const enabled = new Set(rows.map((r) => r.screen));
  return SCREENS.filter((s) => enabled.has(s));
}

export async function listAllPermissions(db: Db): Promise<{ user_id: string; screen: string }[]> {
  const { rows } = await db.query<{ user_id: string; screen: string }>(
    'SELECT user_id, screen FROM user_permissions',
  );
  return rows;
}

export async function addPermission(db: Db, userId: string, screen: Screen): Promise<void> {
  await db.query(
    'INSERT INTO user_permissions (user_id, screen) VALUES ($1, $2) ON CONFLICT DO NOTHING',
    [userId, screen],
  );
}

export async function removePermission(db: Db, userId: string, screen: Screen): Promise<void> {
  await db.query('DELETE FROM user_permissions WHERE user_id = $1 AND screen = $2', [userId, screen]);
}
