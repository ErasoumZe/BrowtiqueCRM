import {
  DEFAULT_STAGES,
  formatPhone,
  type Deal,
  type DealHistoryItem,
  type DealBatch,
  type DealBatchResult,
  type DealPatch,
  type Funnel,
  type FunnelBoard,
  type FunnelReport,
  type FunnelStage,
  type StageColor,
  type StageInput,
  type StageKind,
} from '@browtique/shared';
import type { Db } from '../../db/db';
import { emitEvent } from '../integrations/integrations.service';
import { AppError } from '../../http/errors';
import { writeAudit } from '../audit/audit.repo';

type Reason = DealHistoryItem['reason'];

const notFound = (what: string) => new AppError(404, 'not_found', `${what} não encontrado.`);

// ---------- Funis e etapas ----------

interface StageRow {
  id: string;
  funnel_id: string;
  name: string;
  color: StageColor;
  kind: StageKind;
  position: number;
  hidden: boolean;
}
const toStage = (r: StageRow): FunnelStage => ({ id: r.id, name: r.name, color: r.color, kind: r.kind, position: r.position, hidden: r.hidden });

/** Garante que existe um funil padrão (é nele que as conversas novas entram). */
export async function ensureDefaultFunnel(db: Db): Promise<string> {
  const { rows } = await db.query<{ id: string }>('SELECT id FROM funnels WHERE is_default');
  if (rows[0]) return rows[0].id;
  const created = await db.query<{ id: string }>(
    `INSERT INTO funnels (name, is_default) VALUES ('Atendimento', true)
     ON CONFLICT (is_default) WHERE is_default DO NOTHING RETURNING id`,
  );
  const id = created.rows[0]?.id ?? (await db.query<{ id: string }>('SELECT id FROM funnels WHERE is_default')).rows[0]!.id;
  if (created.rows[0]) {
    for (const [i, s] of DEFAULT_STAGES.entries()) {
      await db.query('INSERT INTO funnel_stages (funnel_id, name, color, kind, position) VALUES ($1, $2, $3, $4, $5)', [
        id,
        s.name,
        s.color,
        s.kind,
        i,
      ]);
    }
  }
  return id;
}

export async function listFunnels(db: Db): Promise<Funnel[]> {
  await ensureDefaultFunnel(db);
  const funnels = await db.query<{ id: string; name: string; is_default: boolean }>(
    'SELECT id, name, is_default FROM funnels ORDER BY is_default DESC, position, created_at',
  );
  const stages = await db.query<StageRow>('SELECT * FROM funnel_stages ORDER BY position, name');
  return funnels.rows.map((f) => ({
    id: f.id,
    name: f.name,
    isDefault: f.is_default,
    stages: stages.rows.filter((s) => s.funnel_id === f.id).map(toStage),
  }));
}

export async function getFunnel(db: Db, id: string): Promise<Funnel> {
  const funnel = (await listFunnels(db)).find((f) => f.id === id);
  if (!funnel) throw notFound('Funil');
  return funnel;
}

