import {
  fillTemplate,
  normalizePhone,
  utcToSp,
  type Audience,
  type AudiencePreview,
  type Campaign,
  type CampaignInput,
  type CampaignRecipient,
  type CampaignStatus,
  type RecipientStatus,
} from '@browtique/shared';
import type { Ctx } from '../../context';
import type { Db } from '../../db/db';
import { notify } from '../notifications/notifications.service';
import { AppError } from '../../http/errors';
import { writeAudit } from '../audit/audit.repo';
import { getSettings as getAutomationSettings } from '../automations/automations.service';
import { sendQuickReply } from '../whatsapp/quick-replies';
import { upsertConversation } from '../whatsapp/whatsapp.repo';
import { sendMessage } from '../whatsapp/whatsapp.service';

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);

// ---------- Opt-out (SAIR) ----------

export async function isOptedOut(db: Db, phone: string): Promise<boolean> {
  const { rows } = await db.query('SELECT 1 FROM opt_outs WHERE phone = $1', [phone]);
  return rows.length > 0;
}
export async function setOptOut(db: Db, phone: string, out: boolean) {
  if (out) await db.query('INSERT INTO opt_outs (phone) VALUES ($1) ON CONFLICT DO NOTHING', [phone]);
  else await db.query('DELETE FROM opt_outs WHERE phone = $1', [phone]);
}

// ---------- Público ----------

interface Person {
  phone: string;
  name: string;
}

async function resolveAudience(db: Db, audience: Audience, now = new Date()): Promise<Person[]> {
  let rows: Person[] = [];
  const base = `SELECT c.phone, c.name FROM clients c WHERE c.anonymized_at IS NULL`;
  switch (audience.kind) {
    case 'todas':
      rows = (await db.query<Person>(`${base} ORDER BY c.name`)).rows;
      break;
    case 'aniversariantes':
      rows = (
        await db.query<Person>(`${base} AND c.birth_date IS NOT NULL AND EXTRACT(MONTH FROM c.birth_date) = $1 ORDER BY EXTRACT(DAY FROM c.birth_date), c.name`, [
          audience.month,
        ])
      ).rows;
      break;
    case 'sem_visita':
      rows = (
        await db.query<Person>(
          `${base}
             AND EXISTS (SELECT 1 FROM appointments a WHERE a.client_id = c.id AND a.status = 'atendido')
             AND NOT EXISTS (SELECT 1 FROM appointments a WHERE a.client_id = c.id AND a.status IN ('atendido', 'agendado', 'confirmado')
                               AND a.starts_at > $1::timestamptz - make_interval(days => $2))
           ORDER BY c.name`,
          [now.toISOString(), audience.days],
        )
      ).rows;
      break;
    case 'servico':
      rows = (
        await db.query<Person>(
          `${base} AND EXISTS (SELECT 1 FROM appointments a WHERE a.client_id = c.id AND a.service_id = $1 AND a.status NOT IN ('cancelado', 'faltou')) ORDER BY c.name`,
          [audience.serviceId],
        )
      ).rows;
      break;
    case 'etapa':
      rows = (
        await db.query<Person>(
          `SELECT d.phone, COALESCE(c.name, NULLIF(d.name, ''), cv.contact_name, '') AS name FROM deals d
             LEFT JOIN clients c ON c.phone = d.phone AND c.anonymized_at IS NULL
             LEFT JOIN conversations cv ON cv.phone = d.phone
            WHERE d.stage_id = $1 ORDER BY d.created_at`,
          [audience.stageId],
        )
      ).rows;
      break;
    case 'lista': {
      const phones = audience.phones
        .split(/[\n,;]+/)
        .map((p) => normalizePhone(p))
        .filter((p): p is string => Boolean(p));
      if (phones.length) {
        const known = (await db.query<Person>(`${base} AND c.phone = ANY($1::text[])`, [phones])).rows;
        rows = phones.map((phone) => ({ phone, name: known.find((k) => k.phone === phone)?.name ?? '' }));
      }
      break;
    }
  }
  const seen = new Set<string>();
  return rows.filter((r) => (seen.has(r.phone) ? false : (seen.add(r.phone), true)));
}

