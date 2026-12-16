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
    const cols = await d.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'clients' AND column_name = 'birth_date'`,
    );
    expect(cols.rows).toHaveLength(1);
    const { rows } = await d.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' ORDER BY table_name`,
    );
    expect(rows.map((r) => r.table_name)).toEqual([
      'aftercare_rules',
      'anamneses',
      'anamnesis_templates',
      'api_keys',
      'appointment_products',
      'appointment_status_history',
      'appointments',
      'audit_log',
      'automation_queue',
      'blocks',
      'bot_sessions',
      'campaign_recipients',
      'campaigns',
      'card_machines',
      'charges',
      'client_colors',
      'client_photos',
      'clients',
      'contact_notes',
      'conversation_tags',
      'conversations',
      'deal_stage_history',
      'deals',
      'expenses',
      'followup_rules',
      'funnel_stages',
      'funnels',
      'lead_sources',
      'media_files',
      'messages',
      'notification_prefs',
      'notifications',
      'opt_outs',
      'payments',
      'payouts',
      'products',
      'professional_hours',
      'professional_services',
      'professionals',
      'quick_replies',
      'quick_reply_categories',
      'schema_migrations',
      'services',
      'sessions',
      'settings',
      'stock_movements',
      'studio_hours',
      'studio_photos',
      'tags',
      'user_dashboards',
      'user_permissions',
      'user_tokens',
      'users',
      'voucher_handouts',
      'webhooks',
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
