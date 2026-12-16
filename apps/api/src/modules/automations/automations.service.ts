import {
  addDays,
  nextRepeat,
  appointmentVars,
  automationSettingsSchema,
  confirmationAnswer,
  CONFIRM_OPTIONS,
  DEFAULT_AUTOMATION_SETTINGS,
  fillTemplate,
  spToUtc,
  utcToSp,
  type AftercareRule,
  type AftercareRuleInput,
  type AutomationKind,
  type AppointmentMessage,
  type AppointmentMessages,
  type AutomationSettings,
  type FollowUpRule,
  type FollowUpRuleInput,
  type QueuedMessage,
  type QueueStatus,
  type Repeat,
} from '@browtique/shared';
import { notify, professionalOfAppointment } from '../notifications/notifications.service';
import type { Ctx } from '../../context';
import { recordStatus } from '../schedule/schedule.repo';
import type { Db } from '../../db/db';
import { AppError } from '../../http/errors';
import { writeAudit } from '../audit/audit.repo';
import { moveDeal } from '../funnel/funnel.service';
import { sendQuickReply } from '../whatsapp/quick-replies';
import type { InboundText } from '../whatsapp/hooks';
import { setAttention, upsertConversation } from '../whatsapp/whatsapp.repo';
import { sendChoice, sendMessage } from '../whatsapp/whatsapp.service';

const SETTINGS_KEY = 'automations';
const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);
const brDate = (date: string) => date.split('-').reverse().slice(0, 2).join('/');

// ---------- Configuração ----------

export async function getSettings(db: Db): Promise<AutomationSettings> {
  const { rows } = await db.query<{ value: unknown }>('SELECT value FROM settings WHERE key = $1', [SETTINGS_KEY]);
  if (!rows[0]) return DEFAULT_AUTOMATION_SETTINGS;
  const parsed = automationSettingsSchema.safeParse(rows[0].value);
  return parsed.success ? parsed.data : DEFAULT_AUTOMATION_SETTINGS;
}

