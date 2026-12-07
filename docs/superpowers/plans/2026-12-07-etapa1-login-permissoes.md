# Etapa 1 — Login, usuárias e permissões: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Criar a base do Browtique CRM (monorepo, banco, API e telas) com login, convite de usuárias, perfis Admin/Usuária e a tela de permissões com um liga/desliga por tela.

**Architecture:** Monorepo com npm workspaces. `packages/shared` guarda tipos e validações zod. `apps/api` é um Fastify em TypeScript que acessa Postgres por uma interface `Db` (PGlite local/testes, `pg` em produção). `apps/web` é React + Vite + Tailwind, servido em produção pela própria API no mesmo domínio.

**Tech Stack:** Node 24, TypeScript 7, Fastify 5, zod 4, PGlite 0.6 / pg 8, @node-rs/argon2, Vitest 5, React 19, React Router 8, Vite 8, Tailwind 4, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-browtique-crm-fase1-design.md` (seções 3, 4, 8, 10 e 11).

## Global Constraints

- Textos de interface e mensagens de erro em português do Brasil.
- Respostas de erro da API sempre no formato `{ code, message }`.
- Nenhum recurso exclusivo do Supabase: sem Supabase Auth, RLS, Edge Functions, Realtime ou SDK do Supabase.
- O backend confere permissão em toda rota protegida. Esconder um item do menu não substitui essa conferência.
- Senhas com hash argon2. Tokens (sessão e convite) gravados só como hash SHA-256.
- Cookie de sessão: nome `sid`, `HttpOnly`, `SameSite=Lax`, `Secure` em produção, validade de 30 dias.
- Link de convite válido por 72 h, no formato `${APP_URL}/convite/<token>`.
- Usuárias são desativadas, nunca apagadas. Sempre resta pelo menos uma Admin ativa.
- Telas da fase 1: `agenda`, `clientes`, `ficha_clinica`, `servicos_horarios`.
- Parâmetros JSON enviados ao banco são passados como `$n::text::jsonb`.
- Datas calculadas no SQL (`now() + make_interval(...)`), nunca passadas como `Date` em parâmetros.

## Estrutura de arquivos

```
package.json                     workspaces e scripts gerais
tsconfig.base.json               opções TypeScript comuns
playwright.config.ts             testes ponta a ponta
e2e/permissoes.spec.ts
packages/shared/src/
  screens.ts                     lista de telas e rótulos
  auth.ts                        schemas zod e tipos de usuária/permissão
  index.ts
apps/api/src/
  db/db.ts                       interface Db + PGlite + pg
  db/migrate.ts                  executor de migrações
  db/migrations/001_auth.sql
  config.ts                      variáveis de ambiente
  context.ts                     tipo Ctx { db, config }
  http/errors.ts                 AppError e tratamento de erros
  app.ts                         buildApp()
  server.ts                      inicialização
  modules/audit/audit.repo.ts
  modules/auth/{password,tokens,auth.repo,auth.service,auth.routes,guards}.ts
  modules/users/{users.repo,users.service,users.routes}.ts
  modules/permissions/{permissions.repo,permissions.service,permissions.routes}.ts
  scripts/{create-admin,e2e-server}.ts
apps/api/test/                   testes de integração
apps/web/src/
  api.ts                         cliente HTTP
  auth.tsx                       contexto de sessão
  menu.ts                        menu a partir das permissões
  components/{ui,Layout}.tsx
  pages/{Login,AcceptInvite,Home,Users,Permissions,ComingSoon}Page.tsx
  App.tsx, main.tsx, index.css
```

---

### Task 1: Monorepo e pacote compartilhado

**Files:**
- Create: `package.json`, `tsconfig.base.json`, `.gitignore`
- Create: `packages/shared/package.json`, `packages/shared/tsconfig.json`
- Create: `packages/shared/src/screens.ts`, `packages/shared/src/auth.ts`, `packages/shared/src/index.ts`
- Test: `packages/shared/src/auth.test.ts`

**Interfaces:**
- Produces:
  - `SCREENS`, `Screen`, `SCREEN_LABELS`, `isScreen(value)`.
  - `ROLES`, `Role`.
  - `loginSchema`, `passwordSchema`, `acceptInviteSchema`, `createUserSchema`, `updateUserSchema`, `setPermissionSchema`.
  - Tipos `CreateUserInput`, `UpdateUserInput`, `SetPermissionInput`, `Me`, `UserSummary`, `PermissionsView`, `ApiErrorBody`.

- [ ] **Step 1: Criar a raiz do monorepo**

`package.json`:
```json
{
  "name": "browtique-crm",
  "private": true,
  "type": "module",
  "workspaces": ["packages/*", "apps/*"],
  "scripts": {
    "dev": "concurrently -k -n api,web -c magenta,cyan \"npm run dev -w @browtique/api\" \"npm run dev -w @browtique/web\"",
    "build": "npm run build -w @browtique/web",
    "start": "npm run start -w @browtique/api",
    "test": "npm run test --workspaces --if-present",
    "typecheck": "npm run typecheck --workspaces --if-present",
    "e2e": "playwright test"
  }
}
```

`tsconfig.base.json`:
```json
{
  "compilerOptions": {
    "target": "ES2023",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "esModuleInterop": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "noUncheckedIndexedAccess": true,
    "types": []
  }
}
```

`.gitignore`:
```
node_modules/
dist/
.data/
.env
test-results/
playwright-report/
```

Run: `npm install -D typescript vitest concurrently @types/node`

- [ ] **Step 2: Criar o pacote shared**

`packages/shared/package.json`:
```json
{
  "name": "@browtique/shared",
  "private": true,
  "type": "module",
  "exports": { ".": "./src/index.ts" },
  "scripts": { "test": "vitest run", "typecheck": "tsc -p ." }
}
```

`packages/shared/tsconfig.json`:
```json
{ "extends": "../../tsconfig.base.json", "include": ["src"] }
```

Run: `npm install zod -w @browtique/shared`

- [ ] **Step 3: Escrever o teste que falha**

`packages/shared/src/auth.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import {
  acceptInviteSchema,
  createUserSchema,
  loginSchema,
  setPermissionSchema,
  updateUserSchema,
} from './auth';
import { isScreen, SCREEN_LABELS, SCREENS } from './screens';

describe('screens', () => {
  it('tem rótulo para toda tela', () => {
    for (const s of SCREENS) expect(SCREEN_LABELS[s]).toBeTruthy();
  });
  it('reconhece telas válidas', () => {
    expect(isScreen('agenda')).toBe(true);
    expect(isScreen('financeiro')).toBe(false);
  });
});

describe('loginSchema', () => {
  it('normaliza o e-mail', () => {
    const r = loginSchema.parse({ email: '  Loren@Exemplo.COM ', password: 'x' });
    expect(r.email).toBe('loren@exemplo.com');
  });
  it('recusa e-mail inválido com mensagem em português', () => {
    const r = loginSchema.safeParse({ email: 'nao-e-email', password: 'x' });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toBe('E-mail inválido.');
  });
});

describe('acceptInviteSchema', () => {
  it('exige senha com pelo menos 8 caracteres', () => {
    const r = acceptInviteSchema.safeParse({ token: 'x'.repeat(43), password: '1234567' });
    expect(r.error?.issues[0]?.message).toBe('A senha precisa ter pelo menos 8 caracteres.');
  });
});

describe('createUserSchema', () => {
  it('aceita só perfis conhecidos', () => {
    expect(createUserSchema.safeParse({ name: 'Julya', email: 'j@b.com', role: 'user' }).success).toBe(true);
    expect(createUserSchema.safeParse({ name: 'Julya', email: 'j@b.com', role: 'dona' }).success).toBe(false);
  });
});

describe('updateUserSchema', () => {
  it('recusa corpo sem nenhuma alteração', () => {
    const r = updateUserSchema.safeParse({});
    expect(r.error?.issues[0]?.message).toBe('Nada para alterar.');
  });
});

describe('setPermissionSchema', () => {
  it('recusa tela desconhecida', () => {
    const r = setPermissionSchema.safeParse({
      userId: '3f1c2a4e-8b6d-4c2a-9f1e-2b3c4d5e6f70',
      screen: 'financeiro',
      enabled: true,
    });
    expect(r.success).toBe(false);
  });
});
```

- [ ] **Step 4: Rodar e ver falhar**

Run: `npm test -w @browtique/shared`
Expected: FAIL, os arquivos `./auth` e `./screens` não existem.

- [ ] **Step 5: Implementar**

`packages/shared/src/screens.ts`:
```ts
export const SCREENS = ['agenda', 'clientes', 'ficha_clinica', 'servicos_horarios'] as const;

export type Screen = (typeof SCREENS)[number];

export const SCREEN_LABELS: Record<Screen, string> = {
  agenda: 'Agenda',
  clientes: 'Clientes',
  ficha_clinica: 'Ficha clínica',
  servicos_horarios: 'Serviços e horários',
};

export function isScreen(value: string): value is Screen {
  return (SCREENS as readonly string[]).includes(value);
}
```

`packages/shared/src/auth.ts`:
```ts
import { z } from 'zod';
import { SCREENS, type Screen } from './screens';

export const ROLES = ['admin', 'user'] as const;
export type Role = (typeof ROLES)[number];

const email = z.string().trim().toLowerCase().pipe(z.email('E-mail inválido.'));

export const passwordSchema = z
  .string()
  .min(8, 'A senha precisa ter pelo menos 8 caracteres.')
  .max(200, 'A senha pode ter no máximo 200 caracteres.');

export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Informe a senha.'),
});

export const acceptInviteSchema = z.object({
  token: z.string().min(20, 'Link inválido.'),
  password: passwordSchema,
});

export const createUserSchema = z.object({
  name: z.string().trim().min(2, 'Informe o nome.').max(100, 'Nome muito longo.'),
  email,
  role: z.enum(ROLES),
});
export type CreateUserInput = z.infer<typeof createUserSchema>;

export const updateUserSchema = z
  .object({ role: z.enum(ROLES).optional(), active: z.boolean().optional() })
  .refine((v) => v.role !== undefined || v.active !== undefined, 'Nada para alterar.');
export type UpdateUserInput = z.infer<typeof updateUserSchema>;

export const setPermissionSchema = z.object({
  userId: z.uuid('Usuária inválida.'),
  screen: z.enum(SCREENS),
  enabled: z.boolean(),
});
export type SetPermissionInput = z.infer<typeof setPermissionSchema>;

export interface Me {
  id: string;
  name: string;
  email: string;
  role: Role;
  screens: Screen[];
}

export interface UserSummary {
  id: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
  hasPassword: boolean;
  createdAt: string;
}

export interface PermissionsView {
  screens: { id: Screen; label: string }[];
  users: { id: string; name: string; role: Role; active: boolean; screens: Screen[] }[];
}

