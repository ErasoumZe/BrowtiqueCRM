import type { AiClient } from '../src/modules/ai/ai.client';
import type { Role, Screen } from '@browtique/shared';
import type { FastifyInstance, InjectOptions } from 'fastify';
import { buildApp } from '../src/app';
import type { Config } from '../src/config';
import { createPgliteDb, type Db } from '../src/db/db';
import { migrate } from '../src/db/migrate';
import { hashPassword } from '../src/modules/auth/password';
import { createLocalStorage } from '../src/storage/storage';
import { EventHub } from '../src/modules/whatsapp/events';
import type { Mailer } from '../src/modules/email/mailer';
import { createSimulatorProvider, type WhatsAppProvider } from '../src/modules/whatsapp/provider';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const testConfig: Config = {
  appUrl: 'http://app.test',
  cookieSecure: false,
  sessionDays: 30,
  inviteHours: 72,
  webDistDir: null,
  loginMaxPerMinute: 10,
  automationsAutoStart: false,
  email: null,
  gmail: null,
  whatsapp: {
    provider: 'simulador',
    webhookSecret: 'segredo-de-teste',
    evolution: null,
    baileysAuthDir: path.join(tmpdir(), 'browtique-wa-test'),
    meta: null,
    stepDelayMs: 0,
  },
};

// Um banco por arquivo de teste: subir o PGlite é a parte cara, limpar as tabelas é barato.
let sharedDb: Db | undefined;

async function cleanDb(): Promise<Db> {
  if (!sharedDb) {
    sharedDb = await createPgliteDb();
    await migrate(sharedDb);
  }
  const { rows } = await sharedDb.query<{ tablename: string }>(
    `SELECT tablename FROM pg_tables
      WHERE schemaname = 'public' AND tablename <> 'schema_migrations'`,
  );
  await sharedDb.exec(
    `TRUNCATE ${rows.map((r) => `"${r.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`,
  );
  // close() vira no-op: o banco é reaproveitado pelo próximo teste do arquivo.
  return { ...sharedDb, close: async () => {} };
}

export async function makeTestApp(
  config: Config = testConfig,
  provider?: WhatsAppProvider,
  ai: AiClient | null = null,
  mailer: Mailer | null = null,
) {
  const db = await cleanDb();
  const uploadsDir = await mkdtemp(path.join(tmpdir(), 'browtique-uploads-'));
  const storage = createLocalStorage(uploadsDir);
  const whatsapp = createSimulatorProvider();
  const events = new EventHub();
  // A IA de verdade nunca é chamada nos testes (custaria dinheiro): sem IA ou uma falsa.
  const app = await buildApp({ db, config, storage, whatsapp: provider ?? whatsapp, events, ai, mailer });
  app.addHook('onClose', async () => {
    await rm(uploadsDir, { recursive: true, force: true });
  });
  return { app, db, storage, whatsapp, events };
}

export const TEST_PASSWORD = 'senha-de-teste-123';

/** Monta um corpo multipart/form-data com campos e um arquivo. */
export function multipartBody(
  fields: Record<string, string>,
  file: { name: string; type: string; data: Buffer },
) {
  const boundary = `----browtique${Math.random().toString(16).slice(2)}`;
  const parts: Buffer[] = [];
  for (const [key, value] of Object.entries(fields)) {
    parts.push(
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`),
    );
  }
  parts.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`,
    ),
    file.data,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  );
  return {
    payload: Buffer.concat(parts),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}

/** Atalho tipado para app.inject com cookie e corpo JSON opcionais. */
export function call(
  app: FastifyInstance,
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  url: string,
  cookie?: string,
  payload?: unknown,
) {
  const options: InjectOptions = { method, url, headers: cookie ? { cookie } : {} };
  if (payload !== undefined) options.payload = payload as InjectOptions['payload'];
  return app.inject(options);
}

export async function seedUser(
  db: Db,
  opts: {
    email: string;
    name?: string;
    role?: Role;
    password?: string | null;
    screens?: Screen[];
    active?: boolean;
  },
): Promise<string> {
  const password = opts.password === undefined ? TEST_PASSWORD : opts.password;
  const hash = password ? await hashPassword(password) : null;
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO users (name, email, role, password_hash, active)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [opts.name ?? 'Teste', opts.email, opts.role ?? 'user', hash, opts.active ?? true],
  );
  const id = rows[0]!.id;
  for (const screen of opts.screens ?? []) {
    await db.query('INSERT INTO user_permissions (user_id, screen) VALUES ($1, $2)', [id, screen]);
  }
  return id;
}

export async function loginAs(
  app: FastifyInstance,
  email: string,
  password = TEST_PASSWORD,
): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email, password },
  });
  if (res.statusCode !== 200) throw new Error(`login falhou: ${res.body}`);
  const sid = res.cookies.find((c) => c.name === 'sid');
  if (!sid) throw new Error('login sem cookie');
  return `sid=${sid.value}`;
}
