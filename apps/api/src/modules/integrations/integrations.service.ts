import {
  metaPixelSchema,
  type ApiKey,
  type IntegrationEvent,
  type MetaPixelSettings,
  type Webhook,
  type WebhookInput,
} from '@browtique/shared';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import type { Db } from '../../db/db';
import { AppError } from '../../http/errors';
import { writeAudit } from '../audit/audit.repo';

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

// ---------- Webhooks ----------

interface WebhookRow {
  id: string;
  url: string;
  events: string[];
  secret: string;
  active: boolean;
  last_status: number | null;
  last_error: string | null;
  last_sent_at: Date | null;
}
const toWebhook = (r: WebhookRow): Webhook => ({
  id: r.id,
  url: r.url,
  events: r.events as Webhook['events'],
  secret: r.secret,
  active: r.active,
  lastStatus: r.last_status,
  lastError: r.last_error,
  lastSentAt: iso(r.last_sent_at),
});

export async function listWebhooks(db: Db): Promise<Webhook[]> {
  const { rows } = await db.query<WebhookRow>('SELECT * FROM webhooks ORDER BY created_at');
  return rows.map(toWebhook);
}

export async function saveWebhook(db: Db, actorId: string, id: string | null, input: WebhookInput): Promise<Webhook[]> {
  if (id) {
    const { rows } = await db.query('UPDATE webhooks SET url = $2, events = $3, active = $4 WHERE id = $1 RETURNING id', [id, input.url, input.events, input.active]);
    if (!rows.length) throw new AppError(404, 'not_found', 'Webhook não encontrado.');
  } else {
    await db.query('INSERT INTO webhooks (url, events, active, secret, created_by) VALUES ($1, $2, $3, $4, $5)', [
      input.url,
      input.events,
      input.active,
      `whsec_${randomBytes(24).toString('hex')}`,
      actorId,
    ]);
  }
  await writeAudit(db, { actorUserId: actorId, action: 'webhook.saved', details: { url: input.url } });
  return listWebhooks(db);
}

export async function deleteWebhook(db: Db, id: string) {
  await db.query('DELETE FROM webhooks WHERE id = $1', [id]);
}

/** Assinatura que o outro sistema confere: HMAC-SHA256 do corpo com o segredo do webhook. */
export const signBody = (secret: string, body: string) => `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

async function deliver(db: Db, hook: WebhookRow, event: IntegrationEvent | 'teste', data: unknown) {
  const body = JSON.stringify({ event, at: new Date().toISOString(), data });
  let status: number | null = null;
  let error: string | null = null;
  try {
    const res = await fetch(hook.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Browtique-Event': event, 'X-Browtique-Signature': signBody(hook.secret, body) },
      body,
      signal: AbortSignal.timeout(8000),
    });
    status = res.status;
    if (!res.ok) error = `Respondeu ${res.status}`;
  } catch (err) {
    error = (err as Error).message.slice(0, 200);
  }
  await db.query('UPDATE webhooks SET last_status = $2, last_error = $3, last_sent_at = now() WHERE id = $1', [hook.id, status, error]);
  return { status, error };
}

export async function testWebhook(db: Db, id: string) {
  const { rows } = await db.query<WebhookRow>('SELECT * FROM webhooks WHERE id = $1', [id]);
  if (!rows[0]) throw new AppError(404, 'not_found', 'Webhook não encontrado.');
  return deliver(db, rows[0], 'teste', { mensagem: 'Teste do Browtique CRM' });
}

// ---------- Meta Pixel (API de Conversões) ----------

const PIXEL_KEY = 'meta_pixel';

export async function getMetaPixel(db: Db): Promise<MetaPixelSettings> {
  const { rows } = await db.query<{ value: unknown }>('SELECT value FROM settings WHERE key = $1', [PIXEL_KEY]);
  const parsed = metaPixelSchema.safeParse(rows[0]?.value ?? {});
  return parsed.success ? parsed.data : metaPixelSchema.parse({});
}

export async function saveMetaPixel(db: Db, actorId: string, input: MetaPixelSettings) {
  await db.query(
    `INSERT INTO settings (key, value, updated_by, updated_at) VALUES ($1, $2::jsonb, $3, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [PIXEL_KEY, JSON.stringify(input), actorId],
  );
  await writeAudit(db, { actorUserId: actorId, action: 'meta_pixel.saved', details: { enabled: input.enabled } });
  return input;
}

const PIXEL_EVENTS: Partial<Record<IntegrationEvent, string>> = { horario_marcado: 'Schedule', pagamento_recebido: 'Purchase', cliente_cadastrada: 'Lead' };

async function sendToPixel(db: Db, event: IntegrationEvent, data: { phone?: string; valueCents?: number }) {
  const name = PIXEL_EVENTS[event];
  if (!name || !data.phone) return;
  const s = await getMetaPixel(db);
  if (!s.enabled || !s.pixelId || !s.accessToken) return;
  // A Meta pede o telefone só com números (com o 55) e em hash: o número em si não sai do sistema.
  const ph = sha256(data.phone.replace(/\D/g, ''));
  const payload = {
    data: [
      {
        event_name: name,
        event_time: Math.floor(Date.now() / 1000),
        action_source: 'system_generated',
        user_data: { ph: [ph] },
        ...(data.valueCents !== undefined ? { custom_data: { value: data.valueCents / 100, currency: 'BRL' } } : {}),
      },
    ],
    ...(s.testEventCode ? { test_event_code: s.testEventCode } : {}),
  };
  await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(s.pixelId)}/events?access_token=${encodeURIComponent(s.accessToken)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8000),
  }).catch(() => {});
}