export async function saveSettings(db: Db, actorId: string, input: AutomationSettings): Promise<AutomationSettings> {
  await db.query(
    `INSERT INTO settings (key, value, updated_by, updated_at) VALUES ($1, $2::jsonb, $3, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [SETTINGS_KEY, JSON.stringify(input), actorId],
  );
  await writeAudit(db, { actorUserId: actorId, action: 'automations.settings_updated', details: { paused: input.paused } });
  return input;
}

// ---------- Regras de pós-atendimento ----------

export async function listAftercare(db: Db): Promise<AftercareRule[]> {
  const { rows } = await db.query<{
    id: string;
    name: string;
    days_after: number;
    service_id: string | null;
    service_name: string | null;
    send_at: string;
    text: string;
    quick_reply_id: string | null;
    qr_title: string | null;
    enabled: boolean;
    professional_ids: string[] | null;
  }>(
    `SELECT r.*, s.name AS service_name, q.title AS qr_title FROM aftercare_rules r
       LEFT JOIN services s ON s.id = r.service_id LEFT JOIN quick_replies q ON q.id = r.quick_reply_id
      ORDER BY r.days_after, r.created_at`,
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    daysAfter: r.days_after,
    serviceId: r.service_id,
    serviceName: r.service_name,
    sendAt: r.send_at,
    text: r.text,
    quickReplyId: r.quick_reply_id,
    quickReplyTitle: r.qr_title,
    enabled: r.enabled,
    professionalIds: r.professional_ids,
  }));
}

export async function saveAftercare(db: Db, id: string | null, r: AftercareRuleInput): Promise<AftercareRule[]> {
  const params = [r.name, r.daysAfter, r.serviceId, r.sendAt, r.text, r.quickReplyId, r.enabled, r.professionalIds];
  if (id) {
    const { rows } = await db.query(
      `UPDATE aftercare_rules SET name = $2, days_after = $3, service_id = $4, send_at = $5, text = $6, quick_reply_id = $7, enabled = $8,
             professional_ids = $9::uuid[]
        WHERE id = $1 RETURNING id`,
      [id, ...params],
    );
    if (!rows.length) throw new AppError(404, 'not_found', 'Regra não encontrada.');
  } else {
    await db.query(
      'INSERT INTO aftercare_rules (name, days_after, service_id, send_at, text, quick_reply_id, enabled, professional_ids) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::uuid[])',
      params,
    );
  }
  return listAftercare(db);
}

// ---------- Regras de follow-up ----------

export async function listFollowUps(db: Db): Promise<FollowUpRule[]> {
  const { rows } = await db.query<{
    id: string;
    stage_id: string;
    stage_name: string;
    funnel_name: string;
    after_hours: number;
    move_to_stage_id: string | null;
    move_name: string | null;
    text: string;
    quick_reply_id: string | null;
    qr_title: string | null;
    enabled: boolean;
  }>(
    `SELECT r.*, s.name AS stage_name, f.name AS funnel_name, m.name AS move_name, q.title AS qr_title
       FROM followup_rules r
       JOIN funnel_stages s ON s.id = r.stage_id JOIN funnels f ON f.id = s.funnel_id
       LEFT JOIN funnel_stages m ON m.id = r.move_to_stage_id LEFT JOIN quick_replies q ON q.id = r.quick_reply_id
      ORDER BY f.name, s.position, r.after_hours`,
  );
  return rows.map((r) => ({
    id: r.id,
    stageId: r.stage_id,
    stageName: r.stage_name,
    funnelName: r.funnel_name,
    afterHours: r.after_hours,
    moveToStageId: r.move_to_stage_id,
    moveToStageName: r.move_name,
    text: r.text,
    quickReplyId: r.quick_reply_id,
    quickReplyTitle: r.qr_title,
    enabled: r.enabled,
  }));
}

export async function saveFollowUp(db: Db, id: string | null, r: FollowUpRuleInput): Promise<FollowUpRule[]> {
  if (r.moveToStageId) {
    const { rows } = await db.query<{ same: boolean }>(
      'SELECT a.funnel_id = b.funnel_id AS same FROM funnel_stages a, funnel_stages b WHERE a.id = $1 AND b.id = $2',
      [r.stageId, r.moveToStageId],
    );
    if (!rows[0]?.same) throw new AppError(400, 'validation', 'A etapa de destino precisa ser do mesmo funil.');
  }
  const params = [r.stageId, r.afterHours, r.moveToStageId, r.text, r.quickReplyId, r.enabled];
  if (id) {
    const { rows } = await db.query(
      `UPDATE followup_rules SET stage_id = $2, after_hours = $3, move_to_stage_id = $4, text = $5, quick_reply_id = $6, enabled = $7
        WHERE id = $1 RETURNING id`,
      [id, ...params],
    );
    if (!rows.length) throw new AppError(404, 'not_found', 'Regra não encontrada.');
  } else {
    await db.query(
      'INSERT INTO followup_rules (stage_id, after_hours, move_to_stage_id, text, quick_reply_id, enabled) VALUES ($1, $2, $3, $4, $5, $6)',
      params,
    );
  }
  return listFollowUps(db);
}

export async function deleteRule(db: Db, table: 'aftercare_rules' | 'followup_rules', id: string) {
  await db.query(`DELETE FROM ${table} WHERE id = $1`, [id]);
}

// ---------- Fila ----------

interface QueueRow {
  id: string;
  repeat: Repeat;
  created_by: string | null;
  kind: AutomationKind;
  phone: string;
  name: string;
  conversation_id: string | null;
  text: string;
  quick_reply_id: string | null;
  qr_title: string | null;
  due_at: Date;
  status: QueueStatus;
  note: string | null;
  cancel_if_reply_since: Date | null;
  appointment_id: string | null;
  deal_id: string | null;
  move_to_stage_id: string | null;
  sent_at: Date | null;
  created_name: string | null;
}

const QUEUE_SELECT = `
  SELECT a.*, q.title AS qr_title, u.name AS created_name
    FROM automation_queue a
    LEFT JOIN quick_replies q ON q.id = a.quick_reply_id
    LEFT JOIN users u ON u.id = a.created_by`;

const toQueued = (r: QueueRow): QueuedMessage => ({
  id: r.id,
  kind: r.kind,
  phone: r.phone,
  name: r.name,
  conversationId: r.conversation_id,
  preview: r.quick_reply_id ? `⚡ ${r.qr_title ?? 'Resposta rápida'}` : r.text,
  dueAt: iso(r.due_at)!,
  status: r.status,
  note: r.note,
  sentAt: iso(r.sent_at),
  createdBy: r.created_name,
  repeat: r.repeat,
});

export async function listQueue(db: Db, opts: { status: 'pendente' | 'historico'; conversationId?: string }): Promise<QueuedMessage[]> {
  const params: unknown[] = [];
  const where = [opts.status === 'pendente' ? `a.status = 'pendente'` : `a.status <> 'pendente'`];
  if (opts.conversationId) {
    params.push(opts.conversationId);
    where.push(`a.conversation_id = $${params.length}`);
  }
  const order = opts.status === 'pendente' ? 'a.due_at ASC' : 'GREATEST(a.sent_at, a.created_at) DESC';
  const { rows } = await db.query<QueueRow>(`${QUEUE_SELECT} WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT 200`, params);
  return rows.map(toQueued);
}

interface Enqueue {
  kind: AutomationKind;
  dedupeKey: string | null;
  phone: string;
  name: string;
  conversationId?: string | null;
  text?: string;
  quickReplyId?: string | null;
  dueAt: Date;
  cancelIfReplySince?: Date | null;
  appointmentId?: string | null;
  dealId?: string | null;
  moveToStageId?: string | null;
  awaitingReply?: boolean;
  createdBy?: string | null;
  repeat?: Repeat;
}

/** Coloca na fila; com a mesma chave (dedupe), não repete. Devolve se entrou. */
export async function enqueue(db: Db, e: Enqueue): Promise<string | null> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO automation_queue (kind, dedupe_key, phone, name, conversation_id, text, quick_reply_id, due_at, cancel_if_reply_since,
                                   appointment_id, deal_id, move_to_stage_id, awaiting_reply, created_by, repeat)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
     ON CONFLICT (dedupe_key) DO NOTHING RETURNING id`,
    [
      e.kind,
      e.dedupeKey,
      e.phone,
      e.name,
      e.conversationId ?? null,
      e.text ?? '',
      e.quickReplyId ?? null,
      e.dueAt.toISOString(),
      e.cancelIfReplySince?.toISOString() ?? null,
      e.appointmentId ?? null,
      e.dealId ?? null,
      e.moveToStageId ?? null,
      e.awaitingReply ?? false,
      e.createdBy ?? null,
      e.repeat ?? 'nunca',
    ],
  );
  return rows[0]?.id ?? null;
}

