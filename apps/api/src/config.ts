import path from 'node:path';

export interface Config {
  appUrl: string;
  cookieSecure: boolean;
  sessionDays: number;
  inviteHours: number;
  webDistDir: string | null;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    appUrl: (env.APP_URL ?? 'http://localhost:5173').replace(/\/$/, ''),
    cookieSecure: env.NODE_ENV === 'production',
    sessionDays: 30,
    inviteHours: 72,
    webDistDir: env.WEB_DIST_DIR ? path.resolve(env.WEB_DIST_DIR) : null,
  };
}