async function withoutOptOuts(db: Db, people: Person[]) {
  if (!people.length) return { people, optedOut: 0 };
  const { rows } = await db.query<{ phone: string }>('SELECT phone FROM opt_outs WHERE phone = ANY($1::text[])', [people.map((p) => p.phone)]);
  const out = new Set(rows.map((r) => r.phone));
  return { people: people.filter((p) => !out.has(p.phone)), optedOut: out.size };
}

export async function previewAudience(db: Db, audience: Audience): Promise<AudiencePreview> {
  const { people, optedOut } = await withoutOptOuts(db, await resolveAudience(db, audience));
  return { count: people.length, optedOut, sample: people.slice(0, 5) };
}

// ---------- Campanhas ----------

interface CampaignRow {
  id: string;
  name: string;
  audience: Audience;
  text: string;
  quick_reply_id: string | null;
  qr_title: string | null;
  min_gap_seconds: number;
  max_gap_seconds: number;
  pause_every: number;
  pause_minutes: number;
  status: CampaignStatus;
  next_send_at: Date | null;
  created_by: string | null;
  created_at: Date;
  started_at: Date | null;
  finished_at: Date | null;
}

const SELECT = `SELECT k.*, q.title AS qr_title FROM campaigns k LEFT JOIN quick_replies q ON q.id = k.quick_reply_id`;

async function counts(db: Db, ids: string[]) {
  const { rows } = await db.query<{ campaign_id: string; status: RecipientStatus; n: number }>(
    'SELECT campaign_id, status, count(*)::int AS n FROM campaign_recipients WHERE campaign_id = ANY($1::uuid[]) GROUP BY 1, 2',
    [ids],
  );
  return (id: string) => {
    const c = { pendente: 0, enviada: 0, falhou: 0, pulada: 0 };
    for (const r of rows.filter((x) => x.campaign_id === id)) c[r.status] = r.n;
    return c;
  };
}

function toCampaign(r: CampaignRow, c: Record<RecipientStatus, number>): Campaign {
  return {
    id: r.id,
    name: r.name,
    audience: r.audience,
    text: r.text,
    quickReplyId: r.quick_reply_id,
    quickReplyTitle: r.qr_title,
    minGapSeconds: r.min_gap_seconds,
    maxGapSeconds: r.max_gap_seconds,
    pauseEvery: r.pause_every,
    pauseMinutes: r.pause_minutes,
    status: r.status,
    createdBy: r.created_by,
    createdAt: iso(r.created_at)!,
    startedAt: iso(r.started_at),
    finishedAt: iso(r.finished_at),
    counts: c,
  };
}

export async function listCampaigns(db: Db): Promise<Campaign[]> {
  const { rows } = await db.query<CampaignRow>(`${SELECT} ORDER BY k.created_at DESC LIMIT 100`);
  const c = await counts(db, rows.map((r) => r.id));
  return rows.map((r) => toCampaign(r, c(r.id)));
}

export async function getCampaign(db: Db, id: string): Promise<Campaign> {
  const { rows } = await db.query<CampaignRow>(`${SELECT} WHERE k.id = $1`, [id]);
  if (!rows[0]) throw new AppError(404, 'not_found', 'Campanha não encontrada.');
  return toCampaign(rows[0], (await counts(db, [id]))(id));
}

export async function saveCampaign(db: Db, actorId: string, id: string | null, c: CampaignInput): Promise<Campaign> {
  const params = [c.name, JSON.stringify(c.audience), c.text, c.quickReplyId, c.minGapSeconds, c.maxGapSeconds, c.pauseEvery, c.pauseMinutes];
  if (id) {
    const current = await getCampaign(db, id);
    if (current.status !== 'rascunho') throw new AppError(400, 'validation', 'Só dá para editar campanha que ainda não começou.');
    await db.query(
      `UPDATE campaigns SET name = $2, audience = $3::jsonb, text = $4, quick_reply_id = $5, min_gap_seconds = $6, max_gap_seconds = $7,
              pause_every = $8, pause_minutes = $9 WHERE id = $1`,
      [id, ...params],
    );
    return getCampaign(db, id);
  }
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO campaigns (name, audience, text, quick_reply_id, min_gap_seconds, max_gap_seconds, pause_every, pause_minutes, created_by)
     VALUES ($1, $2::jsonb, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [...params, actorId],
  );
  await writeAudit(db, { actorUserId: actorId, action: 'campaign.created', target: rows[0]!.id });
  return getCampaign(db, rows[0]!.id);
}