/** Funil novo já nasce com as etapas padrão (dá para editar depois). */
export async function createFunnel(db: Db, actorId: string, name: string): Promise<Funnel> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO funnels (name, position) VALUES ($1, (SELECT COALESCE(MAX(position), 0) + 1 FROM funnels)) RETURNING id`,
    [name],
  );
  const id = rows[0]!.id;
  for (const [i, s] of DEFAULT_STAGES.entries()) {
    await db.query('INSERT INTO funnel_stages (funnel_id, name, color, kind, position) VALUES ($1, $2, $3, $4, $5)', [
      id,
      s.name,
      s.color,
      s.kind,
      i,
    ]);
  }
  await writeAudit(db, { actorUserId: actorId, action: 'funnel.created', target: id });
  return getFunnel(db, id);
}

export async function renameFunnel(db: Db, id: string, name: string): Promise<Funnel> {
  await getFunnel(db, id);
  await db.query('UPDATE funnels SET name = $2 WHERE id = $1', [id, name]);
  return getFunnel(db, id);
}

export async function deleteFunnel(db: Db, actorId: string, id: string) {
  const funnel = await getFunnel(db, id);
  if (funnel.isDefault) throw new AppError(400, 'validation', 'O funil padrão não pode ser excluído.');
  await db.query('DELETE FROM funnels WHERE id = $1', [id]);
  await writeAudit(db, { actorUserId: actorId, action: 'funnel.deleted', target: id, details: { name: funnel.name } });
}

async function stageOf(db: Db, stageId: string): Promise<StageRow> {
  const { rows } = await db.query<StageRow>('SELECT * FROM funnel_stages WHERE id = $1', [stageId]);
  if (!rows[0]) throw notFound('Etapa');
  return rows[0];
}

export async function createStage(db: Db, funnelId: string, input: StageInput): Promise<Funnel> {
  await getFunnel(db, funnelId);
  await db.query(
    `INSERT INTO funnel_stages (funnel_id, name, color, kind, position)
     VALUES ($1, $2, $3, $4, (SELECT COALESCE(MAX(position), -1) + 1 FROM funnel_stages WHERE funnel_id = $1))`,
    [funnelId, input.name, input.color, input.kind],
  );
  return getFunnel(db, funnelId);
}

export async function updateStage(db: Db, stageId: string, input: StageInput): Promise<Funnel> {
  const stage = await stageOf(db, stageId);
  await db.query('UPDATE funnel_stages SET name = $2, color = $3, kind = $4, hidden = $5 WHERE id = $1', [stageId, input.name, input.color, input.kind, input.hidden]);
  return getFunnel(db, stage.funnel_id);
}

/** Excluir etapa: os cartões dela vão para `moveTo` (ou não deixa, se houver cartões e nenhum destino). */
export async function deleteStage(db: Db, stageId: string, moveTo: string | null): Promise<Funnel> {
  const stage = await stageOf(db, stageId);
  const { rows } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM deals WHERE stage_id = $1', [stageId]);
  const count = rows[0]!.n;
  const funnel = await getFunnel(db, stage.funnel_id);
  if (funnel.stages.length <= 1) throw new AppError(400, 'validation', 'O funil precisa de pelo menos uma etapa.');
  if (count > 0) {
    if (!moveTo) throw new AppError(400, 'validation', `Esta etapa tem ${count} ${count === 1 ? 'cartão' : 'cartões'}. Escolha para onde mover.`);
    const target = await stageOf(db, moveTo);
    if (target.funnel_id !== stage.funnel_id || target.id === stageId) throw new AppError(400, 'validation', 'Etapa de destino inválida.');
    await db.query('UPDATE deals SET stage_id = $2, stage_entered_at = now(), updated_at = now() WHERE stage_id = $1', [stageId, moveTo]);
  }
  await db.query('DELETE FROM funnel_stages WHERE id = $1', [stageId]);
  return getFunnel(db, stage.funnel_id);
}

export async function reorderStages(db: Db, funnelId: string, ids: string[]): Promise<Funnel> {
  const funnel = await getFunnel(db, funnelId);
  const current = new Set(funnel.stages.map((s) => s.id));
  if (ids.length !== current.size || ids.some((id) => !current.has(id))) {
    throw new AppError(400, 'validation', 'A nova ordem precisa ter todas as etapas do funil.');
  }
  for (const [i, id] of ids.entries()) await db.query('UPDATE funnel_stages SET position = $2 WHERE id = $1', [id, i]);
  return getFunnel(db, funnelId);
}

// ---------- Cartões ----------

interface DealRow {
  id: string;
  funnel_id: string;
  stage_id: string;
  phone: string;
  name: string;
  value_cents: number | null;
  notes: string;
  stage_entered_at: Date;
  created_at: Date;
  client_id: string | null;
  client_name: string | null;
  conversation_id: string | null;
  contact_name: string | null;
  last_message_preview: string | null;
  last_message_at: Date | null;
  service_id: string | null;
  service_name: string | null;
  assigned_id: string | null;
  assigned_name: string | null;
}

const DEAL_SELECT = `
  SELECT d.id, d.funnel_id, d.stage_id, d.phone, d.name, d.value_cents, d.notes, d.stage_entered_at, d.created_at,
         c.id AS client_id, c.name AS client_name,
         cv.id AS conversation_id, cv.contact_name, cv.last_message_preview, cv.last_message_at,
         s.id AS service_id, s.name AS service_name,
         u.id AS assigned_id, u.name AS assigned_name
    FROM deals d
    LEFT JOIN clients c ON c.phone = d.phone AND c.anonymized_at IS NULL
    LEFT JOIN conversations cv ON cv.phone = d.phone
    LEFT JOIN services s ON s.id = d.service_id
    LEFT JOIN users u ON u.id = d.assigned_user_id`;

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);
const toDeal = (r: DealRow): Deal => ({
  id: r.id,
  funnelId: r.funnel_id,
  stageId: r.stage_id,
  phone: r.phone,
  name: r.client_name ?? r.contact_name ?? (r.name || formatPhone(r.phone)),
  client: r.client_id ? { id: r.client_id, name: r.client_name ?? '' } : null,
  conversationId: r.conversation_id,
  lastMessagePreview: r.last_message_preview,
  lastMessageAt: iso(r.last_message_at),
  valueCents: r.value_cents,
  service: r.service_id ? { id: r.service_id, name: r.service_name ?? '' } : null,
  assignedTo: r.assigned_id ? { id: r.assigned_id, name: r.assigned_name ?? '' } : null,
  notes: r.notes,
  stageEnteredAt: iso(r.stage_entered_at)!,
  createdAt: iso(r.created_at)!,
});

export async function getDeal(db: Db, id: string): Promise<Deal> {
  const { rows } = await db.query<DealRow>(`${DEAL_SELECT} WHERE d.id = $1`, [id]);
  if (!rows[0]) throw notFound('Cartão');
  return toDeal(rows[0]);
}

export async function board(db: Db, funnelId: string, q = ''): Promise<FunnelBoard> {
  const funnel = await getFunnel(db, funnelId);
  const params: unknown[] = [funnelId];
  let where = 'd.funnel_id = $1';
  const term = q.trim();
  if (term) {
    params.push(`%${term.toLowerCase()}%`);
    where += ` AND (lower(coalesce(c.name, cv.contact_name, d.name)) LIKE $2`;
    const digits = term.replace(/\D/g, '');
    if (digits.length >= 3) {
      params.push(`%${digits}%`);
      where += ` OR d.phone LIKE $3`;
    }
    where += ')';
  }
  const { rows } = await db.query<DealRow>(`${DEAL_SELECT} WHERE ${where} ORDER BY d.stage_entered_at DESC LIMIT 2000`, params);
  return { funnel, deals: rows.map(toDeal) };
}

/** Cartões de um telefone em todos os funis (para mostrar a etapa dentro do WhatsApp). */
export async function dealsByPhone(db: Db, phone: string): Promise<Deal[]> {
  const { rows } = await db.query<DealRow>(`${DEAL_SELECT} WHERE d.phone = $1 ORDER BY d.created_at`, [phone]);
  return rows.map(toDeal);
}

async function log(db: Db, dealId: string, from: string | null, to: string, reason: Reason, by: string | null) {
  await db.query('INSERT INTO deal_stage_history (deal_id, from_stage_id, to_stage_id, reason, by_user_id) VALUES ($1, $2, $3, $4, $5)', [
    dealId,
    from,
    to,
    reason,
    by,
  ]);
}

async function firstStage(db: Db, funnelId: string, kind?: StageKind): Promise<StageRow | null> {
  const { rows } = await db.query<StageRow>(
    `SELECT * FROM funnel_stages WHERE funnel_id = $1 ${kind ? 'AND kind = $2' : ''} ORDER BY position LIMIT 1`,
    kind ? [funnelId, kind] : [funnelId],
  );
  return rows[0] ?? null;
}

export async function createDeal(
  db: Db,
  actorId: string | null,
  funnelId: string,
  input: { phone: string; name?: string; stageId?: string },
  reason: Reason = 'criado',
): Promise<Deal> {
  await getFunnel(db, funnelId);
  const stage = input.stageId
    ? await stageOf(db, input.stageId)
    : ((await firstStage(db, funnelId, 'entrada')) ?? (await firstStage(db, funnelId)));
  if (!stage || stage.funnel_id !== funnelId) throw new AppError(400, 'validation', 'Etapa inválida para este funil.');
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO deals (funnel_id, stage_id, phone, name) VALUES ($1, $2, $3, $4)
     ON CONFLICT (funnel_id, phone) DO NOTHING RETURNING id`,
    [funnelId, stage.id, input.phone, input.name ?? ''],
  );
  if (!rows[0]) throw new AppError(409, 'conflict', 'Este contato já está neste funil.');
  await log(db, rows[0].id, null, stage.id, reason, actorId);
  return getDeal(db, rows[0].id);
}