export interface ApiErrorBody {
  code: string;
  message: string;
}
```

`packages/shared/src/index.ts`:
```ts
export * from './screens';
export * from './auth';
```

- [ ] **Step 6: Rodar e ver passar**

Run: `npm test -w @browtique/shared` e `npm run typecheck -w @browtique/shared`
Expected: todos os testes PASS, sem erro de tipo.

- [ ] **Step 7: Commit**

```bash
git add package.json package-lock.json tsconfig.base.json .gitignore packages
git commit -m "feat: monorepo e pacote compartilhado com telas e validações"
```

---

### Task 2: Camada de banco e migrações

**Files:**
- Create: `apps/api/package.json`, `apps/api/tsconfig.json`, `apps/api/vitest.config.ts`
- Create: `apps/api/src/db/db.ts`, `apps/api/src/db/migrate.ts`, `apps/api/src/db/migrations/001_auth.sql`
- Test: `apps/api/test/db.test.ts`

**Interfaces:**
- Produces:
  - `interface Db { query<T>(sql, params?): Promise<{ rows: T[] }>; exec(sql): Promise<void>; transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>; close(): Promise<void> }`
  - `createPgliteDb(dataDir?: string): Promise<Db>`
  - `createPgDb(connectionString: string): Db`
  - `createDbFromEnv(env?): Promise<Db>`
  - `migrate(db: Db): Promise<void>`
  - Tabelas `users`, `sessions`, `user_tokens`, `user_permissions` e `audit_log`.

- [ ] **Step 1: Criar o pacote da API**

`apps/api/package.json`:
```json
{
  "name": "@browtique/api",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch --env-file-if-exists=.env src/server.ts",
    "start": "tsx src/server.ts",
    "test": "vitest run",
    "typecheck": "tsc -p .",
    "create-admin": "tsx --env-file-if-exists=.env src/scripts/create-admin.ts",
    "e2e:server": "tsx src/scripts/e2e-server.ts"
  },
  "dependencies": {
    "@browtique/shared": "*"
  }
}
```

`apps/api/tsconfig.json`:
```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "types": ["node"] },
  "include": ["src", "test"]
}
```

`apps/api/vitest.config.ts`:
```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { testTimeout: 30_000, hookTimeout: 60_000 },
});
```

Run: `npm install -w @browtique/api fastify @fastify/cookie @fastify/rate-limit @fastify/static @electric-sql/pglite pg @node-rs/argon2 zod tsx`
Run: `npm install -D -w @browtique/api @types/pg`

- [ ] **Step 2: Escrever o teste que falha**

`apps/api/test/db.test.ts`:
```ts
import { afterEach, describe, expect, it } from 'vitest';
import { createPgliteDb, type Db } from '../src/db/db';
import { migrate } from '../src/db/migrate';

let db: Db | undefined;

afterEach(async () => {
  await db?.close();
  db = undefined;
});

async function freshDb() {
  db = await createPgliteDb();
  await migrate(db);
  return db;
}

describe('migrate', () => {
  it('cria as tabelas e pode rodar duas vezes', async () => {
    const d = await freshDb();
    await migrate(d);
    const { rows } = await d.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' ORDER BY table_name`,
    );
    expect(rows.map((r) => r.table_name)).toEqual([
      'audit_log',
      'schema_migrations',
      'sessions',
      'user_permissions',
      'user_tokens',
      'users',
    ]);
  });

  it('não deixa repetir e-mail com maiúsculas diferentes', async () => {
    const d = await freshDb();
    await d.query(`INSERT INTO users (name, email, role) VALUES ('A', 'a@b.com', 'user')`);
    await expect(
      d.query(`INSERT INTO users (name, email, role) VALUES ('B', 'A@B.com', 'user')`),
    ).rejects.toThrow();
  });
});

describe('transaction', () => {
  it('desfaz tudo quando a função falha', async () => {
    const d = await freshDb();
    await expect(
      d.transaction(async (tx) => {
        await tx.query(`INSERT INTO users (name, email, role) VALUES ('A', 'a@b.com', 'user')`);
        throw new Error('falhou');
      }),
    ).rejects.toThrow('falhou');
    const { rows } = await d.query('SELECT 1 FROM users');
    expect(rows).toHaveLength(0);
  });
});
```

- [ ] **Step 3: Rodar e ver falhar**

Run: `npm test -w @browtique/api`
Expected: FAIL, `../src/db/db` não existe.

- [ ] **Step 4: Implementar**

`apps/api/src/db/db.ts`:
```ts
import { PGlite, type Transaction } from '@electric-sql/pglite';
import pg from 'pg';

export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<void>;
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export async function createPgliteDb(dataDir?: string): Promise<Db> {
  const pglite = await PGlite.create(dataDir);

  const wrapTx = (tx: Transaction): Db => ({
    async query<T>(sql: string, params?: unknown[]) {
      const r = await tx.query<T>(sql, params);
      return { rows: r.rows };
    },
    async exec(sql) {
      await tx.exec(sql);
    },
    transaction: (fn) => fn(wrapTx(tx)),
    async close() {},
  });

  return {
    async query<T>(sql: string, params?: unknown[]) {
      const r = await pglite.query<T>(sql, params);
      return { rows: r.rows };
    },
    async exec(sql) {
      await pglite.exec(sql);
    },
    transaction: (fn) => pglite.transaction((tx) => fn(wrapTx(tx))),
    close: () => pglite.close(),
  };
}

export function createPgDb(connectionString: string): Db {
  const pool = new pg.Pool({ connectionString, max: 10 });

  const wrapClient = (client: pg.PoolClient): Db => ({
    async query<T>(sql: string, params?: unknown[]) {
      const r = await client.query(sql, params);
      return { rows: r.rows as T[] };
    },
    async exec(sql) {
      await client.query(sql);
    },
    transaction: (fn) => fn(wrapClient(client)),
    async close() {},
  });

  return {
    async query<T>(sql: string, params?: unknown[]) {
      const r = await pool.query(sql, params);
      return { rows: r.rows as T[] };
    },
    async exec(sql) {
      await pool.query(sql);
    },
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const out = await fn(wrapClient(client));
        await client.query('COMMIT');
        return out;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

export async function createDbFromEnv(env: NodeJS.ProcessEnv = process.env): Promise<Db> {
  if (env.DATABASE_URL) return createPgDb(env.DATABASE_URL);
  return createPgliteDb(env.PGLITE_DIR ?? './.data/pglite');
}
```

`apps/api/src/db/migrate.ts`:
```ts
import { readdir, readFile } from 'node:fs/promises';
import type { Db } from './db';

const MIGRATIONS_DIR = new URL('./migrations/', import.meta.url);

export async function migrate(db: Db): Promise<void> {
  await db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);
  const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql')).sort();
  const { rows } = await db.query<{ name: string }>('SELECT name FROM schema_migrations');
  const applied = new Set(rows.map((r) => r.name));

  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = await readFile(new URL(file, MIGRATIONS_DIR), 'utf8');
    await db.transaction(async (tx) => {
      await tx.exec(sql);
      await tx.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
    });
  }
}
```

`apps/api/src/db/migrations/001_auth.sql`:
```sql
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin', 'user')),
  password_hash text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_key ON users (lower(email));

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_id_idx ON sessions (user_id);

