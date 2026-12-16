import { fillTemplate, type TeamStats, type TransferInput } from '@browtique/shared';
import type { Ctx } from '../../context';
import type { Db } from '../../db/db';
import { AppError } from '../../http/errors';
import { writeAudit } from '../audit/audit.repo';
import { setAttention, updateConversation } from '../whatsapp/whatsapp.repo';
import { getConversation, sendMessage } from '../whatsapp/whatsapp.service';
import { getDeskSettings } from './desk.settings';
import { notify } from '../notifications/notifications.service';

/** Passa a conversa para outra atendente, com recado (vira o aviso amarelo da conversa). */
export async function transfer(ctx: Ctx, actor: { id: string; name: string }, conversationId: string, input: TransferInput) {
  const { db, events } = ctx;
  await getConversation(db, conversationId);
  const { rows } = await db.query<{ name: string }>('SELECT name FROM users WHERE id = $1 AND active', [input.userId]);
  if (!rows[0]) throw new AppError(400, 'validation', 'Atendente não encontrada.');
  await updateConversation(db, conversationId, { assignedUserId: input.userId, status: 'aberta' });
  const from = actor.name.split(' ')[0];
  const text = `${input.urgent ? '🔴 Urgente · ' : ''}${from} passou para ${rows[0].name.split(' ')[0]}${input.note ? `: ${input.note}` : '.'}`;
  await setAttention(db, conversationId, text);
  await writeAudit(db, { actorUserId: actor.id, action: 'whatsapp.transferred', target: conversationId, details: { to: input.userId, urgent: input.urgent } });
  events.emit({ type: 'conversation', conversationId });
  const conv = await getConversation(db, conversationId);
  await notify(db, {
    kind: 'transferencia',
    title: input.urgent ? '🔴 Conversa urgente para você' : 'Conversa transferida para você',
    body: `${from} passou ${conv.contactName || conv.phone} para você${input.note ? `: ${input.note}` : '.'}`,
    link: `/whatsapp/${conversationId}`,
  }, { users: [input.userId] }, { exceptUserId: actor.id });
  return conv;
}

/** Encerra a conversa; se estiver ligado, manda a mensagem de encerramento antes. */
export async function closeConversation(ctx: Ctx, conversationId: string) {
  const { db, events } = ctx;
  const conversation = await getConversation(db, conversationId);
  const settings = await getDeskSettings(db);
  if (settings.closing.enabled && conversation.status === 'aberta') {
    const { rows } = await db.query<{ name: string }>('SELECT name FROM clients WHERE phone = $1 AND anonymized_at IS NULL', [conversation.phone]);
    const name = rows[0]?.name ?? conversation.contactName ?? '';
    await sendMessage(ctx, null, conversationId, fillTemplate(settings.closing.text, { primeiroNome: name.split(' ')[0], nome: name }));
  }
  await updateConversation(db, conversationId, { status: 'encerrada', unreadCount: 0 });
  events.emit({ type: 'conversation', conversationId });
  return getConversation(db, conversationId);
}

/** Encerra conversas paradas há mais de X horas (sem mensagem nova e nada por ler). */
export async function autoCloseInactive(ctx: Ctx, now = new Date()): Promise<number> {
  const { db, events } = ctx;
  const { autoCloseHours } = await getDeskSettings(db);
  if (!autoCloseHours) return 0;
  const { rows } = await db.query<{ id: string }>(
    `UPDATE conversations SET status = 'encerrada'
      WHERE status = 'aberta' AND unread_count = 0 AND last_message_at < $1::timestamptz - make_interval(hours => $2)
      RETURNING id`,
    [now.toISOString(), autoCloseHours],
  );
  for (const r of rows) events.emit({ type: 'conversation', conversationId: r.id });
  return rows.length;
}

/** Painel da gestora: quem está atendendo, quanto e com que rapidez. */
export async function teamStats(db: Db, days: number, now = new Date()): Promise<TeamStats> {
  const since = new Date(now.getTime() - days * 86_400_000).toISOString();
  const { rows: users } = await db.query<{ id: string; name: string }>(
    `SELECT u.id, u.name FROM users u
      WHERE u.active AND (u.role = 'admin' OR EXISTS (SELECT 1 FROM user_permissions p WHERE p.user_id = u.id AND p.screen = 'whatsapp'))
      ORDER BY u.name`,
  );
  const { rows: open } = await db.query<{ assigned_user_id: string | null; n: number }>(
    `SELECT assigned_user_id, count(*)::int AS n FROM conversations WHERE status = 'aberta' GROUP BY 1`,
  );
  const { rows: waiting } = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM conversations cv WHERE cv.status = 'aberta'
        AND (SELECT m.direction FROM messages m WHERE m.conversation_id = cv.id ORDER BY m.created_at DESC LIMIT 1) = 'in'`,
  );
  // Mensagens do período, em ordem, para medir a espera de cada cliente até a primeira resposta da equipe.
  const { rows: msgs } = await db.query<{ conversation_id: string; direction: string; sent_by: string | null; created_at: Date }>(
    `SELECT conversation_id, direction, sent_by, created_at FROM messages WHERE created_at >= $1 ORDER BY conversation_id, created_at`,
    [since],
  );
  const stats = new Map<string, { conversations: Set<string>; messages: number; waits: number[] }>();
  const of = (id: string) => {
    let s = stats.get(id);
    if (!s) stats.set(id, (s = { conversations: new Set(), messages: 0, waits: [] }));
    return s;
  };
  let current = '';
  let waitingSince: number | null = null;
  for (const m of msgs) {
    if (m.conversation_id !== current) {
      current = m.conversation_id;
      waitingSince = null;
    }
    const t = new Date(m.created_at).getTime();
    if (m.direction === 'in') {
      waitingSince ??= t;
    } else if (m.sent_by) {
      const s = of(m.sent_by);
      s.messages++;
      s.conversations.add(m.conversation_id);
      if (waitingSince !== null) s.waits.push((t - waitingSince) / 60_000);
      waitingSince = null;
    } else {
      // Automação/robô não conta como resposta de ninguém, mas também não "zera" a espera.
    }
  }
  return {
    days,
    waitingNow: waiting[0]?.n ?? 0,
    unassignedNow: open.find((o) => o.assigned_user_id === null)?.n ?? 0,
    people: users.map((u) => {
      const s = stats.get(u.id);
      return {
        id: u.id,
        name: u.name,
        openNow: open.find((o) => o.assigned_user_id === u.id)?.n ?? 0,
        conversations: s?.conversations.size ?? 0,
        messages: s?.messages ?? 0,
        avgFirstResponseMin: s?.waits.length ? Math.round((s.waits.reduce((a, b) => a + b, 0) / s.waits.length) * 10) / 10 : null,
      };
    }),
  };
}