export async function moveDeal(db: Db, actorId: string | null, dealId: string, stageId: string, reason: Reason = 'manual'): Promise<Deal> {
  const deal = await getDeal(db, dealId);
  const stage = await stageOf(db, stageId);
  if (stage.funnel_id !== deal.funnelId) throw new AppError(400, 'validation', 'A etapa é de outro funil.');
  if (deal.stageId === stageId) return deal;
  await db.query('UPDATE deals SET stage_id = $2, stage_entered_at = now(), updated_at = now() WHERE id = $1', [dealId, stageId]);
  await log(db, dealId, deal.stageId, stageId, reason, actorId);
  emitEvent(db, 'cartao_movido', { dealId, phone: deal.phone, name: deal.name, fromStageId: deal.stageId, toStageId: stageId, reason });
  return getDeal(db, dealId);
}

export async function updateDeal(db: Db, dealId: string, patch: DealPatch): Promise<Deal> {
  await getDeal(db, dealId);
  if (patch.serviceId) {
    const { rows } = await db.query('SELECT 1 FROM services WHERE id = $1', [patch.serviceId]);
    if (!rows.length) throw new AppError(400, 'validation', 'Serviço não encontrado.');
  }
  if (patch.assignedUserId) {
    const { rows } = await db.query('SELECT 1 FROM users WHERE id = $1 AND active', [patch.assignedUserId]);
    if (!rows.length) throw new AppError(400, 'validation', 'Usuária não encontrada.');
  }
  await db.query(
    `UPDATE deals SET
        value_cents = CASE WHEN $2 THEN $3::int ELSE value_cents END,
        service_id = CASE WHEN $4 THEN $5::uuid ELSE service_id END,
        assigned_user_id = CASE WHEN $6 THEN $7::uuid ELSE assigned_user_id END,
        notes = COALESCE($8, notes),
        updated_at = now()
      WHERE id = $1`,
    [
      dealId,
      patch.valueCents !== undefined,
      patch.valueCents ?? null,
      patch.serviceId !== undefined,
      patch.serviceId ?? null,
      patch.assignedUserId !== undefined,
      patch.assignedUserId ?? null,
      patch.notes ?? null,
    ],
  );
  return getDeal(db, dealId);
}