CREATE TABLE user_tokens (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX user_tokens_user_id_idx ON user_tokens (user_id);

CREATE TABLE user_permissions (
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  screen text NOT NULL,
  PRIMARY KEY (user_id, screen)
);

CREATE TABLE audit_log (
  id bigserial PRIMARY KEY,
  actor_user_id uuid REFERENCES users (id),
  action text NOT NULL,
  target text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_created_at_idx ON audit_log (created_at);
```

- [ ] **Step 5: Rodar e ver passar**

Run: `npm test -w @browtique/api` e `npm run typecheck -w @browtique/api`
Expected: 3 testes PASS, sem erro de tipo.

- [ ] **Step 6: Commit**

```bash
git add apps/api package.json package-lock.json
git commit -m "feat(api): camada de banco com PGlite/pg e migração inicial"
```

---

### Task 3: Esqueleto da API e tratamento de erros

**Files:**
- Create: `apps/api/src/config.ts`, `apps/api/src/context.ts`, `apps/api/src/http/errors.ts`, `apps/api/src/app.ts`
- Create: `apps/api/test/helpers.ts`
- Test: `apps/api/test/app.test.ts`

**Interfaces:**
- Consumes: `Db`, `createPgliteDb` e `migrate` (Task 2).
- Produces:
  - `interface Config { appUrl: string; cookieSecure: boolean; sessionDays: number; inviteHours: number; webDistDir: string | null }` e `loadConfig(env?)`.
  - `interface Ctx { db: Db; config: Config }`.
  - `class AppError(statusCode, code, message)`, `unauthorized()`, `forbidden()`, `notFound(what)`.
  - `buildApp({ db, config, logger? }): Promise<FastifyInstance>`.
  - Nos testes: `testConfig` e `makeTestApp(): Promise<{ app, db }>`.

- [ ] **Step 1: Escrever o teste que falha**

`apps/api/test/helpers.ts`:
```ts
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
```

`apps/api/test/app.test.ts`:
```ts
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import { makeTestApp } from './helpers';

let app: FastifyInstance;
let db: Db;

beforeEach(async () => {
  ({ app, db } = await makeTestApp());
});
afterEach(async () => {
  await app.close();
  await db.close();
});

describe('app', () => {
  it('responde o health check', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
  });

  it('responde 404 em JSON para rota de API inexistente', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/nao-existe' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ code: 'not_found', message: 'Rota não encontrada.' });
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -w @browtique/api`
Expected: FAIL, `../src/app` não existe.

- [ ] **Step 3: Implementar**

`apps/api/src/config.ts`:
```ts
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
```

`apps/api/src/context.ts`:
```ts
import type { Config } from './config';
import type { Db } from './db/db';

export interface Ctx {
  db: Db;
  config: Config;
}
```

`apps/api/src/http/errors.ts`:
```ts
import type { FastifyError, FastifyInstance } from 'fastify';
import { ZodError } from 'zod';

export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const unauthorized = () => new AppError(401, 'unauthorized', 'Faça login para continuar.');
export const forbidden = () => new AppError(403, 'forbidden', 'Você não tem acesso a esta tela.');
export const notFound = (what: string) => new AppError(404, 'not_found', `${what} não encontrada.`);

export function installErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((err: FastifyError | AppError | ZodError, req, reply) => {
    if (err instanceof AppError) {
      return reply.status(err.statusCode).send({ code: err.code, message: err.message });
    }
    if (err instanceof ZodError) {
      return reply
        .status(400)
        .send({ code: 'validation', message: err.issues[0]?.message ?? 'Dados inválidos.' });
    }
    const status = (err as FastifyError).statusCode ?? 500;
    if (status === 429) {
      return reply
        .status(429)
        .send({ code: 'rate_limited', message: 'Muitas tentativas. Aguarde um minuto.' });
    }
    if (status < 500) {
      return reply.status(status).send({ code: 'bad_request', message: 'Requisição inválida.' });
    }
    req.log.error(err);
    return reply.status(500).send({ code: 'internal', message: 'Erro inesperado. Tente novamente.' });
  });

  app.setNotFoundHandler((req, reply) => {
    return reply.status(404).send({ code: 'not_found', message: 'Rota não encontrada.' });
  });
}
```

`apps/api/src/app.ts`:
```ts
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import Fastify from 'fastify';
import type { Config } from './config';
import type { Db } from './db/db';
import { installErrorHandler } from './http/errors';

export async function buildApp({
  db,
  config,
  logger = false,
}: {
  db: Db;
  config: Config;
  logger?: boolean;
}) {
  const app = Fastify({ logger, trustProxy: true });
  await app.register(cookie);
  await app.register(rateLimit, { global: false });
  installErrorHandler(app);

  const ctx = { db, config };
  void ctx;

  app.get('/api/health', async () => ({ ok: true }));
  return app;
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npm test -w @browtique/api` e `npm run typecheck -w @browtique/api`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api
git commit -m "feat(api): esqueleto Fastify com erros padronizados"
```

---

### Task 4: Login, sessão e aceite de convite

**Files:**
- Create: `apps/api/src/modules/auth/password.ts`, `tokens.ts`, `auth.repo.ts`, `auth.service.ts`, `auth.routes.ts`, `guards.ts`
- Create: `apps/api/src/modules/permissions/permissions.repo.ts`
- Create: `apps/api/src/modules/audit/audit.repo.ts`
- Modify: `apps/api/src/app.ts`, `apps/api/test/helpers.ts`
- Test: `apps/api/test/auth.test.ts`

**Interfaces:**
- Consumes: `Db`, `Ctx`, `AppError`, `unauthorized` e `forbidden` (Tasks 2 e 3).
- Produces:
  - `hashPassword(p): Promise<string>`, `verifyPassword(hash, p): Promise<boolean>`.
  - `newToken(): string`, `hashToken(t): string`.
  - `insertSession(db, userId, days): Promise<string>`, `deleteSessionsOf(db, userId)`, `insertUserToken(db, userId, hours): Promise<string>`.
  - `screensFor(db, userId, role): Promise<Screen[]>`, `addPermission(db, userId, screen)`, `removePermission(db, userId, screen)`.
  - `writeAudit(db, { actorUserId, action, target?, details? })`.
  - `getSessionUser(db, token): Promise<Me | null>`.
  - `SESSION_COOKIE = 'sid'`, `installAuth(app, db)`, `requireAuth(req): Me`, `requireAdmin(req): Me`, `requireScreen(req, screen): Me`.
  - `registerAuthRoutes(app, ctx)`.
  - Nos testes: `TEST_PASSWORD`, `seedUser(db, opts): Promise<string>`, `loginAs(app, email, password?): Promise<string>` (devolve `sid=...`).

- [ ] **Step 1: Ampliar os helpers de teste**

Acrescentar ao fim de `apps/api/test/helpers.ts`:
```ts
import type { Role, Screen } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../src/db/db';
import { hashPassword } from '../src/modules/auth/password';

export const TEST_PASSWORD = 'senha-de-teste-123';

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
```

Os imports novos vão para o topo do arquivo, junto dos existentes.

- [ ] **Step 2: Escrever o teste que falha**

`apps/api/test/auth.test.ts`:
```ts
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import { insertUserToken } from '../src/modules/auth/auth.repo';
import { loginAs, makeTestApp, seedUser, TEST_PASSWORD } from './helpers';

let app: FastifyInstance;
let db: Db;

beforeEach(async () => {
  ({ app, db } = await makeTestApp());
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const login = (email: string, password: string) =>
  app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } });

describe('login', () => {
  it('devolve a usuária e grava o cookie de sessão', async () => {
    await seedUser(db, { name: 'Julya', email: 'julya@browtique.test', screens: ['agenda'] });
    const res = await login('Julya@Browtique.test', TEST_PASSWORD);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      name: 'Julya',
      email: 'julya@browtique.test',
      role: 'user',
      screens: ['agenda'],
    });
    const sid = res.cookies.find((c) => c.name === 'sid');
    expect(sid?.httpOnly).toBe(true);
    expect(sid?.sameSite).toBe('Lax');
  });

  it('admin recebe todas as telas', async () => {
    await seedUser(db, { email: 'loren@browtique.test', role: 'admin' });
    const res = await login('loren@browtique.test', TEST_PASSWORD);
    expect(res.json().screens).toEqual(['agenda', 'clientes', 'ficha_clinica', 'servicos_horarios']);
  });

  it('recusa senha errada', async () => {
    await seedUser(db, { email: 'julya@browtique.test' });
    const res = await login('julya@browtique.test', 'senha-errada-999');
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({
      code: 'invalid_credentials',
      message: 'E-mail ou senha incorretos.',
    });
  });

  it('recusa usuária desativada', async () => {
    await seedUser(db, { email: 'julya@browtique.test', active: false });
    expect((await login('julya@browtique.test', TEST_PASSWORD)).statusCode).toBe(401);
  });

  it('recusa corpo que não é JSON', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'content-type': 'text/plain' },
      payload: 'email=x',
    });
    expect(res.statusCode).toBe(415);
    expect(res.json().code).toBe('bad_request');
  });
});

describe('sessão', () => {
  it('me sem cookie responde 401', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/auth/me' });
    expect(res.statusCode).toBe(401);
    expect(res.json().code).toBe('unauthorized');
  });

  it('logout invalida o cookie', async () => {
    await seedUser(db, { email: 'julya@browtique.test' });
    const cookie = await loginAs(app, 'julya@browtique.test');
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } });
    expect(me.statusCode).toBe(200);
    await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie }, payload: {} });
    const after = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } });
    expect(after.statusCode).toBe(401);
  });
});

describe('convite', () => {
  const accept = (token: string, password: string) =>
    app.inject({ method: 'POST', url: '/api/auth/accept-invite', payload: { token, password } });

  it('define a senha e já entra', async () => {
    const id = await seedUser(db, { email: 'julya@browtique.test', password: null });
    const token = await insertUserToken(db, id, 72);
    const res = await accept(token, 'nova-senha-123');
    expect(res.statusCode).toBe(200);
    expect(res.json().email).toBe('julya@browtique.test');
    expect(res.cookies.some((c) => c.name === 'sid')).toBe(true);
    expect((await login('julya@browtique.test', 'nova-senha-123')).statusCode).toBe(200);
  });

  it('não aceita o mesmo link duas vezes', async () => {
    const id = await seedUser(db, { email: 'julya@browtique.test', password: null });
    const token = await insertUserToken(db, id, 72);
    await accept(token, 'nova-senha-123');
    const res = await accept(token, 'outra-senha-123');
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('invalid_token');
  });

  it('não aceita link expirado', async () => {
    const id = await seedUser(db, { email: 'julya@browtique.test', password: null });
    const token = await insertUserToken(db, id, 72);
    await db.query(`UPDATE user_tokens SET expires_at = now() - interval '1 minute'`);
    expect((await accept(token, 'nova-senha-123')).statusCode).toBe(400);
  });

  it('exige senha de 8 caracteres', async () => {
    const id = await seedUser(db, { email: 'julya@browtique.test', password: null });
    const token = await insertUserToken(db, id, 72);
    const res = await accept(token, 'curta');
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({
      code: 'validation',
      message: 'A senha precisa ter pelo menos 8 caracteres.',
    });
  });
});
```

- [ ] **Step 3: Rodar e ver falhar**

Run: `npm test -w @browtique/api`
Expected: FAIL, os módulos de auth não existem.

- [ ] **Step 4: Implementar senha, tokens, auditoria e permissões básicas**

`apps/api/src/modules/auth/password.ts`:
```ts
import { hash, verify } from '@node-rs/argon2';

export const hashPassword = (password: string): Promise<string> => hash(password);

export const verifyPassword = (passwordHash: string, password: string): Promise<boolean> =>
  verify(passwordHash, password).catch(() => false);
```

`apps/api/src/modules/auth/tokens.ts`:
```ts
import { createHash, randomBytes } from 'node:crypto';

export const newToken = (): string => randomBytes(32).toString('base64url');

export const hashToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');
```

`apps/api/src/modules/audit/audit.repo.ts`:
```ts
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
```

`apps/api/src/modules/permissions/permissions.repo.ts`:
```ts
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
```

- [ ] **Step 5: Implementar repositório e serviço de auth**

`apps/api/src/modules/auth/auth.repo.ts`:
```ts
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
```

`apps/api/src/modules/auth/auth.service.ts`:
```ts
import type { Me } from '@browtique/shared';
import type { Config } from '../../config';
import type { Db } from '../../db/db';
import { AppError } from '../../http/errors';
import { screensFor } from '../permissions/permissions.repo';
import {
  consumeUserToken,
  deleteSession,
  deleteSessionsOf,
  findLoginUser,
  findSessionUser,
  insertSession,
  invalidateUserTokens,
  setPassword,
} from './auth.repo';
import { hashPassword, verifyPassword } from './password';

export async function login(db: Db, config: Config, email: string, password: string) {
  const user = await findLoginUser(db, email);
  const ok = user?.password_hash ? await verifyPassword(user.password_hash, password) : false;
  if (!user || !ok) {
    throw new AppError(401, 'invalid_credentials', 'E-mail ou senha incorretos.');
  }
  return insertSession(db, user.id, config.sessionDays);
}

export async function getSessionUser(db: Db, token: string): Promise<Me | null> {
  const user = await findSessionUser(db, token);
  if (!user) return null;
  return { ...user, screens: await screensFor(db, user.id, user.role) };
}

export async function logout(db: Db, token: string): Promise<void> {
  await deleteSession(db, token);
}

export async function acceptInvite(db: Db, config: Config, token: string, password: string) {
  const passwordHash = await hashPassword(password);
  const userId = await db.transaction(async (tx) => {
    const id = await consumeUserToken(tx, token);
    if (!id) {
      throw new AppError(
        400,
        'invalid_token',
        'Este link expirou ou já foi usado. Peça um novo para a administradora.',
      );
    }
    await setPassword(tx, id, passwordHash);
    await deleteSessionsOf(tx, id);
    await invalidateUserTokens(tx, id);
    return id;
  });
  return insertSession(db, userId, config.sessionDays);
}
```

- [ ] **Step 6: Implementar guards e rotas**

`apps/api/src/modules/auth/guards.ts`:
```ts
import type { Me, Screen } from '@browtique/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Db } from '../../db/db';
import { forbidden, unauthorized } from '../../http/errors';
import { getSessionUser } from './auth.service';

declare module 'fastify' {
  interface FastifyRequest {
    user: Me | null;
  }
}

export const SESSION_COOKIE = 'sid';

export function installAuth(app: FastifyInstance, db: Db): void {
  app.decorateRequest('user', null);
  app.addHook('onRequest', async (req) => {
    if (!req.url.startsWith('/api/')) return;
    const token = req.cookies[SESSION_COOKIE];
    req.user = token ? await getSessionUser(db, token) : null;
  });
}

export function requireAuth(req: FastifyRequest): Me {
  if (!req.user) throw unauthorized();
  return req.user;
}

export function requireAdmin(req: FastifyRequest): Me {
  const user = requireAuth(req);
  if (user.role !== 'admin') throw forbidden();
  return user;
}

export function requireScreen(req: FastifyRequest, screen: Screen): Me {
  const user = requireAuth(req);
  if (!user.screens.includes(screen)) throw forbidden();
  return user;
}
```

`apps/api/src/modules/auth/auth.routes.ts`:
```ts
import { acceptInviteSchema, loginSchema } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import type { Ctx } from '../../context';
import { acceptInvite, getSessionUser, login, logout } from './auth.service';
import { requireAuth, SESSION_COOKIE } from './guards';

const limited = { rateLimit: { max: 10, timeWindow: '1 minute' } };

export function registerAuthRoutes(app: FastifyInstance, { db, config }: Ctx): void {
  const cookieOptions = {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: config.cookieSecure,
    path: '/',
    maxAge: config.sessionDays * 24 * 60 * 60,
  };

  app.post('/api/auth/login', { config: limited }, async (req, reply) => {
    const body = loginSchema.parse(req.body);
    const token = await login(db, config, body.email, body.password);
    reply.setCookie(SESSION_COOKIE, token, cookieOptions);
    return getSessionUser(db, token);
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (token) await logout(db, token);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/api/auth/me', async (req) => requireAuth(req));

  app.post('/api/auth/accept-invite', { config: limited }, async (req, reply) => {
    const body = acceptInviteSchema.parse(req.body);
    const token = await acceptInvite(db, config, body.token, body.password);
    reply.setCookie(SESSION_COOKIE, token, cookieOptions);
    return getSessionUser(db, token);
  });
}
```

Em `apps/api/src/app.ts`, trocar o trecho
```ts
  const ctx = { db, config };
  void ctx;
```
por
```ts
  installAuth(app, db);
  const ctx: Ctx = { db, config };
  registerAuthRoutes(app, ctx);
```
e acrescentar os imports:
```ts
import type { Ctx } from './context';
import { registerAuthRoutes } from './modules/auth/auth.routes';
import { installAuth } from './modules/auth/guards';
```

- [ ] **Step 7: Rodar e ver passar**

Run: `npm test -w @browtique/api` e `npm run typecheck -w @browtique/api`
Expected: todos os testes PASS.

- [ ] **Step 8: Commit**

```bash
git add apps/api
git commit -m "feat(api): login, sessão por cookie e aceite de convite"
```

---

### Task 5: Gestão de usuárias (somente Admin)

**Files:**
- Create: `apps/api/src/modules/users/users.repo.ts`, `users.service.ts`, `users.routes.ts`
- Modify: `apps/api/src/app.ts`
- Test: `apps/api/test/users.test.ts`

**Interfaces:**
- Consumes: `requireAdmin`, `insertUserToken`, `deleteSessionsOf`, `writeAudit` e `AppError`/`notFound` (Tasks 3 e 4).
- Produces:
  - `listUsers(db): Promise<UserSummary[]>`, `findUser(db, id): Promise<UserSummary | null>`.
  - `createUser(db, config, actorId: string | null, input): Promise<{ user: UserSummary; inviteUrl: string }>`.
  - `updateUser(db, actorId, id, input): Promise<UserSummary>`.
  - `createResetLink(db, config, actorId, id): Promise<{ inviteUrl: string }>`.
  - `registerUserRoutes(app, ctx)`.
  - Rotas:
    - `GET /api/users`
    - `POST /api/users` (201)
    - `PATCH /api/users/:id`
    - `POST /api/users/:id/reset-link`

- [ ] **Step 1: Escrever o teste que falha**

`apps/api/test/users.test.ts`:
```ts
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import { loginAs, makeTestApp, seedUser, TEST_PASSWORD } from './helpers';

let app: FastifyInstance;
let db: Db;
let admin: string;
let adminId: string;

beforeEach(async () => {
  ({ app, db } = await makeTestApp());
  adminId = await seedUser(db, { name: 'Loren', email: 'loren@browtique.test', role: 'admin' });
  admin = await loginAs(app, 'loren@browtique.test');
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const tokenFrom = (inviteUrl: string) => inviteUrl.split('/convite/')[1]!;

describe('acesso', () => {
  it('sem login responde 401 e usuária comum responde 403', async () => {
    await seedUser(db, { email: 'julya@browtique.test' });
    const julya = await loginAs(app, 'julya@browtique.test');
    expect((await app.inject({ method: 'GET', url: '/api/users' })).statusCode).toBe(401);
    const res = await app.inject({ method: 'GET', url: '/api/users', headers: { cookie: julya } });
    expect(res.statusCode).toBe(403);
  });
});

describe('criar usuária', () => {
  it('devolve a usuária e o link de convite', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/users',
      headers: { cookie: admin },
      payload: { name: 'Julya', email: 'Julya@Browtique.test', role: 'user' },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.user).toMatchObject({ name: 'Julya', email: 'julya@browtique.test', hasPassword: false });
    expect(body.inviteUrl).toMatch(/^http:\/\/app\.test\/convite\/[\w-]{43}$/);

    const accept = await app.inject({
      method: 'POST',
      url: '/api/auth/accept-invite',
      payload: { token: tokenFrom(body.inviteUrl), password: 'senha-da-julya' },
    });
    expect(accept.statusCode).toBe(200);
  });

  it('recusa e-mail repetido', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/users',
      headers: { cookie: admin },
      payload: { name: 'Outra', email: 'LOREN@browtique.test', role: 'user' },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('email_taken');
  });

  it('lista as usuárias por nome', async () => {
    await seedUser(db, { name: 'Ana', email: 'ana@browtique.test' });
    const res = await app.inject({ method: 'GET', url: '/api/users', headers: { cookie: admin } });
    expect(res.json().map((u: { name: string }) => u.name)).toEqual(['Ana', 'Loren']);
  });
});

describe('alterar usuária', () => {
  it('desativar derruba a sessão e bloqueia o login', async () => {
    const id = await seedUser(db, { email: 'julya@browtique.test' });
    const julya = await loginAs(app, 'julya@browtique.test');
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/users/${id}`,
      headers: { cookie: admin },
      payload: { active: false },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().active).toBe(false);
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: julya } });
    expect(me.statusCode).toBe(401);
    const again = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'julya@browtique.test', password: TEST_PASSWORD },
    });
    expect(again.statusCode).toBe(401);
  });

  it('não deixa remover a última admin', async () => {
    for (const payload of [{ role: 'user' }, { active: false }]) {
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/users/${adminId}`,
        headers: { cookie: admin },
        payload,
      });
      expect(res.statusCode).toBe(409);
      expect(res.json()).toEqual({
        code: 'last_admin',
        message: 'É preciso manter pelo menos uma administradora ativa.',
      });
    }
  });

  it('permite rebaixar uma admin quando existe outra', async () => {
    const otherId = await seedUser(db, { email: 'julya@browtique.test', role: 'admin' });
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/users/${otherId}`,
      headers: { cookie: admin },
      payload: { role: 'user' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().role).toBe('user');
  });

  it('recusa id inválido', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/users/abc',
      headers: { cookie: admin },
      payload: { active: false },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('validation');
  });

  it('responde 404 para usuária que não existe', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/users/3f1c2a4e-8b6d-4c2a-9f1e-2b3c4d5e6f70',
      headers: { cookie: admin },
      payload: { active: false },
    });
    expect(res.statusCode).toBe(404);
  });
});

