import type { Db } from '../../db/db';

export async function writeAudit(
  db: Db,
  entry: {
    actorUserId: string | null;
    action: string;
    target?: string;
    details?: Record<string, unknown>;
  },
): Promise<void> {
  await db.query(
    `INSERT INTO audit_log (actor_user_id, action, target, details)
     VALUES ($1, $2, $3, $4::text::jsonb)`,
    [entry.actorUserId, entry.action, entry.target ?? null, JSON.stringify(entry.details ?? {})],
  );
}