export async function cancelQueued(db: Db, id: string, note = 'Cancelada pela equipe') {
  const { rows } = await db.query(`UPDATE automation_queue SET status = 'cancelada', note = $2 WHERE id = $1 AND status = 'pendente' RETURNING id`, [
    id,
    note,
  ]);
  if (!rows.length) throw new AppError(400, 'validation', 'Esta mensagem não está mais na fila.');
}

/** Mensagem agendada pela equipe dentro da conversa. */
export async function scheduleMessage(
  db: Db,
  userId: string,
  conversationId: string,
  input: { dueAt: string; text: string; quickReplyId: string | null; repeat?: Repeat },
  now = new Date(),
) {
  const due = new Date(input.dueAt);
  if (due.getTime() < now.getTime() - 60_000) throw new AppError(400, 'validation', 'Escolha um horário no futuro.');
  const { rows } = await db.query<{ phone: string; contact_name: string | null }>('SELECT phone, contact_name FROM conversations WHERE id = $1', [
    conversationId,
  ]);
  if (!rows[0]) throw new AppError(404, 'not_found', 'Conversa não encontrada.');
  const id = await enqueue(db, {
    kind: 'agendada',
    dedupeKey: null,
    phone: rows[0].phone,
    name: rows[0].contact_name ?? '',
    conversationId,
    text: input.text,
    quickReplyId: input.quickReplyId,
    dueAt: due,
    createdBy: userId,
    repeat: input.repeat ?? 'nunca',
  });
  return (await listQueue(db, { status: 'pendente', conversationId })).find((q) => q.id === id)!;
}

// ---------- Planejamento (o que entra na fila) ----------

/** Horário de São Paulo "HH:MM" de hoje (ou da data dada) em UTC. */
const at = (date: string, time: string) => spToUtc(date, time);

