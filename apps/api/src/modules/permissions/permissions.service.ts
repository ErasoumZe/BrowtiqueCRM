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
  const [users, permissions] = await Promise.all([listUsers(db), listAllPermissions(db)]);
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