describe('redefinir senha', () => {
  it('gera link que troca a senha', async () => {
    const id = await seedUser(db, { email: 'julya@browtique.test' });
    const res = await app.inject({
      method: 'POST',
      url: `/api/users/${id}/reset-link`,
      headers: { cookie: admin },
      payload: {},
    });
    expect(res.statusCode).toBe(200);
    await app.inject({
      method: 'POST',
      url: '/api/auth/accept-invite',
      payload: { token: tokenFrom(res.json().inviteUrl), password: 'senha-nova-456' },
    });
    expect(await loginAs(app, 'julya@browtique.test', 'senha-nova-456')).toMatch(/^sid=/);
  });

  it('grava auditoria da criação', async () => {
    await app.inject({
      method: 'POST',
      url: '/api/users',
      headers: { cookie: admin },
      payload: { name: 'Julya', email: 'julya@browtique.test', role: 'user' },
    });
    const { rows } = await db.query<{ actor_user_id: string; action: string }>(
      'SELECT actor_user_id, action FROM audit_log',
    );
    expect(rows).toEqual([{ actor_user_id: adminId, action: 'user.created' }]);
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -w @browtique/api -- users`
Expected: FAIL com 404 nas rotas `/api/users`.

- [ ] **Step 3: Implementar**

`apps/api/src/modules/users/users.repo.ts`:
```ts
import type { CreateUserInput, Role, UpdateUserInput, UserSummary } from '@browtique/shared';
import type { Db } from '../../db/db';

interface UserRow {
  id: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
  has_password: boolean;
  created_at: Date;
}

const COLUMNS =
  'id, name, email, role, active, password_hash IS NOT NULL AS has_password, created_at';

const toSummary = (r: UserRow): UserSummary => ({
  id: r.id,
  name: r.name,
  email: r.email,
  role: r.role,
  active: r.active,
  hasPassword: r.has_password,
  createdAt: new Date(r.created_at).toISOString(),
});

export async function listUsers(db: Db): Promise<UserSummary[]> {
  const { rows } = await db.query<UserRow>(`SELECT ${COLUMNS} FROM users ORDER BY lower(name)`);
  return rows.map(toSummary);
}

export async function findUser(db: Db, id: string): Promise<UserSummary | null> {
  const { rows } = await db.query<UserRow>(`SELECT ${COLUMNS} FROM users WHERE id = $1`, [id]);
  return rows[0] ? toSummary(rows[0]) : null;
}

export async function emailExists(db: Db, email: string): Promise<boolean> {
  const { rows } = await db.query('SELECT 1 FROM users WHERE lower(email) = lower($1)', [email]);
  return rows.length > 0;
}

export async function insertUser(db: Db, input: CreateUserInput): Promise<UserSummary> {
  const { rows } = await db.query<UserRow>(
    `INSERT INTO users (name, email, role) VALUES ($1, $2, $3) RETURNING ${COLUMNS}`,
    [input.name, input.email, input.role],
  );
  return toSummary(rows[0]!);
}

/** Bloqueia as outras admins ativas até o fim da transação e devolve quantas são. */
export async function lockOtherActiveAdmins(db: Db, excludeId: string): Promise<number> {
  const { rows } = await db.query(
    `SELECT id FROM users WHERE role = 'admin' AND active AND id <> $1 FOR UPDATE`,
    [excludeId],
  );
  return rows.length;
}

export async function setUserFields(db: Db, id: string, input: UpdateUserInput): Promise<void> {
  await db.query(
    `UPDATE users SET role = COALESCE($2::text, role), active = COALESCE($3::boolean, active)
      WHERE id = $1`,
    [id, input.role ?? null, input.active ?? null],
  );
}
```

`apps/api/src/modules/users/users.service.ts`:
```ts
import type { CreateUserInput, UpdateUserInput, UserSummary } from '@browtique/shared';
import type { Config } from '../../config';
import type { Db } from '../../db/db';
import { AppError, notFound } from '../../http/errors';
import { writeAudit } from '../audit/audit.repo';
import { deleteSessionsOf, insertUserToken } from '../auth/auth.repo';
import {
  emailExists,
  findUser,
  insertUser,
  lockOtherActiveAdmins,
  setUserFields,
} from './users.repo';

export const inviteUrl = (config: Config, token: string) => `${config.appUrl}/convite/${token}`;

export async function createUser(
  db: Db,
  config: Config,
  actorId: string | null,
  input: CreateUserInput,
): Promise<{ user: UserSummary; inviteUrl: string }> {
  if (await emailExists(db, input.email)) {
    throw new AppError(409, 'email_taken', 'Já existe uma usuária com este e-mail.');
  }
  return db.transaction(async (tx) => {
    const user = await insertUser(tx, input);
    const token = await insertUserToken(tx, user.id, config.inviteHours);
    await writeAudit(tx, {
      actorUserId: actorId,
      action: 'user.created',
      target: user.id,
      details: { email: user.email, role: user.role },
    });
    return { user, inviteUrl: inviteUrl(config, token) };
  });
}

export async function updateUser(
  db: Db,
  actorId: string,
  id: string,
  input: UpdateUserInput,
): Promise<UserSummary> {
  return db.transaction(async (tx) => {
    const current = await findUser(tx, id);
    if (!current) throw notFound('Usuária');
    const losesAdmin =
      current.role === 'admin' &&
      current.active &&
      (input.role === 'user' || input.active === false);
    if (losesAdmin && (await lockOtherActiveAdmins(tx, id)) === 0) {
      throw new AppError(
        409,
        'last_admin',
        'É preciso manter pelo menos uma administradora ativa.',
      );
    }
    await setUserFields(tx, id, input);
    if (input.active === false) await deleteSessionsOf(tx, id);
    await writeAudit(tx, { actorUserId: actorId, action: 'user.updated', target: id, details: input });
    return (await findUser(tx, id))!;
  });
}

export async function createResetLink(
  db: Db,
  config: Config,
  actorId: string,
  id: string,
): Promise<{ inviteUrl: string }> {
  const user = await findUser(db, id);
  if (!user || !user.active) throw notFound('Usuária');
  const token = await insertUserToken(db, id, config.inviteHours);
  await writeAudit(db, { actorUserId: actorId, action: 'user.reset_link', target: id });
  return { inviteUrl: inviteUrl(config, token) };
}
```

`apps/api/src/modules/users/users.routes.ts`:
```ts
import { createUserSchema, updateUserSchema } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../context';
import { requireAdmin } from '../auth/guards';
import { listUsers } from './users.repo';
import { createResetLink, createUser, updateUser } from './users.service';

const idParams = z.object({ id: z.uuid('Usuária inválida.') });

export function registerUserRoutes(app: FastifyInstance, { db, config }: Ctx): void {
  app.get('/api/users', async (req) => {
    requireAdmin(req);
    return listUsers(db);
  });

  app.post('/api/users', async (req, reply) => {
    const actor = requireAdmin(req);
    const body = createUserSchema.parse(req.body);
    const result = await createUser(db, config, actor.id, body);
    return reply.status(201).send(result);
  });

  app.patch('/api/users/:id', async (req) => {
    const actor = requireAdmin(req);
    const { id } = idParams.parse(req.params);
    return updateUser(db, actor.id, id, updateUserSchema.parse(req.body));
  });

  app.post('/api/users/:id/reset-link', async (req) => {
    const actor = requireAdmin(req);
    const { id } = idParams.parse(req.params);
    return createResetLink(db, config, actor.id, id);
  });
}
```

Em `apps/api/src/app.ts`, depois de `registerAuthRoutes(app, ctx);`, acrescentar:
```ts
  registerUserRoutes(app, ctx);
```
com o import:
```ts
import { registerUserRoutes } from './modules/users/users.routes';
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npm test -w @browtique/api` e `npm run typecheck -w @browtique/api`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api
git commit -m "feat(api): gestão de usuárias com convite, desativação e trava da última admin"
```

---

### Task 6: Tela de permissões na API

**Files:**
- Create: `apps/api/src/modules/permissions/permissions.service.ts`, `permissions.routes.ts`
- Modify: `apps/api/src/app.ts`
- Test: `apps/api/test/permissions.test.ts`

**Interfaces:**
- Consumes: `listUsers`, `findUser`, `addPermission`, `removePermission`, `listAllPermissions`, `writeAudit`, `requireAdmin` e `requireScreen`.
- Produces:
  - `getPermissionsView(db): Promise<PermissionsView>`.
  - `setPermission(db, actorId, input: SetPermissionInput): Promise<void>`.
  - `registerPermissionRoutes(app, ctx)`.
  - Rotas `GET /api/permissions` e `PUT /api/permissions`, ambas devolvendo `PermissionsView`.

- [ ] **Step 1: Escrever o teste que falha**

`apps/api/test/permissions.test.ts`:
```ts
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import { requireScreen } from '../src/modules/auth/guards';
import { loginAs, makeTestApp, seedUser } from './helpers';

let app: FastifyInstance;
let db: Db;
let admin: string;
let adminId: string;
let julyaId: string;

beforeEach(async () => {
  ({ app, db } = await makeTestApp());
  app.get('/api/_teste/clientes', async (req) => {
    requireScreen(req, 'clientes');
    return { ok: true };
  });
  adminId = await seedUser(db, { name: 'Loren', email: 'loren@browtique.test', role: 'admin' });
  julyaId = await seedUser(db, { name: 'Julya', email: 'julya@browtique.test', screens: ['agenda'] });
  admin = await loginAs(app, 'loren@browtique.test');
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const toggle = (cookie: string, userId: string, screen: string, enabled: boolean) =>
  app.inject({
    method: 'PUT',
    url: '/api/permissions',
    headers: { cookie },
    payload: { userId, screen, enabled },
  });

describe('GET /api/permissions', () => {
  it('mostra a grade com telas e usuárias', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/permissions', headers: { cookie: admin } });
    expect(res.statusCode).toBe(200);
    const view = res.json();
    expect(view.screens[0]).toEqual({ id: 'agenda', label: 'Agenda' });
    expect(view.users).toEqual([
      { id: julyaId, name: 'Julya', role: 'user', active: true, screens: ['agenda'] },
      {
        id: adminId,
        name: 'Loren',
        role: 'admin',
        active: true,
        screens: ['agenda', 'clientes', 'ficha_clinica', 'servicos_horarios'],
      },
    ]);
  });

  it('usuária comum não abre a grade', async () => {
    const julya = await loginAs(app, 'julya@browtique.test');
    const res = await app.inject({ method: 'GET', url: '/api/permissions', headers: { cookie: julya } });
    expect(res.statusCode).toBe(403);
  });
});

describe('PUT /api/permissions', () => {
  it('liga e desliga a tela com efeito na próxima requisição', async () => {
    const julya = await loginAs(app, 'julya@browtique.test');
    const get = () =>
      app.inject({ method: 'GET', url: '/api/_teste/clientes', headers: { cookie: julya } });

    expect((await get()).statusCode).toBe(403);

    const on = await toggle(admin, julyaId, 'clientes', true);
    expect(on.statusCode).toBe(200);
    expect(on.json().users[0].screens).toEqual(['agenda', 'clientes']);
    expect((await get()).statusCode).toBe(200);

    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: julya } });
    expect(me.json().screens).toEqual(['agenda', 'clientes']);

    await toggle(admin, julyaId, 'clientes', false);
    expect((await get()).statusCode).toBe(403);
  });

  it('ligar duas vezes não duplica', async () => {
    await toggle(admin, julyaId, 'agenda', true);
    const { rows } = await db.query('SELECT 1 FROM user_permissions WHERE user_id = $1', [julyaId]);
    expect(rows).toHaveLength(1);
  });

  it('não mexe em permissões de admin', async () => {
    const res = await toggle(admin, adminId, 'agenda', false);
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('admin_has_all');
  });

  it('usuária comum não altera permissões', async () => {
    const julya = await loginAs(app, 'julya@browtique.test');
    expect((await toggle(julya, julyaId, 'clientes', true)).statusCode).toBe(403);
  });

  it('registra a mudança na auditoria', async () => {
    await toggle(admin, julyaId, 'clientes', true);
    const { rows } = await db.query<{ actor_user_id: string; target: string; details: unknown }>(
      `SELECT actor_user_id, target, details FROM audit_log WHERE action = 'permission.changed'`,
    );
    expect(rows).toEqual([
      { actor_user_id: adminId, target: julyaId, details: { screen: 'clientes', enabled: true } },
    ]);
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -w @browtique/api -- permissions`
Expected: FAIL com 404 em `/api/permissions`.

- [ ] **Step 3: Implementar**

`apps/api/src/modules/permissions/permissions.service.ts`:
```ts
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
```

`apps/api/src/modules/permissions/permissions.routes.ts`:
```ts
import { setPermissionSchema } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import type { Ctx } from '../../context';
import { requireAdmin } from '../auth/guards';
import { getPermissionsView, setPermission } from './permissions.service';

export function registerPermissionRoutes(app: FastifyInstance, { db }: Ctx): void {
  app.get('/api/permissions', async (req) => {
    requireAdmin(req);
    return getPermissionsView(db);
  });

  app.put('/api/permissions', async (req) => {
    const actor = requireAdmin(req);
    await setPermission(db, actor.id, setPermissionSchema.parse(req.body));
    return getPermissionsView(db);
  });
}
```

Em `apps/api/src/app.ts`, depois de `registerUserRoutes(app, ctx);`, acrescentar:
```ts
  registerPermissionRoutes(app, ctx);
```
com o import:
```ts
import { registerPermissionRoutes } from './modules/permissions/permissions.routes';
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npm test -w @browtique/api` e `npm run typecheck -w @browtique/api`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api
git commit -m "feat(api): grade de permissões por tela com auditoria"
```

---

### Task 7: Servidor, primeira admin, arquivos do frontend e README

**Files:**
- Create: `apps/api/src/server.ts`, `apps/api/src/scripts/create-admin.ts`, `apps/api/.env.example`, `README.md`
- Modify: `apps/api/src/app.ts`, `apps/api/src/http/errors.ts`
- Test: `apps/api/test/static.test.ts`

**Interfaces:**
- Consumes: `buildApp`, `createDbFromEnv`, `migrate`, `loadConfig` e `createUser`.
- Produces:
  - `npm run create-admin -w @browtique/api -- "<nome>" <email> [senha]`.
  - Com `config.webDistDir` definido, a API serve o SPA, e qualquer rota fora de `/api/` devolve `index.html`.

- [ ] **Step 1: Escrever o teste que falha**

`apps/api/test/static.test.ts`:
```ts
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { makeTestApp, testConfig } from './helpers';

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
});

describe('frontend estático', () => {
  it('devolve index.html para rotas do app e JSON para rotas da API', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'browtique-web-'));
    await writeFile(path.join(dir, 'index.html'), '<!doctype html><title>Browtique</title>');
    const { app, db } = await makeTestApp({ ...testConfig, webDistDir: dir });
    cleanup = async () => {
      await app.close();
      await db.close();
      await rm(dir, { recursive: true, force: true });
    };

    const page = await app.inject({ method: 'GET', url: '/usuarias' });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('<title>Browtique</title>');

    const api = await app.inject({ method: 'GET', url: '/api/nao-existe' });
    expect(api.statusCode).toBe(404);
    expect(api.json().code).toBe('not_found');
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -w @browtique/api -- static`
Expected: FAIL, `/usuarias` responde 404.

- [ ] **Step 3: Implementar a entrega do frontend**

Em `apps/api/src/http/errors.ts`, trocar o `setNotFoundHandler` por:
```ts
  app.setNotFoundHandler((req, reply) => {
    if (spaFallback && !req.url.startsWith('/api/') && req.method === 'GET') {
      return reply.sendFile('index.html');
    }
    return reply.status(404).send({ code: 'not_found', message: 'Rota não encontrada.' });
  });
```
e mudar a assinatura para:
```ts
export function installErrorHandler(app: FastifyInstance, spaFallback = false): void {
```

Em `apps/api/src/app.ts`, trocar `installErrorHandler(app);` por:
```ts
  if (config.webDistDir) {
    await app.register(fastifyStatic, { root: config.webDistDir });
  }
  installErrorHandler(app, Boolean(config.webDistDir));
```
com o import:
```ts
import fastifyStatic from '@fastify/static';
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npm test -w @browtique/api`
Expected: PASS.

- [ ] **Step 5: Criar servidor, script da primeira admin e exemplo de ambiente**

`apps/api/src/server.ts`:
```ts
import { buildApp } from './app';
import { loadConfig } from './config';
import { createDbFromEnv } from './db/db';
import { migrate } from './db/migrate';

const config = loadConfig();
const db = await createDbFromEnv();
await migrate(db);
const app = await buildApp({ db, config, logger: true });
await app.listen({ port: Number(process.env.PORT ?? 3333), host: '0.0.0.0' });
```

`apps/api/src/scripts/create-admin.ts`:
```ts
import { createUserSchema, passwordSchema } from '@browtique/shared';
import { loadConfig } from '../config';
import { createDbFromEnv } from '../db/db';
import { migrate } from '../db/migrate';
import { setPassword } from '../modules/auth/auth.repo';
import { hashPassword } from '../modules/auth/password';
import { createUser } from '../modules/users/users.service';

const [name, email, password] = process.argv.slice(2);
if (!name || !email) {
  console.error('Uso: npm run create-admin -w @browtique/api -- "Nome" email@exemplo.com [senha]');
  process.exit(1);
}

const db = await createDbFromEnv();
try {
  await migrate(db);
  const input = createUserSchema.parse({ name, email, role: 'admin' });
  const { user, inviteUrl } = await createUser(db, loadConfig(), null, input);
  if (password) {
    await setPassword(db, user.id, await hashPassword(passwordSchema.parse(password)));
    console.log(`Admin ${user.email} criada com senha.`);
  } else {
    console.log(`Admin ${user.email} criada. Link para criar a senha (72 h):\n${inviteUrl}`);
  }
} finally {
  await db.close();
}
```

`apps/api/.env.example`:
```
# Sem DATABASE_URL, a API usa PGlite em ./.data/pglite
# DATABASE_URL=postgresql://postgres.<projeto>:<senha>@aws-0-sa-east-1.pooler.supabase.com:5432/postgres
APP_URL=http://localhost:5173
# Em produção:
# NODE_ENV=production
# WEB_DIST_DIR=../web/dist
# PORT=3333
```

- [ ] **Step 6: Conferir na mão**

Run: `npm run create-admin -w @browtique/api -- "Loren" loren@browtique.test senha-local-123`
Expected: `Admin loren@browtique.test criada com senha.`

Run em segundo plano: `npm run dev -w @browtique/api`. Depois:
`curl -s -c cookies.txt -H "content-type: application/json" -d '{"email":"loren@browtique.test","password":"senha-local-123"}' http://localhost:3333/api/auth/login`
Expected: JSON com `"role":"admin"`.

Parar o servidor e apagar `cookies.txt`.

- [ ] **Step 7: Escrever o README**

`README.md`:
````markdown
# Browtique CRM

Sistema de gestão da Browtique — Sobrancelhas & Estética.
Especificação: `docs/superpowers/specs/2026-12-07-browtique-crm-fase1-design.md`.

## Rodar localmente

Requisito: Node 24.

```
npm install
npm run create-admin -w @browtique/api -- "Loren" loren@browtique.test senha-local-123
npm run dev
```

Abra http://localhost:5173. Sem `DATABASE_URL`, os dados ficam em `apps/api/.data/pglite`.

## Testes

```
npm test           # unitários e integração
npm run typecheck
npm run e2e        # ponta a ponta (Playwright)
```

## Produção (Railway ou Render + Supabase)

1. No Supabase, crie um projeto e copie a connection string do **Session pooler** (porta 5432).
2. No Railway/Render, crie um serviço a partir deste repositório:
   - Build: `npm ci && npm run build`
   - Start: `npm start`
   - Variáveis:
     - `DATABASE_URL` (do Supabase)
     - `NODE_ENV=production`
     - `APP_URL=https://<domínio do serviço>`
     - `WEB_DIST_DIR=../web/dist`
3. Crie a primeira admin rodando, com as mesmas variáveis:
   `npm run create-admin -w @browtique/api -- "Loren" <email>`
   O comando imprime o link para ela criar a senha.

As migrações rodam sozinhas quando o servidor inicia.
````

- [ ] **Step 8: Commit**

```bash
git add apps/api README.md
git commit -m "feat(api): servidor, script da primeira admin e entrega do frontend"
```

---

### Task 8: Base do frontend, login e aceite de convite

**Files:**
- Create: `apps/web/package.json`, `apps/web/tsconfig.json`, `apps/web/vite.config.ts`, `apps/web/index.html`
- Create: `apps/web/public/manifest.webmanifest`, `apps/web/public/icon.svg`
- Create: `apps/web/src/main.tsx`, `index.css`, `api.ts`, `auth.tsx`, `menu.ts`, `App.tsx`
- Create: `apps/web/src/components/ui.tsx`, `apps/web/src/components/Layout.tsx`
- Create: `apps/web/src/pages/LoginPage.tsx`, `AcceptInvitePage.tsx`, `HomePage.tsx`, `ComingSoonPage.tsx`
- Test: `apps/web/src/menu.test.ts`

**Interfaces:**
- Consumes: `Me`, `SCREEN_LABELS`, `Screen` e `ApiErrorBody` do shared. Rotas `/api/auth/*`.
- Produces:
  - `api<T>(path, { method?, body? }): Promise<T>`, `class ApiError(status, code, message)`, `errorMessage(err): string`.
  - `AuthProvider`, `useAuth(): { me, loading, setMe, refresh, logout }`.
  - `SCREEN_PATHS: Record<Screen, string>`, `buildMenu(me): { to, label }[]`.
  - Componentes `AuthCard`, `Field`, `Button`, `Alert`.

- [ ] **Step 1: Criar o pacote web**

`apps/web/package.json`:
```json
{
  "name": "@browtique/web",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "test": "vitest run",
    "typecheck": "tsc -p ."
  },
  "dependencies": {
    "@browtique/shared": "*"
  }
}
```

Run: `npm install -w @browtique/web react react-dom react-router`
Run: `npm install -D -w @browtique/web vite @vitejs/plugin-react tailwindcss @tailwindcss/vite @types/react @types/react-dom`

Conferir os exports do React Router 8 antes de usar:
Run: `node -e "import('react-router').then(m=>console.log(['BrowserRouter','Routes','Route','Navigate','NavLink','Link','Outlet','useNavigate','useParams','useLocation'].map(k=>k+':'+(k in m)).join(' ')))"` (de dentro de `apps/web`)
Expected: todos `true`. Se algum faltar, consultar o changelog do React Router 8 e ajustar os imports dos Steps seguintes.

`apps/web/tsconfig.json`:
```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "jsx": "react-jsx",
    "lib": ["ES2023", "DOM", "DOM.Iterable"],
    "types": ["vite/client"]
  },
  "include": ["src", "vite.config.ts"]
}
```

`apps/web/vite.config.ts`:
```ts
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': 'http://localhost:3333' },
  },
});
```

`apps/web/index.html`:
```html
<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <meta name="theme-color" content="#6b4430" />
    <link rel="manifest" href="/manifest.webmanifest" />
    <link rel="icon" href="/icon.svg" type="image/svg+xml" />
    <title>Browtique</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

`apps/web/public/manifest.webmanifest`:
```json
{
  "name": "Browtique",
  "short_name": "Browtique",
  "start_url": "/",
  "display": "standalone",
  "background_color": "#faf6f1",
  "theme_color": "#6b4430",
  "icons": [{ "src": "/icon.svg", "sizes": "any", "type": "image/svg+xml", "purpose": "any" }]
}
```

`apps/web/public/icon.svg`:
```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="112" fill="#6b4430"/>
  <text x="256" y="345" text-anchor="middle" font-family="Georgia, serif" font-size="300" fill="#faf6f1">B</text>
</svg>
```

- [ ] **Step 2: Escrever o teste que falha**

`apps/web/src/menu.test.ts`:
```ts
import type { Me } from '@browtique/shared';
import { describe, expect, it } from 'vitest';
import { buildMenu } from './menu';

const base: Me = { id: '1', name: 'Julya', email: 'j@b.com', role: 'user', screens: [] };

describe('buildMenu', () => {
  it('usuária sem telas vê só o Início', () => {
    expect(buildMenu(base)).toEqual([{ to: '/', label: 'Início' }]);
  });

  it('mostra só as telas liberadas, na ordem padrão', () => {
    const menu = buildMenu({ ...base, screens: ['agenda', 'clientes'] });
    expect(menu.map((m) => m.to)).toEqual(['/', '/agenda', '/clientes']);
  });

  it('admin vê também usuárias e permissões', () => {
    const menu = buildMenu({ ...base, role: 'admin', screens: [] });
    expect(menu.map((m) => m.label)).toEqual(['Início', 'Usuárias', 'Permissões']);
  });
});
```

- [ ] **Step 3: Rodar e ver falhar**

Run: `npm test -w @browtique/web`
Expected: FAIL, `./menu` não existe.

- [ ] **Step 4: Implementar o menu, o cliente HTTP e a sessão**

`apps/web/src/menu.ts`:
```ts
import { SCREEN_LABELS, type Me, type Screen } from '@browtique/shared';

export interface MenuItem {
  to: string;
  label: string;
}

export const SCREEN_PATHS: Record<Screen, string> = {
  agenda: '/agenda',
  clientes: '/clientes',
  ficha_clinica: '/ficha-clinica',
  servicos_horarios: '/servicos',
};

export function buildMenu(me: Me): MenuItem[] {
  const items: MenuItem[] = [{ to: '/', label: 'Início' }];
  for (const screen of me.screens) {
    items.push({ to: SCREEN_PATHS[screen], label: SCREEN_LABELS[screen] });
  }
  if (me.role === 'admin') {
    items.push({ to: '/usuarias', label: 'Usuárias' }, { to: '/permissoes', label: 'Permissões' });
  }
  return items;
}
```

`apps/web/src/api.ts`:
```ts
import type { ApiErrorBody } from '@browtique/shared';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(
  path: string,
  options: { method?: 'GET' | 'POST' | 'PUT' | 'PATCH'; body?: unknown } = {},
): Promise<T> {
  const method = options.method ?? 'GET';
  const hasBody = method !== 'GET';
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: hasBody ? { 'Content-Type': 'application/json' } : undefined,
      body: hasBody ? JSON.stringify(options.body ?? {}) : undefined,
    });
  } catch {
    throw new ApiError(0, 'offline', 'Sem conexão. Verifique a internet e tente de novo.');
  }
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const body = (data ?? {}) as Partial<ApiErrorBody>;
    throw new ApiError(
      res.status,
      body.code ?? 'internal',
      body.message ?? 'Erro inesperado. Tente novamente.',
    );
  }
  return data as T;
}