export async function plan(ctx: Pick<Ctx, 'db'>, now = new Date()): Promise<number> {
  const { db } = ctx;
  const settings = await getSettings(db);
  const today = utcToSp(now).date;
  let added = 0;

  // 0) Ao marcar: horários marcados nas últimas 2 horas, ainda por vir (sai na hora, respeitando a janela).
  if (settings.booking.enabled) {
    const { rows } = await db.query<{ id: string; phone: string; name: string }>(
      `SELECT a.id, c.phone, c.name FROM appointments a JOIN clients c ON c.id = a.client_id
        WHERE a.status IN ('agendado', 'confirmado') AND c.anonymized_at IS NULL
          AND a.created_at > $1::timestamptz - interval '2 hours' AND a.starts_at > $1::timestamptz
          AND ($2::uuid[] IS NULL OR a.professional_id = ANY($2::uuid[]))
          -- Visita com vários serviços: uma mensagem só (pelo primeiro serviço).
          AND (a.visit_id IS NULL OR a.starts_at = (SELECT min(v.starts_at) FROM appointments v WHERE v.visit_id = a.visit_id AND v.status <> 'cancelado'))`,
      [now.toISOString(), settings.booking.professionalIds],
    );
    for (const r of rows) {
      if (await enqueue(db, { kind: 'agendamento', dedupeKey: `agendamento:${r.id}`, phone: r.phone, name: r.name, dueAt: now, appointmentId: r.id }))
        added++;
    }
  }

  // 1) Lembrete da véspera: horários de amanhã ainda "agendados", no horário escolhido.
  if (settings.confirmation.enabled) {
    const tomorrow = addDays(today, 1);
    const { rows } = await db.query<{ id: string; phone: string; name: string; starts_at: Date }>(
      `SELECT a.id, c.phone, c.name, a.starts_at FROM appointments a JOIN clients c ON c.id = a.client_id
        WHERE a.status = 'agendado' AND c.anonymized_at IS NULL
          AND (a.starts_at AT TIME ZONE 'America/Sao_Paulo')::date = $1::date
          AND ($2::uuid[] IS NULL OR a.professional_id = ANY($2::uuid[]))
          -- Visita com vários serviços: uma mensagem só (pelo primeiro serviço).
          AND (a.visit_id IS NULL OR a.starts_at = (SELECT min(v.starts_at) FROM appointments v WHERE v.visit_id = a.visit_id AND v.status <> 'cancelado'))`,
      [tomorrow, settings.confirmation.professionalIds],
    );
    const sendAt = at(today, settings.confirmation.sendAt);
    for (const r of rows) {
      // Marcado depois do horário de envio: manda logo (o motor ainda respeita a janela e o intervalo).
      const due = sendAt > now ? sendAt : now;
      if (await enqueue(db, { kind: 'confirmacao', dedupeKey: `confirmacao:${r.id}`, phone: r.phone, name: r.name, dueAt: due, appointmentId: r.id, awaitingReply: true }))
        added++;
    }
  }

  // 2) Aniversário: clientes que fazem aniversário hoje.
  if (settings.birthday.enabled) {
    const [, month, day] = today.split('-').map(Number);
    const { rows } = await db.query<{ id: string; phone: string; name: string }>(
      `SELECT id, phone, name FROM clients
        WHERE anonymized_at IS NULL AND birth_date IS NOT NULL
          AND EXTRACT(MONTH FROM birth_date) = $1 AND EXTRACT(DAY FROM birth_date) = $2`,
      [month, day],
    );
    const due = at(today, settings.birthday.sendAt);
    for (const r of rows) {
      const text = fillTemplate(settings.birthday.text, { primeiroNome: r.name.split(' ')[0], nome: r.name });
      if (await enqueue(db, { kind: 'aniversario', dedupeKey: `aniversario:${r.id}:${today.slice(0, 4)}`, phone: r.phone, name: r.name, text, dueAt: due > now ? due : now }))
        added++;
    }
  }

  // 3) Pós-atendimento: X dias depois do atendimento (que não foi cancelado nem faltou).
  for (const rule of (await listAftercare(db)).filter((r) => r.enabled)) {
    const day = addDays(today, -rule.daysAfter);
    const { rows } = await db.query<{ id: string; phone: string; name: string; service: string; ends_at: Date }>(
      `SELECT a.id, c.phone, c.name, s.name AS service, a.ends_at FROM appointments a
         JOIN clients c ON c.id = a.client_id JOIN services s ON s.id = a.service_id
        WHERE a.status NOT IN ('cancelado', 'faltou') AND c.anonymized_at IS NULL
          AND (a.starts_at AT TIME ZONE 'America/Sao_Paulo')::date = $1::date
          AND ($2::uuid IS NULL OR a.service_id = $2::uuid)
          AND ($3::uuid[] IS NULL OR a.professional_id = ANY($3::uuid[]))`,
      [day, rule.serviceId, rule.professionalIds],
    );
    for (const r of rows) {
      let due = at(today, rule.sendAt);
      if (due < new Date(r.ends_at)) due = new Date(r.ends_at); // mesmo dia: só depois de terminar
      const text = rule.text ? fillTemplate(rule.text, { primeiroNome: r.name.split(' ')[0], nome: r.name, servico: r.service }) : '';
      const id = await enqueue(db, {
        kind: 'pos_atendimento',
        dedupeKey: `pos:${rule.id}:${r.id}`,
        phone: r.phone,
        name: r.name,
        text,
        quickReplyId: rule.quickReplyId,
        dueAt: due > now ? due : now,
        appointmentId: r.id,
      });
      if (id) added++;
    }
  }

  // 4) Follow-up: cartão parado na etapa há X horas sem a cliente responder.
  for (const rule of (await listFollowUps(db)).filter((r) => r.enabled)) {
    const { rows } = await db.query<{ id: string; phone: string; name: string; stage_entered_at: Date }>(
      `SELECT d.id, d.phone, COALESCE(c.name, cv.contact_name, d.name) AS name, d.stage_entered_at
         FROM deals d
         LEFT JOIN clients c ON c.phone = d.phone AND c.anonymized_at IS NULL
         LEFT JOIN conversations cv ON cv.phone = d.phone
        WHERE d.stage_id = $1 AND d.stage_entered_at <= $2::timestamptz - make_interval(hours => $3)
          AND NOT EXISTS (
            SELECT 1 FROM messages m JOIN conversations x ON x.id = m.conversation_id
             WHERE x.phone = d.phone AND m.direction = 'in' AND m.created_at > d.stage_entered_at)`,
      [rule.stageId, now.toISOString(), rule.afterHours],
    );
    for (const r of rows) {
      const entered = new Date(r.stage_entered_at);
      const text = rule.text ? fillTemplate(rule.text, { primeiroNome: r.name.split(' ')[0], nome: r.name }) : '';
      const id = await enqueue(db, {
        kind: 'follow_up',
        dedupeKey: `fu:${rule.id}:${r.id}:${entered.getTime()}`,
        phone: r.phone,
        name: r.name,
        text,
        quickReplyId: rule.quickReplyId,
        dueAt: now,
        cancelIfReplySince: entered,
        dealId: r.id,
        moveToStageId: rule.moveToStageId,
      });
      if (id) added++;
    }
  }
  return added;
}