// ---------- Disparo dos eventos ----------

const inflight = new Set<Promise<unknown>>();
/** Para os testes: espera os envios em andamento terminarem. */
export const settleIntegrations = () => Promise.all([...inflight]);

/**
 * Avisa webhooks e Meta Pixel que algo aconteceu. Não atrasa nem derruba quem chamou:
 * roda em segundo plano e qualquer erro fica só registrado no webhook.
 */
export function emitEvent(db: Db, event: IntegrationEvent, data: Record<string, unknown> & { phone?: string; valueCents?: number }) {
  const job = (async () => {
    const { rows } = await db.query<WebhookRow>('SELECT * FROM webhooks WHERE active AND $1 = ANY(events)', [event]);
    await Promise.all([...rows.map((h) => deliver(db, h, event, data)), sendToPixel(db, event, data)]);
  })().catch(() => {});
  inflight.add(job);
  void job.finally(() => inflight.delete(job));
}

// ---------- API própria ----------

export async function listApiKeys(db: Db): Promise<ApiKey[]> {
  const { rows } = await db.query<{ id: string; name: string; prefix: string; created_at: Date; last_used_at: Date | null; revoked_at: Date | null }>(
    'SELECT id, name, prefix, created_at, last_used_at, revoked_at FROM api_keys ORDER BY created_at DESC',
  );
  return rows.map((r) => ({ id: r.id, name: r.name, prefix: r.prefix, createdAt: iso(r.created_at)!, lastUsedAt: iso(r.last_used_at), revoked: r.revoked_at !== null }));
}

/** Cria a chave e devolve o texto dela UMA vez (depois só fica o hash). */
export async function createApiKey(db: Db, actorId: string, name: string): Promise<{ key: string; apiKey: ApiKey }> {
  const key = `btq_${randomBytes(24).toString('base64url')}`;
  const { rows } = await db.query<{ id: string }>('INSERT INTO api_keys (name, prefix, token_hash, created_by) VALUES ($1, $2, $3, $4) RETURNING id', [
    name,
    `${key.slice(0, 8)}…`,
    sha256(key),
    actorId,
  ]);
  await writeAudit(db, { actorUserId: actorId, action: 'api_key.created', target: rows[0]!.id });
  return { key, apiKey: (await listApiKeys(db)).find((k) => k.id === rows[0]!.id)! };
}

export async function revokeApiKey(db: Db, actorId: string, id: string) {
  await db.query('UPDATE api_keys SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL', [id]);
  await writeAudit(db, { actorUserId: actorId, action: 'api_key.revoked', target: id });
}

/** Confere "Authorization: Bearer btq_…". */
export async function checkApiKey(db: Db, header: string | undefined): Promise<boolean> {
  const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token.startsWith('btq_')) return false;
  const { rows } = await db.query<{ id: string }>('UPDATE api_keys SET last_used_at = now() WHERE token_hash = $1 AND revoked_at IS NULL RETURNING id', [
    sha256(token),
  ]);
  return rows.length > 0;
}

// ---------- Backup e contatos ----------

/** Tudo o que está no banco, menos senhas e sessões. Fotos e arquivos ficam no armazenamento (não entram aqui). */
export async function backup(db: Db): Promise<Record<string, unknown[]>> {
  const { rows: tables } = await db.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
       AND table_name NOT IN ('sessions', 'user_tokens', 'schema_migrations', 'api_keys') ORDER BY table_name`,
  );
  const out: Record<string, unknown[]> = {};
  for (const { table_name } of tables) {
    const { rows } = await db.query<Record<string, unknown>>(`SELECT * FROM "${table_name}"`);
    out[table_name] = table_name === 'users' ? rows.map(({ password_hash: _omit, ...rest }) => rest) : table_name === 'webhooks' ? rows.map(({ secret: _s, ...rest }) => rest) : rows;
  }
  return out;
}

/** Arquivo .vcf com as clientes: o Google Contatos (e o celular) importam direto. */
export async function contactsVcf(db: Db): Promise<string> {
  const { rows } = await db.query<{ name: string; phone: string; email: string | null; birth: string | null; city: string | null }>(
    `SELECT name, phone, email, to_char(birth_date, 'YYYY-MM-DD') AS birth, city FROM clients WHERE anonymized_at IS NULL ORDER BY search_name`,
  );
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/[,;]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
  return rows
    .map((r) =>
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `FN:${esc(r.name)}`,
        `N:${esc(r.name)};;;;`,
        `TEL;TYPE=CELL:${r.phone}`,
        ...(r.email ? [`EMAIL:${esc(r.email)}`] : []),
        ...(r.birth ? [`BDAY:${r.birth}`] : []),
        ...(r.city ? [`ADR;TYPE=HOME:;;;${esc(r.city)};;;`] : []),
        'ORG:Cliente Browtique',
        'END:VCARD',
      ].join('\r\n'),
    )
    .join('\r\n');
}
