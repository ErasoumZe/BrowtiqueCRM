import { NOTIFICATION_INFO, NOTIFICATION_KINDS, type AppNotification, type NotificationKind, type NotificationList, type NotificationPref, type Screen } from '@browtique/shared';
import type { Db } from '../../db/db';

/** Para quem vai o aviso. A pessoa que causou a mudança (exceptUserId) não recebe o próprio aviso. */
export type Audience =
  | { users: (string | null | undefined)[] }
  | { screen: Screen }
  | { admins: true }
  | { professionalId: string | null | undefined };

export interface NotifyInput {
  kind: NotificationKind;
  title: string;
  body?: string;
  link?: string | null;
  /** Mesmo dedupeKey para a mesma pessoa = não repete o aviso. */
  dedupeKey?: string;
}

async function resolveUsers(db: Db, audience: Audience): Promise<string[]> {
  if ('users' in audience) {
    const ids = audience.users.filter((x): x is string => !!x);
    if (!ids.length) return [];
    const { rows } = await db.query<{ id: string }>('SELECT id FROM users WHERE active AND id = ANY($1::uuid[])', [ids]);
    return rows.map((r) => r.id);
  }
  if ('screen' in audience) {
    const { rows } = await db.query<{ id: string }>(
      `SELECT u.id FROM users u WHERE u.active AND (u.role = 'admin'
         OR EXISTS (SELECT 1 FROM user_permissions p WHERE p.user_id = u.id AND p.screen = $1))`,
      [audience.screen],
    );
    return rows.map((r) => r.id);
  }
  if ('admins' in audience) {
    const { rows } = await db.query<{ id: string }>(`SELECT id FROM users WHERE active AND role = 'admin'`);
    return rows.map((r) => r.id);
  }
  if (!audience.professionalId) return [];
  const { rows } = await db.query<{ id: string }>(
    `SELECT u.id FROM professionals p JOIN users u ON u.id = p.user_id WHERE p.id = $1 AND u.active`,
    [audience.professionalId],
  );
  return rows.map((r) => r.id);
}

/**
 * Cria o aviso para cada pessoa do público (sem repetir quem está em mais de um público).
 * Nunca derruba quem chamou: um erro aqui só é registrado no log.
 */
export async function notify(
  db: Db,
  input: NotifyInput,
  audiences: Audience | Audience[],
  opts: { exceptUserId?: string | null } = {},
): Promise<number> {
  try {
    const list = Array.isArray(audiences) ? audiences : [audiences];
    const ids = new Set<string>();
    for (const a of list) for (const id of await resolveUsers(db, a)) ids.add(id);
    if (opts.exceptUserId) ids.delete(opts.exceptUserId);
    if (!ids.size) return 0;
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO notifications (user_id, kind, title, body, link, dedupe_key)
       SELECT u, $2, $3, $4, $5, $6 FROM unnest($1::uuid[]) AS u
        WHERE NOT EXISTS (SELECT 1 FROM notification_prefs np WHERE np.user_id = u AND np.kind = $2 AND NOT np.enabled)
       ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
       RETURNING id`,
      [[...ids], input.kind, input.title, input.body ?? '', input.link ?? null, input.dedupeKey ?? null],
    );
    return rows.length;
  } catch (err) {
    console.error('[avisos] não consegui criar o aviso', input.kind, err instanceof Error ? err.message : err);
    return 0;
  }
}

/** Profissional do horário (para avisar a dona da agenda). */
export async function professionalOfAppointment(db: Db, appointmentId: string): Promise<string | null> {
  const { rows } = await db.query<{ professional_id: string }>('SELECT professional_id FROM appointments WHERE id = $1', [appointmentId]);
  return rows[0]?.professional_id ?? null;
}

// ---------- Leitura e preferências ----------

export async function listNotifications(db: Db, userId: string): Promise<NotificationList> {
  const { rows } = await db.query<{ id: string; kind: NotificationKind; title: string; body: string; link: string | null; created_at: Date; read_at: Date | null }>(
    `SELECT id, kind, title, body, link, created_at, read_at FROM notifications
      WHERE user_id = $1 ORDER BY created_at DESC LIMIT 60`,
    [userId],
  );
  const { rows: count } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [userId]);
  return {
    unread: count[0]?.n ?? 0,
    items: rows.map(
      (r): AppNotification => ({
        id: r.id,
        kind: r.kind,
        level: NOTIFICATION_INFO[r.kind]?.level ?? 'info',
        title: r.title,
        body: r.body,
        link: r.link,
        createdAt: new Date(r.created_at).toISOString(),
        readAt: r.read_at ? new Date(r.read_at).toISOString() : null,
      }),
    ),
  };
}

export async function markRead(db: Db, userId: string, id: string | null): Promise<void> {
  await db.query(
    `UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL AND ($2::uuid IS NULL OR id = $2::uuid)`,
    [userId, id],
  );
}

export async function getPrefs(db: Db, userId: string): Promise<NotificationPref[]> {
  const { rows } = await db.query<{ kind: string; enabled: boolean }>('SELECT kind, enabled FROM notification_prefs WHERE user_id = $1', [userId]);
  const off = new Map(rows.map((r) => [r.kind, r.enabled]));
  return NOTIFICATION_KINDS.map((kind) => ({ kind, enabled: off.get(kind) ?? true }));
}

export async function savePrefs(db: Db, userId: string, prefs: NotificationPref[]): Promise<NotificationPref[]> {
  for (const p of prefs) {
    await db.query(
      `INSERT INTO notification_prefs (user_id, kind, enabled) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, kind) DO UPDATE SET enabled = EXCLUDED.enabled`,
      [userId, p.kind, p.enabled],
    );
  }
  return getPrefs(db, userId);
}