// ---------- Envio (respeitando os limites) ----------

/** Intervalo "sorteado" mas estável por mensagem (o mesmo item sempre espera o mesmo tanto). */
function gapFor(id: string, s: AutomationSettings): number {
  const spread = s.maxGapSeconds - s.minGapSeconds;
  if (spread <= 0) return s.minGapSeconds;
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return s.minGapSeconds + (h % (spread + 1));
}

async function finish(db: Db, id: string, status: QueueStatus, note: string | null, conversationId: string | null, at: Date) {
  await db.query(
    `UPDATE automation_queue SET status = $2, note = $3, conversation_id = COALESCE($4, conversation_id),
        sent_at = CASE WHEN $2 = 'enviada' THEN $5::timestamptz ELSE sent_at END WHERE id = $1`,
    [id, status, note, conversationId, at.toISOString()],
  );
}

/**
 * Cliente nova = sem outro horário antes deste e cadastrada até 7 dias antes de marcar.
 * (As clientes importadas do WaSeller não têm histórico aqui, mas o cadastro é antigo: contam como quem já veio.)
 */
const FIRST_VISIT_SQL = `NOT EXISTS (
    SELECT 1 FROM appointments b WHERE b.client_id = a.client_id AND b.id <> a.id
       AND b.status NOT IN ('cancelado', 'faltou') AND b.starts_at < a.starts_at)
  AND c.created_at > a.created_at - interval '7 days'`;

/**
 * Texto de uma mensagem sobre um horário, montado na hora de enviar (o horário pode ter mudado
 * desde que entrou na fila). Null quando não faz mais sentido mandar.
 */
async function appointmentText(
  db: Db,
  kind: 'agendamento' | 'confirmacao',
  appointmentId: string,
  settings: AutomationSettings,
  now: Date,
): Promise<string | null> {
  const { rows } = await db.query<{
    status: string;
    starts_at: Date;
    name: string;
    service: string;
    price_cents: number;
    professional: string;
    first_visit: boolean;
  }>(
    // Visita com vários serviços: a mensagem fala de todos ("Design com Henna + Epilação do Buço") e soma os valores.
    `SELECT a.status, a.starts_at, c.name,
            COALESCE((SELECT string_agg(vs.name, ' + ' ORDER BY v.starts_at) FROM appointments v JOIN services vs ON vs.id = v.service_id
                       WHERE v.visit_id = a.visit_id AND v.status <> 'cancelado'), s.name) AS service,
            COALESCE((SELECT sum(vs.price_cents)::int FROM appointments v JOIN services vs ON vs.id = v.service_id
                       WHERE v.visit_id = a.visit_id AND v.status <> 'cancelado'), s.price_cents) AS price_cents,
            p.name AS professional, (${FIRST_VISIT_SQL}) AS first_visit
       FROM appointments a JOIN clients c ON c.id = a.client_id JOIN services s ON s.id = a.service_id
       JOIN professionals p ON p.id = a.professional_id WHERE a.id = $1`,
    [appointmentId],
  );
  const r = rows[0];
  if (!r || new Date(r.starts_at) <= now) return null;
  if (kind === 'confirmacao' ? r.status !== 'agendado' : !['agendado', 'confirmado'].includes(r.status)) return null;
  const sp = utcToSp(r.starts_at);
  const vars = appointmentVars({
    name: r.name,
    service: r.service,
    priceCents: r.price_cents,
    professional: r.professional,
    date: sp.date,
    time: sp.time,
    weekday: sp.weekday,
    today: utcToSp(now).date,
  });
  const template =
    kind === 'agendamento'
      ? r.first_visit
        ? settings.booking.firstText
        : settings.booking.returnText
      : r.first_visit
        ? settings.confirmation.firstVisitText
        : settings.confirmation.text;
  return fillTemplate(template, vars);
}

const KIND_LABEL: Record<string, string> = {
  agendamento: 'horário marcado',
  confirmacao: 'lembrete',
  aniversario: 'aniversário',
  pos_atendimento: 'pós-atendimento',
  follow_up: 'follow-up',
  agendada: 'mensagem agendada',
};

let sending = false;

