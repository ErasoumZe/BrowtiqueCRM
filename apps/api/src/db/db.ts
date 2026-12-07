import { PGlite, type Transaction } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';

export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<void>;
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export async function createPgliteDb(dataDir?: string): Promise<Db> {
  // O PGlite só cria a última pasta do caminho; as anteriores precisam existir.
  if (dataDir) await mkdir(path.dirname(path.resolve(dataDir)), { recursive: true });
  const pglite = await PGlite.create(dataDir, { extensions: { btree_gist } });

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