export async function deleteCampaign(db: Db, id: string) {
  const c = await getCampaign(db, id);
  if (c.status === 'enviando') throw new AppError(400, 'validation', 'Pause ou cancele a campanha antes de excluir.');
  await db.query('DELETE FROM campaigns WHERE id = $1', [id]);
}

/** Começa: monta a lista de quem vai receber (fotografia do público agora) e liga o envio. */
export async function startCampaign(db: Db, actorId: string, id: string, now = new Date()): Promise<Campaign> {
  const c = await getCampaign(db, id);
  if (c.status !== 'rascunho') throw new AppError(400, 'validation', 'Esta campanha já foi iniciada.');
  const { people } = await withoutOptOuts(db, await resolveAudience(db, c.audience, now));
  if (!people.length) throw new AppError(400, 'validation', 'Ninguém no público desta campanha.');
  await db.transaction(async (tx) => {
    let position = 0;
    for (const p of people) {
      await tx.query('INSERT INTO campaign_recipients (campaign_id, phone, name, position) VALUES ($1, $2, $3, $4)', [id, p.phone, p.name, position++]);
    }
    await tx.query(`UPDATE campaigns SET status = 'enviando', started_at = $2, next_send_at = $2 WHERE id = $1`, [id, now.toISOString()]);
  });
  await writeAudit(db, { actorUserId: actorId, action: 'campaign.started', target: id, details: { recipients: people.length } });
  return getCampaign(db, id);
}

export async function setCampaignStatus(db: Db, actorId: string, id: string, action: 'pausar' | 'retomar' | 'cancelar', now = new Date()): Promise<Campaign> {
  const c = await getCampaign(db, id);
  const allowed = { pausar: ['enviando'], retomar: ['pausada'], cancelar: ['enviando', 'pausada', 'rascunho'] }[action];
  if (!allowed.includes(c.status)) throw new AppError(400, 'validation', 'Não dá para fazer isso com a campanha agora.');
  const next = { pausar: 'pausada', retomar: 'enviando', cancelar: 'cancelada' }[action];
  await db.query(
    `UPDATE campaigns SET status = $2, next_send_at = CASE WHEN $2 = 'enviando' THEN $3::timestamptz ELSE next_send_at END,
            finished_at = CASE WHEN $2 = 'cancelada' THEN $3::timestamptz ELSE finished_at END WHERE id = $1`,
    [id, next, now.toISOString()],
  );
  await writeAudit(db, { actorUserId: actorId, action: `campaign.${action}`, target: id });
  return getCampaign(db, id);
}

export async function listRecipients(db: Db, id: string, status?: RecipientStatus): Promise<CampaignRecipient[]> {
  const { rows } = await db.query<{
    id: string;
    phone: string;
    name: string;
    status: RecipientStatus;
    note: string | null;
    sent_at: Date | null;
    conversation_id: string | null;
  }>(
    `SELECT id, phone, name, status, note, sent_at, conversation_id FROM campaign_recipients
      WHERE campaign_id = $1 AND ($2::text IS NULL OR status = $2) ORDER BY position LIMIT 2000`,
    [id, status ?? null],
  );
  return rows.map((r) => ({ id: r.id, phone: r.phone, name: r.name, status: r.status, note: r.note, sentAt: iso(r.sent_at), conversationId: r.conversation_id }));
}

const varsFor = (name: string) => ({ primeiroNome: name.split(' ')[0] ?? '', nome: name });

/** Manda a mensagem da campanha para um número (usado no envio e no "enviar teste para mim"). */
async function deliver(ctx: Ctx, c: Pick<Campaign, 'text' | 'quickReplyId'>, phone: string, name: string): Promise<{ ok: boolean; conversationId: string }> {
  const conversationId = await upsertConversation(ctx.db, phone, null);
  if (c.quickReplyId) {
    try {
      await sendQuickReply(ctx, null, conversationId, c.quickReplyId);
      return { ok: true, conversationId };
    } catch {
      return { ok: false, conversationId };
    }
  }
  const sent = await sendMessage(ctx, null, conversationId, fillTemplate(c.text, varsFor(name)));
  return { ok: sent.status !== 'falhou', conversationId };
}