/** Manda no máximo uma mensagem por chamada (o relógio chama a cada poucos segundos). */
export async function sendNext(ctx: Ctx, now = new Date()): Promise<'enviada' | 'falhou' | 'cancelada' | null> {
  if (sending) return null;
  sending = true;
  try {
    const { db } = ctx;
    const settings = await getSettings(db);
    if (settings.paused) return null;
    const sp = utcToSp(now);
    const inWindow = sp.time >= settings.windowStart && sp.time < settings.windowEnd;
    const dayStart = spToUtc(sp.date, '00:00');
    const { rows: counts } = await db.query<{ n: number; last: Date | null }>(
      `SELECT count(*)::int AS n, max(sent_at) AS last FROM automation_queue WHERE status = 'enviada' AND sent_at >= $1 AND kind <> 'agendada'`,
      [dayStart.toISOString()],
    );
    const { n: sentToday, last } = counts[0]!;

    // Agendadas pela equipe saem na hora escolhida; automáticas seguem janela, teto do dia e intervalo.
    const { rows } = await db.query<QueueRow>(
      `${QUEUE_SELECT} WHERE a.status = 'pendente' AND a.due_at <= $1
        AND (a.kind = 'agendada' OR ($2 AND $3))
        ORDER BY (a.kind = 'agendada') DESC, a.due_at LIMIT 1`,
      [now.toISOString(), inWindow, sentToday < settings.dailyLimit],
    );
    const item = rows[0];
    if (!item) return null;
    const sinceLast = last ? now.getTime() - new Date(last).getTime() : Infinity;
    if (item.kind !== 'agendada' && sinceLast >= 0 && sinceLast < gapFor(item.id, settings) * 1000) return null;

    // Divulgação (aniversário, pós-atendimento, follow-up) respeita o "SAIR"; lembretes de horário não.
    if (['aniversario', 'pos_atendimento', 'follow_up'].includes(item.kind)) {
      const { rows: out } = await db.query('SELECT 1 FROM opt_outs WHERE phone = $1', [item.phone]);
      if (out.length) return finish(db, item.id, 'cancelada', 'Pediu para não receber (SAIR)', null, now).then(() => 'cancelada');
    }
    // A cliente respondeu depois do momento de corte? Não manda o follow-up.
    if (item.cancel_if_reply_since) {
      const { rows: replied } = await db.query(
        `SELECT 1 FROM messages m JOIN conversations c ON c.id = m.conversation_id
          WHERE c.phone = $1 AND m.direction = 'in' AND m.created_at > $2 LIMIT 1`,
        [item.phone, iso(item.cancel_if_reply_since)],
      );
      if (replied.length) return finish(db, item.id, 'cancelada', 'A cliente respondeu antes', null, now).then(() => 'cancelada');
    }
    if (item.kind === 'follow_up' && item.deal_id) {
      const { rows: deal } = await db.query<{ stage_entered_at: Date }>('SELECT stage_entered_at FROM deals WHERE id = $1', [item.deal_id]);
      if (!deal[0] || (item.cancel_if_reply_since && new Date(deal[0].stage_entered_at).getTime() !== new Date(item.cancel_if_reply_since).getTime())) {
        return finish(db, item.id, 'cancelada', 'O cartão mudou de etapa', null, now).then(() => 'cancelada');
      }
    }
    let text = item.text;
    if ((item.kind === 'confirmacao' || item.kind === 'agendamento') && item.appointment_id) {
      const filled = await appointmentText(db, item.kind, item.appointment_id, settings, now);
      if (!filled) return finish(db, item.id, 'cancelada', 'O horário mudou ou já foi confirmado', null, now).then(() => 'cancelada');
      text = filled;
    }

    const conversationId = item.conversation_id ?? (await upsertConversation(db, item.phone, null));
    let ok = true;
    if (item.quick_reply_id) {
      await sendQuickReply(ctx, null, conversationId, item.quick_reply_id).catch(() => (ok = false));
    } else {
      const sent = await sendMessage(ctx, null, conversationId, text);
      ok = sent.status !== 'falhou';
      // Lembrete da véspera: em seguida, a pergunta com "Sim, confirmo" / "Não, quero remarcar" para tocar.
      if (ok && item.kind === 'confirmacao' && settings.confirmation.buttons) {
        await sendChoice(ctx, conversationId, settings.confirmation.question, [...CONFIRM_OPTIONS]).catch((err) =>
          console.warn(`[automacoes] pergunta do lembrete não foi: ${(err as Error).message}`),
        );
      }
    }
    if (!ok) {
      await finish(db, item.id, 'falhou', 'O WhatsApp não aceitou a mensagem', conversationId, now);
      await notify(db, {
        kind: 'automacao_falhou',
        title: 'Mensagem automática falhou',
        body: `Não saiu para ${item.name || item.phone} (${KIND_LABEL[item.kind] ?? item.kind}). Confira a conexão do WhatsApp.`,
        link: conversationId ? `/whatsapp/${conversationId}` : '/automacoes',
        dedupeKey: `falhou:${item.id}`,
      }, { admins: true });
      return 'falhou';
    }
    await finish(db, item.id, 'enviada', null, conversationId, now);
    // Mensagem que se repete: já deixa a próxima na fila.
    const next = item.kind === 'agendada' ? nextRepeat(new Date(item.due_at), item.repeat ?? 'nunca') : null;
    if (next) {
      await enqueue(db, {
        kind: 'agendada',
        dedupeKey: null,
        phone: item.phone,
        name: item.name,
        conversationId,
        text: item.text,
        quickReplyId: item.quick_reply_id,
        dueAt: next,
        createdBy: item.created_by,
        repeat: item.repeat,
      });
    }
    if (item.deal_id && item.move_to_stage_id) await moveDeal(db, null, item.deal_id, item.move_to_stage_id, 'automacao').catch(() => {});
    return 'enviada';
  } finally {
    sending = false;
  }
}