export function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Erro inesperado. Tente novamente.';
}
```

`apps/web/src/auth.tsx`:
```tsx
import type { Me } from '@browtique/shared';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { api, ApiError } from './api';

interface AuthState {
  me: Me | null;
  loading: boolean;
  setMe: (me: Me | null) => void;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      setMe(await api<Me>('/auth/me'));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setMe(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const logout = useCallback(async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    setMe(null);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const value = useMemo(
    () => ({ me, loading, setMe, refresh, logout }),
    [me, loading, refresh, logout],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth precisa estar dentro de AuthProvider');
  return ctx;
}
```

- [ ] **Step 5: Rodar e ver passar**

Run: `npm test -w @browtique/web`
Expected: 3 testes PASS.

- [ ] **Step 6: Implementar estilos, componentes e páginas**

`apps/web/src/index.css`:
```css
@import "tailwindcss";

@theme {
  --color-cacau: #6b4430;
  --color-cacau-escuro: #4e3022;
  --color-creme: #faf6f1;
  --color-areia: #eadfd3;
}

body {
  @apply bg-creme text-stone-800 antialiased;
}
```

`apps/web/src/components/ui.tsx`:
```tsx
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';

export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-sm ring-1 ring-areia">
        <p className="font-serif text-2xl text-cacau">Browtique</p>
        <h1 className="mt-1 mb-6 text-lg font-medium">{title}</h1>
        {children}
      </div>
    </main>
  );
}

export function Field({
  label,
  ...props
}: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="mb-4 block text-sm">
      <span className="mb-1 block font-medium text-stone-700">{label}</span>
      <input
        className="w-full rounded-lg border border-areia bg-white px-3 py-2 outline-none focus:border-cacau focus:ring-2 focus:ring-cacau/20"
        {...props}
      />
    </label>
  );
}

