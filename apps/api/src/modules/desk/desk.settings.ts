import { DEFAULT_DESK_SETTINGS, deskSettingsSchema, type DeskSettings } from '@browtique/shared';
import type { Db } from '../../db/db';

const SETTINGS_KEY = 'desk';

export async function getDeskSettings(db: Db): Promise<DeskSettings> {
  const { rows } = await db.query<{ value: unknown }>('SELECT value FROM settings WHERE key = $1', [SETTINGS_KEY]);
  if (!rows[0]) return DEFAULT_DESK_SETTINGS;
  const parsed = deskSettingsSchema.safeParse(rows[0].value);
  return parsed.success ? parsed.data : DEFAULT_DESK_SETTINGS;
}

export async function saveDeskSettings(db: Db, actorId: string, input: DeskSettings): Promise<DeskSettings> {
  await db.query(
    `INSERT INTO settings (key, value, updated_by, updated_at) VALUES ($1, $2::jsonb, $3, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [SETTINGS_KEY, JSON.stringify(input), actorId],
  );
  return input;
}