// ---------- Resposta à confirmação ----------

/** "1" confirma o horário na agenda; "2" deixa um aviso para a equipe remarcar. */
export async function handleInbound(ctx: Ctx, message: InboundText) {
  const answer = confirmationAnswer(message.text);
  if (!answer) return;
  const { db } = ctx;
  const { rows } = await db.query<{ id: string; appointment_id: string | null }>(
    `SELECT id, appointment_id FROM automation_queue
      WHERE kind = 'confirmacao' AND status = 'enviada' AND awaiting_reply AND phone = $1 AND sent_at > now() - interval '3 days'
      ORDER BY sent_at DESC LIMIT 1`,
    [message.phone],
  );
  const pending = rows[0];
  if (!pending?.appointment_id) return;
  const settings = await getSettings(db);
  const { rows: appt } = await db.query<{ name: string; service: string; starts_at: Date }>(
    `SELECT c.name, s.name AS service, a.starts_at FROM appointments a JOIN clients c ON c.id = a.client_id
       JOIN services s ON s.id = a.service_id WHERE a.id = $1`,
    [pending.appointment_id],
  );
  const first = appt[0]?.name.split(' ')[0] ?? null;
  await db.query('UPDATE automation_queue SET awaiting_reply = false, note = $2 WHERE id = $1', [
    pending.id,
    answer === 'confirmar' ? 'A cliente confirmou' : 'A cliente pediu para remarcar',
  ]);
  if (answer === 'confirmar') {
    // Confirma a visita inteira (todos os serviços do bloco).
    const { rows: confirmed } = await db.query<{ id: string }>(
      `UPDATE appointments SET status = 'confirmado', updated_at = now()
        WHERE (id = $1 OR visit_id = (SELECT visit_id FROM appointments WHERE id = $1 AND visit_id IS NOT NULL)) AND status = 'agendado'
        RETURNING id`,
      [pending.appointment_id],
    );
    await recordStatus(db, confirmed.map((r) => r.id), 'confirmado', 'cliente', null);
    await writeAudit(db, { actorUserId: null, action: 'appointment.confirmed_by_client', target: pending.appointment_id });
    if (confirmed.length) {
      const sp = appt[0] ? utcToSp(appt[0].starts_at) : null;
      await notify(db, {
        kind: 'confirmou',
        title: 'Cliente confirmou',
        body: `${appt[0]?.name ?? 'A cliente'} confirmou pelo WhatsApp${sp ? ` o ${appt[0]!.service} de ${brDate(sp.date)} às ${sp.time}` : ''}.`,
        link: '/agenda',
        dedupeKey: `confirmou:${pending.appointment_id}`,
      }, { professionalId: await professionalOfAppointment(db, pending.appointment_id) });
    }
    if (settings.confirmation.thanksText) await sendMessage(ctx, null, message.conversationId, fillTemplate(settings.confirmation.thanksText, { primeiroNome: first }));
  } else {
    const sp = appt[0] ? utcToSp(appt[0].starts_at) : null;
    await setAttention(
      db,
      message.conversationId,
      `Pediu para remarcar${appt[0] ? ` o ${appt[0].service} de ${brDate(sp!.date)} às ${sp!.time}` : ''}.`,
    );
    if (settings.confirmation.rescheduleText) {
      await sendMessage(ctx, null, message.conversationId, fillTemplate(settings.confirmation.rescheduleText, { primeiroNome: first }));
    }
    ctx.events.emit({ type: 'conversation', conversationId: message.conversationId });
    await notify(db, {
      kind: 'remarcar',
      title: 'Cliente quer remarcar',
      body: `${appt[0]?.name ?? 'A cliente'} respondeu "Não, quero remarcar"${appt[0] ? ` o ${appt[0].service} de ${brDate(sp!.date)} às ${sp!.time}` : ''}. O horário continua na agenda.`,
      link: `/whatsapp/${message.conversationId}`,
      dedupeKey: `remarcar:${pending.id}`,
    }, [{ screen: 'agenda' }, { professionalId: await professionalOfAppointment(db, pending.appointment_id) }]);
  }
}