export function Button({
  variant = 'primary',
  className = '',
  ...props
}: { variant?: 'primary' | 'ghost' } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const styles =
    variant === 'primary'
      ? 'bg-cacau text-white hover:bg-cacau-escuro'
      : 'text-cacau ring-1 ring-areia hover:bg-areia/50';
  return (
    <button
      className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50 ${styles} ${className}`}
      {...props}
    />
  );
}

export function Alert({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
      {children}
    </p>
  );
}
```

`apps/web/src/components/Layout.tsx`:
```tsx
import { useEffect } from 'react';
import { Navigate, NavLink, Outlet, useLocation } from 'react-router';
import { useAuth } from '../auth';
import { buildMenu } from '../menu';

export function Layout() {
  const { me, loading, refresh, logout } = useAuth();
  const location = useLocation();

  useEffect(() => {
    void refresh();
  }, [location.pathname, refresh]);

  if (loading) return <p className="p-8 text-stone-500">Carregando…</p>;
  if (!me) return <Navigate to="/login" replace />;

  return (
    <div className="min-h-dvh md:flex">
      <nav className="border-b border-areia bg-white md:min-h-dvh md:w-56 md:border-r md:border-b-0">
        <div className="flex items-center justify-between p-4 md:block">
          <p className="font-serif text-xl text-cacau">Browtique</p>
          <p className="text-xs text-stone-500 md:mt-1">{me.name}</p>
        </div>
        <ul className="flex gap-1 overflow-x-auto px-2 pb-2 md:flex-col md:pb-0">
          {buildMenu(me).map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `block whitespace-nowrap rounded-lg px-3 py-2 text-sm ${
                    isActive ? 'bg-areia font-medium text-cacau-escuro' : 'hover:bg-areia/50'
                  }`
                }
              >
                {item.label}
              </NavLink>
            </li>
          ))}
          <li>
            <button
              onClick={() => void logout()}
              className="block w-full whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm text-stone-500 hover:bg-areia/50"
            >
              Sair
            </button>
          </li>
        </ul>
      </nav>
      <main className="flex-1 p-4 md:p-8">
        <Outlet />
      </main>
    </div>
  );
}
```

`apps/web/src/pages/LoginPage.tsx`:
```tsx
import type { Me } from '@browtique/shared';
import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { Alert, AuthCard, Button, Field } from '../components/ui';

export function LoginPage() {
  const { me, setMe } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (me) return <Navigate to="/" replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setMe(await api<Me>('/auth/login', { method: 'POST', body: { email, password } }));
      navigate('/', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Entrar">
      <form onSubmit={onSubmit}>
        {error && <Alert>{error}</Alert>}
        <Field
          label="E-mail"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Field
          label="Senha"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <Button type="submit" disabled={busy} className="w-full">
          {busy ? 'Entrando…' : 'Entrar'}
        </Button>
      </form>
    </AuthCard>
  );
}
```

`apps/web/src/pages/AcceptInvitePage.tsx`:
```tsx
import type { Me } from '@browtique/shared';
import { useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { Alert, AuthCard, Button, Field } from '../components/ui';

export function AcceptInvitePage() {
  const { token = '' } = useParams();
  const { setMe } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (password !== confirm) {
      setError('As senhas não conferem.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setMe(await api<Me>('/auth/accept-invite', { method: 'POST', body: { token, password } }));
      navigate('/', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Crie sua senha">
      <form onSubmit={onSubmit}>
        {error && <Alert>{error}</Alert>}
        <Field
          label="Nova senha"
          type="password"
          autoComplete="new-password"
          minLength={8}
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <Field
          label="Repita a senha"
          type="password"
          autoComplete="new-password"
          minLength={8}
          required
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
        <Button type="submit" disabled={busy} className="w-full">
          {busy ? 'Salvando…' : 'Salvar e entrar'}
        </Button>
      </form>
    </AuthCard>
  );
}
```

`apps/web/src/pages/HomePage.tsx`:
```tsx
import { Link } from 'react-router';
import { useAuth } from '../auth';
import { buildMenu } from '../menu';

export function HomePage() {
  const { me } = useAuth();
  if (!me) return null;
  const shortcuts = buildMenu(me).filter((m) => m.to !== '/');
  return (
    <section>
      <h1 className="font-serif text-3xl text-cacau-escuro">Olá, {me.name.split(' ')[0]}</h1>
      {shortcuts.length === 0 ? (
        <p className="mt-4 text-stone-600">
          Você ainda não tem telas liberadas. Fale com a administradora.
        </p>
      ) : (
        <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {shortcuts.map((item) => (
            <li key={item.to}>
              <Link
                to={item.to}
                className="block rounded-xl bg-white p-5 ring-1 ring-areia transition hover:ring-cacau"
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
```

`apps/web/src/pages/ComingSoonPage.tsx`:
```tsx
import type { Screen } from '@browtique/shared';
import { useAuth } from '../auth';

export function ComingSoonPage({ screen, title, etapa }: { screen: Screen; title: string; etapa: number }) {
  const { me } = useAuth();
  if (!me?.screens.includes(screen)) {
    return <p className="text-stone-600">Você não tem acesso a esta tela.</p>;
  }
  return (
    <section>
      <h1 className="font-serif text-3xl text-cacau-escuro">{title}</h1>
      <p className="mt-4 text-stone-600">Esta tela chega na etapa {etapa}.</p>
    </section>
  );
}
```

`apps/web/src/App.tsx`:
```tsx
import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { AuthProvider, useAuth } from './auth';
import { Layout } from './components/Layout';
import { AcceptInvitePage } from './pages/AcceptInvitePage';
import { ComingSoonPage } from './pages/ComingSoonPage';
import { HomePage } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';

export function AdminOnly({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  if (me?.role !== 'admin') return <p className="text-stone-600">Você não tem acesso a esta tela.</p>;
  return <>{children}</>;
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/convite/:token" element={<AcceptInvitePage />} />
          <Route element={<Layout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/agenda" element={<ComingSoonPage screen="agenda" title="Agenda" etapa={3} />} />
            <Route path="/clientes" element={<ComingSoonPage screen="clientes" title="Clientes" etapa={2} />} />
            <Route
              path="/ficha-clinica"
              element={<ComingSoonPage screen="ficha_clinica" title="Ficha clínica" etapa={4} />}
            />
            <Route
              path="/servicos"
              element={<ComingSoonPage screen="servicos_horarios" title="Serviços e horários" etapa={3} />}
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
```

`apps/web/src/main.tsx`:
```tsx
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
```

- [ ] **Step 7: Conferir tipos, build e tela**

Run: `npm run typecheck -w @browtique/web` e `npm run build -w @browtique/web`
Expected: sem erros, com `apps/web/dist/index.html` gerado.

Run: `npm run dev` e abrir http://localhost:5173 no navegador interno. Entrar com a admin criada na Task 7.
Expected: o menu mostra Início, Agenda, Clientes, Ficha clínica, Serviços e horários, Usuárias e Permissões, e a tela é usável em 375 px de largura.

- [ ] **Step 8: Commit**

```bash
git add apps/web package.json package-lock.json
git commit -m "feat(web): base do frontend com login, convite e menu por permissão"
```

---

### Task 9: Telas de usuárias e permissões

**Files:**
- Create: `apps/web/src/pages/UsersPage.tsx`, `apps/web/src/pages/PermissionsPage.tsx`
- Modify: `apps/web/src/App.tsx`

**Interfaces:**
- Consumes:
  - `api`, `errorMessage`, `AdminOnly`, `Button`, `Field` e `Alert`.
  - Rotas `/api/users*` e `/api/permissions`.
  - Tipos `UserSummary`, `PermissionsView` e `Role`.

- [ ] **Step 1: Implementar a tela de usuárias**

`apps/web/src/pages/UsersPage.tsx`:
```tsx
import type { Role, UserSummary } from '@browtique/shared';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { Alert, Button, Field } from '../components/ui';

function InviteBox({ url, onClose }: { url: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mb-6 rounded-xl bg-white p-4 ring-1 ring-cacau">
      <p className="text-sm font-medium">
        Envie este link para a pessoa criar a senha. Ele vale por 72 horas.
      </p>
      <p data-testid="invite-url" className="mt-2 break-all rounded bg-creme p-2 font-mono text-xs">
        {url}
      </p>
      <div className="mt-3 flex gap-2">
        <Button
          onClick={() =>
            void navigator.clipboard.writeText(url).then(() => setCopied(true))
          }
        >
          {copied ? 'Copiado' : 'Copiar link'}
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Fechar
        </Button>
      </div>
    </div>
  );
}

export function UsersPage() {
  const { me } = useAuth();
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('user');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setUsers(await api<UserSummary[]>('/users'));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(action: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try {
      await action();
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function onCreate(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      const res = await api<{ inviteUrl: string }>('/users', {
        method: 'POST',
        body: { name, email, role },
      });
      setInviteUrl(res.inviteUrl);
      setName('');
      setEmail('');
      setRole('user');
    });
  }

  const patch = (id: string, body: { role?: Role; active?: boolean }) =>
    run(async () => {
      await api(`/users/${id}`, { method: 'PATCH', body });
    });

  const resetLink = (id: string) =>
    run(async () => {
      const res = await api<{ inviteUrl: string }>(`/users/${id}/reset-link`, { method: 'POST' });
      setInviteUrl(res.inviteUrl);
    });

  return (
    <section className="max-w-4xl">
      <h1 className="mb-6 font-serif text-3xl text-cacau-escuro">Usuárias</h1>
      {error && <Alert>{error}</Alert>}
      {inviteUrl && <InviteBox url={inviteUrl} onClose={() => setInviteUrl(null)} />}

      <form onSubmit={onCreate} className="mb-8 rounded-xl bg-white p-4 ring-1 ring-areia">
        <h2 className="mb-3 font-medium">Nova usuária</h2>
        <div className="grid gap-x-4 sm:grid-cols-3">
          <Field label="Nome" required value={name} onChange={(e) => setName(e.target.value)} />
          <Field
            label="E-mail"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <label className="mb-4 block text-sm">
            <span className="mb-1 block font-medium text-stone-700">Perfil</span>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as Role)}
              className="w-full rounded-lg border border-areia bg-white px-3 py-2"
            >
              <option value="user">Usuária</option>
              <option value="admin">Admin</option>
            </select>
          </label>
        </div>
        <Button type="submit" disabled={busy}>
          Cadastrar e gerar convite
        </Button>
      </form>

      <ul className="divide-y divide-areia rounded-xl bg-white ring-1 ring-areia">
        {users.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-48 flex-1">
              <p className={`font-medium ${u.active ? '' : 'text-stone-400 line-through'}`}>
                {u.name}
              </p>
              <p className="text-sm text-stone-500">
                {u.email} · {u.role === 'admin' ? 'Admin' : 'Usuária'}
                {!u.hasPassword && ' · aguardando criar senha'}
                {!u.active && ' · desativada'}
              </p>
            </div>
            {u.id !== me?.id && (
              <div className="flex flex-wrap gap-2">
                {u.active && (
                  <Button variant="ghost" disabled={busy} onClick={() => void resetLink(u.id)}>
                    Gerar link de senha
                  </Button>
                )}
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void patch(u.id, { role: u.role === 'admin' ? 'user' : 'admin' })}
                >
                  {u.role === 'admin' ? 'Tornar usuária' : 'Tornar admin'}
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void patch(u.id, { active: !u.active })}
                >
                  {u.active ? 'Desativar' : 'Reativar'}
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
```

- [ ] **Step 2: Implementar a tela de permissões**

`apps/web/src/pages/PermissionsPage.tsx`:
```tsx
import type { PermissionsView, Screen } from '@browtique/shared';
import { useEffect, useState } from 'react';
import { api, errorMessage } from '../api';
import { Alert } from '../components/ui';

function Switch({
  checked,
  label,
  disabled,
  onChange,
}: {
  checked: boolean;
  label: string;
  disabled?: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors disabled:opacity-50 ${
        checked ? 'bg-cacau' : 'bg-stone-300'
      }`}
    >
      <span
        className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  );
}

