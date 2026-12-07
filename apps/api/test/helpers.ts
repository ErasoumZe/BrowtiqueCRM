import { buildApp } from '../src/app';
import type { Config } from '../src/config';
import { createPgliteDb } from '../src/db/db';
import { migrate } from '../src/db/migrate';

export const testConfig: Config = {
  appUrl: 'http://app.test',
  cookieSecure: false,
  sessionDays: 30,
  inviteHours: 72,
  webDistDir: null,
};

export async function makeTestApp(config: Config = testConfig) {
  const db = await createPgliteDb();
  await migrate(db);
  const app = await buildApp({ db, config });
  return { app, db };
}