// ---------- Mensagens prontas da agenda ----------

const MONTH_NAMES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

/**
 * Mensagens prontas de um horário (botão WhatsApp na agenda), já preenchidas:
 * confirmação com políticas ou retorno, lembrete (primeiro atendimento ou não), todos os horários do dia,
 * aniversário e cliente que sumiu. A atendente revisa na conversa antes de enviar.
 */
export async function appointmentMessages(db: Db, appointmentId: string, userId: string, now = new Date()): Promise<AppointmentMessages> {
  const { rows } = await db.query<{
    client_id: string;
    starts_at: Date;
    name: string;
    phone: string;
    service: string;
    price_cents: number;
    professional: string;
    first_visit: boolean;
  }>(
    `SELECT a.client_id, a.starts_at, c.name, c.phone, s.name AS service, s.price_cents, p.name AS professional, (${FIRST_VISIT_SQL}) AS first_visit
       FROM appointments a JOIN clients c ON c.id = a.client_id JOIN services s ON s.id = a.service_id
       JOIN professionals p ON p.id = a.professional_id WHERE a.id = $1`,
    [appointmentId],
  );
  const r = rows[0];
  if (!r) throw new AppError(404, 'not_found', 'Horário não encontrado.');
  const settings = await getSettings(db);
  const sp = utcToSp(r.starts_at);
  const vars = appointmentVars({
    name: r.name,
    service: r.service,
    priceCents: r.price_cents,
    professional: r.professional,
    date: sp.date,
    time: sp.time,
    weekday: sp.weekday,
    today: utcToSp(now).date,
  });
  const { rows: me } = await db.query<{ name: string }>('SELECT name FROM users WHERE id = $1', [userId]);
  const atendente = me[0]?.name.split(' ')[0] ?? '';

  // Todos os horários da cliente naquele dia.
  const { rows: sameDay } = await db.query<{ starts_at: Date; service: string; professional: string }>(
    `SELECT a.starts_at, s.name AS service, p.name AS professional FROM appointments a
       JOIN services s ON s.id = a.service_id JOIN professionals p ON p.id = a.professional_id
      WHERE a.client_id = $1 AND a.status NOT IN ('cancelado', 'faltou')
        AND (a.starts_at AT TIME ZONE 'America/Sao_Paulo')::date = $2::date ORDER BY a.starts_at`,
    [r.client_id, sp.date],
  );
  const dayList = sameDay.map((a) => `• ${utcToSp(a.starts_at).time} – ${a.service} com a ${a.professional.split(' ')[0]}`).join('\n');
  const dayText = `Olá #primeiroNome 💖 Passando pra te lembrar dos seus horários de (#dia) #dataExtenso:\n\n${dayList}\n\nCaso precise reagendar, informe com 48h de antecedência. Até lá! 💖`;

  // Última visita (para a mensagem de cliente que sumiu).
  const { rows: last } = await db.query<{ starts_at: Date; service: string }>(
    `SELECT a.starts_at, s.name AS service FROM appointments a JOIN services s ON s.id = a.service_id
      WHERE a.client_id = $1 AND a.status = 'atendido' ORDER BY a.starts_at DESC LIMIT 1`,
    [r.client_id],
  );
  const lastSp = last[0] ? utcToSp(last[0].starts_at) : null;
  const lastVisit = lastSp ? `${Number(lastSp.date.slice(8))} de ${MONTH_NAMES[Number(lastSp.date.slice(5, 7)) - 1]}` : '';

  const fill = (t: string) =>
    fillTemplate(t, { ...vars, atendente, ultimaVisita: lastVisit, ultimoServico: last[0]?.service ?? vars.servico ?? '' });
  const messages: AppointmentMessage[] = [
    {
      key: 'confirmacao',
      title: r.first_visit ? 'Confirmação com políticas (cliente nova)' : 'Próximo agendamento (retorno)',
      text: fill(r.first_visit ? settings.booking.firstText : settings.booking.returnText),
    },
    {
      key: 'lembrete',
      title: r.first_visit ? 'Lembrete do primeiro atendimento' : 'Lembrete',
      text: fill(r.first_visit ? settings.confirmation.firstVisitText : settings.confirmation.text),
    },
    { key: 'dia', title: `Lembrete com todos os horários do dia (${sameDay.length})`, text: fill(dayText) },
    { key: 'retorno', title: 'Próximo agendamento', text: fill(settings.booking.returnText) },
    { key: 'aniversario', title: 'Aniversário', text: fill(settings.birthday.text) },
    { key: 'inativa', title: 'Cliente que sumiu (inativa)', text: fill(settings.messages.inactive) },
  ];
  return { phone: r.phone, clientName: r.name, messages };
}
