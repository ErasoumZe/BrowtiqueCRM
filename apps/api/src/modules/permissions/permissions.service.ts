import {
  SCREEN_LABELS,
  SCREENS,
  type PermissionsView,
  type SetPermissionInput,
} from '@browtique/shared';
import type { Db } from '../../db/db';
import { AppError, notFound } from '../../http/errors';
import { writeAudit } from '../audit/audit.repo';
import { findUser, listUsers } from '../users/users.repo';
import { addPermission, listAllPermissions, removePermission } from './permissions.repo';

export async function getPermissionsView(db: Db): Promise<PermissionsView> {
  const [users, permissions, extra] = await Promise.all([
    listUsers(db),
    listAllPermissions(db),
    db.query<{ id: string; agenda_all: boolean; pro_id: string | null; pro_name: string | null }>(
      'SELECT u.id, u.agenda_all, p.id AS pro_id, p.name AS pro_name FROM users u LEFT JOIN professionals p ON p.user_id = u.id',
    ),
  ]);
  const byId = new Map(extra.rows.map((r) => [r.id, r]));
  return {
    screens: SCREENS.map((id) => ({ id, label: SCREEN_LABELS[id] })),
    users: users.map((u) => ({
      id: u.id,
      name: u.name,
      role: u.role,
      active: u.active,
      screens:
        u.role === 'admin'
          ? [...SCREENS]
          : SCREENS.filter((s) => permissions.some((p) => p.user_id === u.id && p.screen === s)),
      agendaAll: u.role === 'admin' || Boolean(byId.get(u.id)?.agenda_all),
      professional: byId.get(u.id)?.pro_id ? { id: byId.get(u.id)!.pro_id!, name: byId.get(u.id)!.pro_name ?? '' } : null,
    })),
  };
}

export async function setPermission(
  db: Db,
  actorId: string,
  input: SetPermissionInput,
): Promise<void> {
  await db.transaction(async (tx) => {
    const user = await findUser(tx, input.userId);
    if (!user) throw notFound('Usuária');
    if (user.role === 'admin') {
      throw new AppError(400, 'admin_has_all', 'Administradoras já veem todas as telas.');
    }
    if (input.enabled) await addPermission(tx, input.userId, input.screen);
    else await removePermission(tx, input.userId, input.screen);
    await writeAudit(tx, {
      actorUserId: actorId,
      action: 'permission.changed',
      target: input.userId,
      details: { screen: input.screen, enabled: input.enabled },
    });
  });
}

/** Liga/desliga "ver a agenda de todas as profissionais" para uma usuária. */
export async function setAgendaAll(db: Db, actorId: string, userId: string, enabled: boolean): Promise<void> {
  const user = await findUser(db, userId);
  if (!user) throw notFound('Usuária');
  if (user.role === 'admin') throw new AppError(400, 'admin_has_all', 'Administradoras já veem a agenda de todas.');
  await db.query('UPDATE users SET agenda_all = $2 WHERE id = $1', [userId, enabled]);
  await writeAudit(db, { actorUserId: actorId, action: 'permission.agenda_all', target: userId, details: { enabled } });
}