/** Mover, copiar (para qualquer funil) ou excluir vários cartões de uma vez. */
export async function batchDeals(db: Db, actorId: string, input: DealBatch): Promise<DealBatchResult> {
  let done = 0;
  let skipped = 0;
  if (input.action === 'excluir') {
    for (const id of input.ids) {
      await deleteDeal(db, actorId, id).then(() => done++, () => skipped++);
    }
    return { done, skipped };
  }
  const target = await stageOf(db, input.stageId);
  for (const id of input.ids) {
    const deal = await getDeal(db, id);
    if (input.action === 'mover') {
      if (target.funnel_id !== deal.funnelId) {
        skipped++;
        continue;
      }
      await moveDeal(db, actorId, id, target.id);
      done++;
      continue;
    }
    // Copiar: mesmo contato, mesmos dados, no funil/etapa de destino.
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO deals (funnel_id, stage_id, phone, name, value_cents, service_id, assigned_user_id, notes)
       SELECT $2, $3, phone, name, value_cents, service_id, assigned_user_id, notes FROM deals WHERE id = $1
       ON CONFLICT (funnel_id, phone) DO NOTHING RETURNING id`,
      [id, target.funnel_id, target.id],
    );
    if (!rows[0]) {
      skipped++;
      continue;
    }
    await log(db, rows[0].id, null, target.id, 'criado', actorId);
    done++;
  }
  return { done, skipped };
}

/** Limpar etapa: tira todos os cartões dela (para outra etapa do mesmo funil, ou excluindo). */
export async function clearStage(db: Db, actorId: string, stageId: string, moveTo: string | null): Promise<number> {
  const stage = await stageOf(db, stageId);
  const { rows } = await db.query<{ id: string }>('SELECT id FROM deals WHERE stage_id = $1', [stageId]);
  if (moveTo) {
    const target = await stageOf(db, moveTo);
    if (target.funnel_id !== stage.funnel_id || target.id === stageId) throw new AppError(400, 'validation', 'Etapa de destino inválida.');
    for (const r of rows) await moveDeal(db, actorId, r.id, moveTo);
  } else {
    await db.query('DELETE FROM deals WHERE stage_id = $1', [stageId]);
    await writeAudit(db, { actorUserId: actorId, action: 'stage.cleared', target: stageId, details: { count: rows.length } });
  }
  return rows.length;
}

export async function deleteDeal(db: Db, actorId: string, dealId: string) {
  const deal = await getDeal(db, dealId);
  await db.query('DELETE FROM deals WHERE id = $1', [dealId]);
  await writeAudit(db, { actorUserId: actorId, action: 'deal.deleted', target: dealId, details: { phone: deal.phone } });
}

export async function dealHistory(db: Db, dealId: string): Promise<DealHistoryItem[]> {
  await getDeal(db, dealId);
  const { rows } = await db.query<{ from_name: string | null; to_name: string | null; at: Date; by_name: string | null; reason: Reason }>(
    `SELECT fs.name AS from_name, ts.name AS to_name, h.at, u.name AS by_name, h.reason
       FROM deal_stage_history h
       LEFT JOIN funnel_stages fs ON fs.id = h.from_stage_id
       LEFT JOIN funnel_stages ts ON ts.id = h.to_stage_id
       LEFT JOIN users u ON u.id = h.by_user_id
      WHERE h.deal_id = $1 ORDER BY h.at DESC, h.id`,
    [dealId],
  );
  return rows.map((r) => ({ fromStage: r.from_name, toStage: r.to_name ?? 'Etapa excluída', at: iso(r.at)!, by: r.by_name, reason: r.reason }));
}

// ---------- Movimento automático ----------

/** Conversa nova no WhatsApp: entra no funil padrão, se o contato ainda não estiver nele. */
export async function onNewConversation(db: Db, phone: string, name: string | null) {
  const funnelId = await ensureDefaultFunnel(db);
  const { rows } = await db.query('SELECT 1 FROM deals WHERE funnel_id = $1 AND phone = $2', [funnelId, phone]);
  if (rows.length) return;
  await createDeal(db, null, funnelId, { phone, name: name ?? '' }, 'conversa').catch(() => {});
}

/**
 * Horário marcado: os cartões do contato vão para a etapa "agendada" de cada funil
 * (cartões já atendidos ou perdidos ficam onde estão). Sem cartão, cria no funil padrão.
 */
export async function onAppointmentBooked(db: Db, actorId: string | null, phone: string, name: string, serviceId: string | null) {
  await moveByKind(db, actorId, phone, name, 'agendada', 'agenda', ['ganha', 'perdida', 'agendada'], serviceId);
}

/** Pagamento lançado no caixa: os cartões do contato vão para a etapa "ganha". */
export async function onPaymentRecorded(db: Db, actorId: string, phone: string, name: string) {
  await moveByKind(db, actorId, phone, name, 'ganha', 'caixa', ['ganha'], null);
}

async function moveByKind(
  db: Db,
  actorId: string | null,
  phone: string,
  name: string,
  kind: StageKind,
  reason: Reason,
  skipFrom: StageKind[],
  serviceId: string | null,
) {
  const defaultId = await ensureDefaultFunnel(db);
  const { rows } = await db.query<{ id: string; funnel_id: string; kind: StageKind; service_id: string | null }>(
    `SELECT d.id, d.funnel_id, s.kind, d.service_id FROM deals d JOIN funnel_stages s ON s.id = d.stage_id WHERE d.phone = $1`,
    [phone],
  );
  if (rows.length === 0) {
    const target = await firstStage(db, defaultId, kind);
    if (!target) return;
    const deal = await createDeal(db, actorId, defaultId, { phone, name, stageId: target.id }, reason).catch(() => null);
    if (deal && serviceId) await updateDeal(db, deal.id, { serviceId });
    return;
  }
  for (const d of rows) {
    if (skipFrom.includes(d.kind)) continue;
    const target = await firstStage(db, d.funnel_id, kind);
    if (!target) continue;
    await moveDeal(db, actorId, d.id, target.id, reason);
    if (serviceId && !d.service_id) await updateDeal(db, d.id, { serviceId });
  }
}

// ---------- Relatório ----------

export async function funnelReport(db: Db, funnelId: string, from: string, to: string): Promise<FunnelReport> {
  const funnel = await getFunnel(db, funnelId);
  // Período em datas de São Paulo: [from 00:00, to+1 00:00).
  const range = [`${from}T00:00:00-03:00`, `${to}T00:00:00-03:00`];
  const current = await db.query<{ stage_id: string; n: number; value: number }>(
    `SELECT stage_id, count(*)::int AS n, COALESCE(sum(value_cents), 0)::int AS value FROM deals WHERE funnel_id = $1 GROUP BY stage_id`,
    [funnelId],
  );
  const reached = await db.query<{ stage_id: string; n: number }>(
    `SELECT h.to_stage_id AS stage_id, count(DISTINCT h.deal_id)::int AS n
       FROM deal_stage_history h JOIN deals d ON d.id = h.deal_id
      WHERE d.funnel_id = $1 AND h.at >= $2::timestamptz AND h.at < $3::timestamptz + interval '1 day'
      GROUP BY h.to_stage_id`,
    [funnelId, ...range],
  );
  // Tempo em cada etapa: do momento em que entrou até a próxima mudança (ou agora).
  const durations = await db.query<{ stage_id: string; hours: number }>(
    `SELECT stage_id, avg(hours)::float AS hours FROM (
       SELECT h.to_stage_id AS stage_id,
              EXTRACT(EPOCH FROM (COALESCE(lead(h.at) OVER (PARTITION BY h.deal_id ORDER BY h.at), now()) - h.at)) / 3600 AS hours
         FROM deal_stage_history h JOIN deals d ON d.id = h.deal_id
        WHERE d.funnel_id = $1
     ) t
     WHERE stage_id IS NOT NULL GROUP BY stage_id`,
    [funnelId],
  );
  const entered = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM deals WHERE funnel_id = $1 AND created_at >= $2::timestamptz AND created_at < $3::timestamptz + interval '1 day'`,
    [funnelId, ...range],
  );
  const byStage = <T extends { stage_id: string }>(rows: T[]) => new Map(rows.map((r) => [r.stage_id, r]));
  const cur = byStage(current.rows);
  const rea = byStage(reached.rows);
  const dur = byStage(durations.rows);

  let previous: number | null = null;
  const stages = funnel.stages.map((s) => {
    const reachedN = rea.get(s.id)?.n ?? 0;
    // A conversão compara com a etapa anterior "do caminho" (perdida não entra na sequência).
    const conversionPct = s.kind === 'perdida' || previous === null || previous === 0 ? null : Math.round((reachedN / previous) * 100);
    if (s.kind !== 'perdida') previous = reachedN;
    const hours = dur.get(s.id)?.hours;
    return {
      stageId: s.id,
      name: s.name,
      kind: s.kind,
      current: cur.get(s.id)?.n ?? 0,
      valueCents: cur.get(s.id)?.value ?? 0,
      reached: reachedN,
      conversionPct,
      avgHours: hours === undefined ? null : Math.round(hours * 10) / 10,
    };
  });
  const sumKind = (kind: StageKind, field: 'reached' | 'valueCents') =>
    stages.filter((s) => s.kind === kind).reduce((n, s) => n + s[field], 0);
  return {
    funnelId,
    from,
    to,
    stages,
    entered: entered.rows[0]!.n,
    won: sumKind('ganha', 'reached'),
    lost: sumKind('perdida', 'reached'),
    wonValueCents: sumKind('ganha', 'valueCents'),
  };
}