export async function sendTest(ctx: Ctx, id: string, rawPhone: string) {
  const phone = normalizePhone(rawPhone);
  if (!phone) throw new AppError(400, 'validation', 'Telefone inválido.');
  const c = await getCampaign(ctx.db, id);
  const { ok } = await deliver(ctx, c, phone, 'Teste');
  if (!ok) throw new AppError(502, 'send_failed', 'O WhatsApp não aceitou a mensagem de teste.');
}

let sending = false;

/**
 * Motor: manda no máximo uma mensagem por chamada (o relógio chama a cada poucos segundos),
 * respeitando o horário de envio e o "pausar tudo" das Automações, o intervalo e as pausas da campanha.
 */
export async function sendCampaignNext(ctx: Ctx, now = new Date()): Promise<'enviada' | 'falhou' | 'pulada' | 'concluida' | null> {
  if (sending) return null;
  sending = true;
  try {
    const { db } = ctx;
    const settings = await getAutomationSettings(db);
    if (settings.paused) return null;
    const time = utcToSp(now).time;
    if (time < settings.windowStart || time >= settings.windowEnd) return null;

    const { rows } = await db.query<CampaignRow>(
      `${SELECT} WHERE k.status = 'enviando' AND (k.next_send_at IS NULL OR k.next_send_at <= $1) ORDER BY k.started_at LIMIT 1`,
      [now.toISOString()],
    );
    const row = rows[0];
    if (!row) return null;
    const { rows: next } = await db.query<{ id: string; phone: string; name: string }>(
      `SELECT id, phone, name FROM campaign_recipients WHERE campaign_id = $1 AND status = 'pendente' ORDER BY position LIMIT 1`,
      [row.id],
    );
    const r = next[0];
    if (!r) {
      await db.query(`UPDATE campaigns SET status = 'concluida', finished_at = $2 WHERE id = $1`, [row.id, now.toISOString()]);
      await notifyCampaignDone(db, row.id, row.name, row.created_by);
      return 'concluida';
    }
    if (await isOptedOut(db, r.phone)) {
      await db.query(`UPDATE campaign_recipients SET status = 'pulada', note = 'Pediu para não receber (SAIR)' WHERE id = $1`, [r.id]);
      return 'pulada';
    }

    const { ok, conversationId } = await deliver(ctx, { text: row.text, quickReplyId: row.quick_reply_id }, r.phone, r.name);
    await db.query(
      `UPDATE campaign_recipients SET status = $2, note = $3, sent_at = CASE WHEN $2 = 'enviada' THEN $4::timestamptz END, conversation_id = $5 WHERE id = $1`,
      [r.id, ok ? 'enviada' : 'falhou', ok ? null : 'O WhatsApp não aceitou (número sem WhatsApp?)', now.toISOString(), conversationId],
    );

    // Próximo envio: intervalo sorteado e, a cada X mensagens, uma pausa maior.
    const { rows: sentRows } = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM campaign_recipients WHERE campaign_id = $1 AND status IN ('enviada', 'falhou')`,
      [row.id],
    );
    const done = sentRows[0]!.n;
    let gap = row.min_gap_seconds + Math.floor(Math.random() * (row.max_gap_seconds - row.min_gap_seconds + 1));
    if (row.pause_every > 0 && done % row.pause_every === 0) gap += row.pause_minutes * 60;
    await db.query('UPDATE campaigns SET next_send_at = $2 WHERE id = $1', [row.id, new Date(now.getTime() + gap * 1000).toISOString()]);
    ctx.events.emit({ type: 'conversation', conversationId });
    return ok ? 'enviada' : 'falhou';
  } finally {
    sending = false;
  }
}

/** Campanha terminou: avisa quem criou, com quantas mensagens saíram e quantas falharam. */
async function notifyCampaignDone(db: Db, id: string, name: string, createdBy: string | null): Promise<void> {
  const { rows } = await db.query<{ status: string; n: number }>(
    'SELECT status, count(*)::int AS n FROM campaign_recipients WHERE campaign_id = $1 GROUP BY status',
    [id],
  );
  const get = (st: string) => rows.find((r) => r.status === st)?.n ?? 0;
  const failed = get('falhou');
  await notify(db, {
    kind: 'campanha',
    title: 'Campanha terminou',
    body: `"${name}": ${get('enviada')} enviadas${failed ? `, ${failed} falharam` : ''}.`,
    link: '/campanhas',
    dedupeKey: `campanha:${id}`,
  }, createdBy ? { users: [createdBy] } : { admins: true });
}