export function PermissionsPage() {
  const [view, setView] = useState<PermissionsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  useEffect(() => {
    api<PermissionsView>('/permissions')
      .then(setView)
      .catch((err) => setError(errorMessage(err)));
  }, []);

  async function toggle(userId: string, screen: Screen, enabled: boolean) {
    const key = `${userId}:${screen}`;
    setSaving(key);
    setError(null);
    try {
      setView(
        await api<PermissionsView>('/permissions', {
          method: 'PUT',
          body: { userId, screen, enabled },
        }),
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(null);
    }
  }

  if (!view) return error ? <Alert>{error}</Alert> : <p className="text-stone-500">Carregando…</p>;

  const users = view.users.filter((u) => u.role === 'user' && u.active);
  const admins = view.users.filter((u) => u.role === 'admin' && u.active);

  return (
    <section>
      <h1 className="mb-2 font-serif text-3xl text-cacau-escuro">Permissões</h1>
      <p className="mb-6 text-sm text-stone-600">
        Ligue as telas que cada pessoa pode ver. Administradoras ({admins.map((a) => a.name).join(', ')})
        veem tudo.
      </p>
      {error && <Alert>{error}</Alert>}
      {users.length === 0 ? (
        <p className="text-stone-600">Nenhuma usuária ativa além das administradoras.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl bg-white ring-1 ring-areia">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-areia">
                <th className="p-4 text-left font-medium">Tela</th>
                {users.map((u) => (
                  <th key={u.id} className="p-4 text-center font-medium">
                    {u.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.screens.map((screen) => (
                <tr key={screen.id} className="border-b border-areia last:border-0">
                  <td className="p-4">{screen.label}</td>
                  {users.map((u) => {
                    const on = u.screens.includes(screen.id);
                    return (
                      <td key={u.id} className="p-4 text-center">
                        <Switch
                          checked={on}
                          label={`${screen.label} para ${u.name}`}
                          disabled={saving === `${u.id}:${screen.id}`}
                          onChange={() => void toggle(u.id, screen.id, !on)}
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
```

- [ ] **Step 3: Ligar as rotas**

Em `apps/web/src/App.tsx`, acrescentar os imports:
```tsx
import { PermissionsPage } from './pages/PermissionsPage';
import { UsersPage } from './pages/UsersPage';
```
e, logo depois de `<Route path="/" element={<HomePage />} />`:
```tsx
            <Route path="/usuarias" element={<AdminOnly><UsersPage /></AdminOnly>} />
            <Route path="/permissoes" element={<AdminOnly><PermissionsPage /></AdminOnly>} />
```

- [ ] **Step 4: Conferir tipos e tela**

Run: `npm run typecheck -w @browtique/web` e `npm run build -w @browtique/web`
Expected: sem erros.

Com `npm run dev` rodando, no navegador interno:
1. Entrar como admin.
2. Cadastrar a Julya e ver o link.
3. Abrir Permissões e ligar Agenda para ela.

Conferir em 375 px e em 1280 px.

- [ ] **Step 5: Commit**

```bash
git add apps/web
git commit -m "feat(web): telas de usuárias e de permissões"
```

---

### Task 10: Teste ponta a ponta do fluxo de permissões

**Files:**
- Create: `playwright.config.ts`, `e2e/permissoes.spec.ts`, `apps/api/src/scripts/e2e-server.ts`

**Interfaces:**
- Consumes: todas as telas e rotas anteriores.
- Produces: `npm run e2e` verde.

- [ ] **Step 1: Criar o servidor de e2e**

`apps/api/src/scripts/e2e-server.ts`:
```ts
import { rm } from 'node:fs/promises';
import { buildApp } from '../app';
import { loadConfig } from '../config';
import { createPgliteDb } from '../db/db';
import { migrate } from '../db/migrate';
import { setPassword } from '../modules/auth/auth.repo';
import { hashPassword } from '../modules/auth/password';
import { createUser } from '../modules/users/users.service';

export const E2E_ADMIN = { name: 'Loren', email: 'loren@browtique.test', password: 'senha-e2e-123' };

const dir = './.data/e2e';
await rm(dir, { recursive: true, force: true });
const db = await createPgliteDb(dir);
await migrate(db);
const config = loadConfig();
const { user } = await createUser(db, config, null, {
  name: E2E_ADMIN.name,
  email: E2E_ADMIN.email,
  role: 'admin',
});
await setPassword(db, user.id, await hashPassword(E2E_ADMIN.password));
const app = await buildApp({ db, config });
await app.listen({ port: 3333, host: '127.0.0.1' });
```

- [ ] **Step 2: Configurar o Playwright**

Run: `npm install -D @playwright/test` e `npx playwright install chromium`

`playwright.config.ts`:
```ts
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  use: { baseURL: 'http://localhost:5173' },
  webServer: [
    {
      command: 'npm run e2e:server -w @browtique/api',
      url: 'http://127.0.0.1:3333/api/health',
      reuseExistingServer: false,
    },
    {
      command: 'npm run dev -w @browtique/web',
      url: 'http://localhost:5173',
      reuseExistingServer: false,
    },
  ],
});
```

- [ ] **Step 3: Escrever o teste**

`e2e/permissoes.spec.ts`:
```ts
import { expect, test, type Page } from '@playwright/test';

async function login(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: /Olá/ })).toBeVisible();
}

test('admin convida a Julya e controla o que ela vê', async ({ browser }) => {
  const adminPage = await (await browser.newContext()).newPage();
  await login(adminPage, 'loren@browtique.test', 'senha-e2e-123');

  await adminPage.getByRole('link', { name: 'Usuárias' }).click();
  await adminPage.getByLabel('Nome').fill('Julya');
  await adminPage.getByLabel('E-mail').fill('julya@browtique.test');
  await adminPage.getByRole('button', { name: 'Cadastrar e gerar convite' }).click();
  const inviteUrl = (await adminPage.getByTestId('invite-url').textContent())!.trim();

  const julyaPage = await (await browser.newContext()).newPage();
  await julyaPage.goto(new URL(inviteUrl).pathname);
  await julyaPage.getByLabel('Nova senha').fill('senha-da-julya');
  await julyaPage.getByLabel('Repita a senha').fill('senha-da-julya');
  await julyaPage.getByRole('button', { name: 'Salvar e entrar' }).click();
  await expect(julyaPage.getByText('Você ainda não tem telas liberadas')).toBeVisible();
  await expect(julyaPage.getByRole('link', { name: 'Agenda' })).toHaveCount(0);

  await adminPage.getByRole('link', { name: 'Permissões' }).click();
  await adminPage.getByRole('switch', { name: 'Agenda para Julya' }).click();
  await expect(adminPage.getByRole('switch', { name: 'Agenda para Julya' })).toHaveAttribute(
    'aria-checked',
    'true',
  );

  await julyaPage.reload();
  await julyaPage.getByRole('link', { name: 'Agenda' }).click();
  await expect(julyaPage.getByText('Esta tela chega na etapa 3.')).toBeVisible();

  await adminPage.getByRole('switch', { name: 'Agenda para Julya' }).click();
  await expect(adminPage.getByRole('switch', { name: 'Agenda para Julya' })).toHaveAttribute(
    'aria-checked',
    'false',
  );

  await julyaPage.reload();
  await expect(julyaPage.getByText('Você não tem acesso a esta tela.')).toBeVisible();
});
```

- [ ] **Step 4: Rodar**

Run: `npm run e2e`
Expected: 1 teste PASS.

- [ ] **Step 5: Rodar tudo**

Run: `npm test`, `npm run typecheck` e `npm run e2e`
Expected: tudo verde.

- [ ] **Step 6: Commit**

```bash
git add playwright.config.ts e2e apps/api/src/scripts/e2e-server.ts package.json package-lock.json
git commit -m "test: fluxo ponta a ponta de convite e permissões"
```
