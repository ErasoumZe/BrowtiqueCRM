import { MAX_PINNED, type TagColor } from '@browtique/shared';
import type { Ctx } from '../../context';
import type { Db } from '../../db/db';
import type { ChatChange, InboundEvent } from './provider';
import { findConversation, findConversationIdByPhone, findMessageByProviderId, lastMessageRef, setPinned, toRef } from './whatsapp.repo';

/**
 * Sincronização com o celular do studio (os "parecidos" do comparativo com o WhatsApp Web):
 * fixar, arquivar, lida/não lida, silenciar, estrela, fixar mensagem e etiquetas do WhatsApp Business
 * valem nos dois sentidos — o que a equipe faz no sistema aparece no celular, e o contrário.
 * Tudo aqui é "melhor esforço": se o WhatsApp estiver desconectado, a mudança fica só no sistema.
 */

type SyncCtx = Pick<Ctx, 'db' | 'events' | 'whatsapp'>;

const warn = (what: string) => (err: unknown) => console.warn(`[whatsapp] ${what} não foi para o celular: ${(err as Error).message}`);

// ---------------- Sistema → celular ----------------

/** Leva para o celular o que foi feito na conversa (fixar, arquivar, lida/não lida, silenciar). */
export async function pushChatChange(ctx: SyncCtx, conversationId: string, change: ChatChange): Promise<void> {
  if (!ctx.whatsapp.syncChat) return;
  const c = await findConversation(ctx.db, conversationId);
  if (!c) return;
  const last = await lastMessageRef(ctx.db, conversationId);
  await ctx.whatsapp.syncChat(c.phone, change, last ? { ref: toRef(last), at: new Date(last.created_at) } : null).catch(warn('mudança da conversa'));
}

/** Horas de silêncio do sistema (-1 sempre, 0 tira) para o formato do celular. */
export const muteUntilFor = (hours: number): number | null => (hours === 0 ? null : hours < 0 ? -1 : Date.now() + hours * 3600_000);

// Cores das etiquetas: as 6 do sistema e as 20 do WhatsApp Business (índice 0 a 19).
const TO_WA: Record<TagColor, number> = { bordo: 13, rosa: 6, dourado: 7, verde: 12, azul: 14, cinza: 4 };
const FROM_WA: TagColor[] = [
  'rosa', 'azul', 'dourado', 'rosa', 'cinza', 'verde', 'rosa', 'dourado', 'azul', 'verde',
  'azul', 'rosa', 'verde', 'bordo', 'azul', 'verde', 'dourado', 'azul', 'azul', 'bordo',
];
export const waLabelColor = (c: TagColor) => TO_WA[c] ?? 6;
export const tagColorOf = (wa: number): TagColor => FROM_WA[wa] ?? 'rosa';

/** Garante que a etiqueta exista no WhatsApp Business; devolve o id lá (null se não deu). */
export async function ensureWaLabel(ctx: SyncCtx, tagId: string): Promise<string | null> {
  const save = ctx.whatsapp.saveLabel;
  if (!save) return null;
  const { rows } = await ctx.db.query<{ name: string; color: TagColor; wa_label_id: string | null }>('SELECT name, color, wa_label_id FROM tags WHERE id = $1', [tagId]);
  const tag = rows[0];
  if (!tag) return null;
  if (tag.wa_label_id) return tag.wa_label_id;
  // Id novo: depois do maior conhecido (os 5 primeiros são as etiquetas prontas do WhatsApp Business).
  const { rows: max } = await ctx.db.query<{ n: number | null }>(`SELECT max(wa_label_id::int) AS n FROM tags WHERE wa_label_id ~ '^[0-9]+$'`);
  const id = String(Math.max(max[0]?.n ?? 0, 10) + 1);
  try {
    await save.call(ctx.whatsapp, { id, name: tag.name, color: waLabelColor(tag.color) });
  } catch (err) {
    warn('etiqueta')(err);
    return null;
  }
  await ctx.db.query('UPDATE tags SET wa_label_id = $2 WHERE id = $1 AND wa_label_id IS NULL', [tagId, id]);
  return id;
}

/** Etiquetas colocadas/tiradas de uma conversa no sistema: o mesmo no celular. */
export async function pushConversationLabels(ctx: SyncCtx, conversationId: string, before: string[], after: string[]): Promise<void> {
  const set = ctx.whatsapp.setChatLabel;
  if (!set) return;
  const c = await findConversation(ctx.db, conversationId);
  if (!c || c.isGroup) return;
  for (const tagId of after.filter((t) => !before.includes(t))) {
    const labelId = await ensureWaLabel(ctx, tagId);
    if (labelId) await set.call(ctx.whatsapp, c.phone, labelId, true).catch(warn('etiqueta da conversa'));
  }
  const removed = before.filter((t) => !after.includes(t));
  if (removed.length) {
    const { rows } = await ctx.db.query<{ wa_label_id: string }>('SELECT wa_label_id FROM tags WHERE id = ANY($1::uuid[]) AND wa_label_id IS NOT NULL', [removed]);
    for (const r of rows) await set.call(ctx.whatsapp, c.phone, r.wa_label_id, false).catch(warn('etiqueta da conversa'));
  }
}

/** Etiqueta apagada no sistema: apaga também no WhatsApp Business. */
export async function pushLabelDeleted(ctx: SyncCtx, tag: { name: string; color: TagColor; wa_label_id: string | null }): Promise<void> {
  if (!tag.wa_label_id || !ctx.whatsapp.saveLabel) return;
  await ctx.whatsapp.saveLabel({ id: tag.wa_label_id, name: tag.name, color: waLabelColor(tag.color), deleted: true }).catch(warn('etiqueta apagada'));
}

/**
 * Fixa (por tantos segundos) ou desafixa uma mensagem no sistema.
 * Como no WhatsApp: até 3 fixadas por conversa; a quarta tira a mais antiga.
 */
export async function setMessagePin(db: Db, messageId: string, conversationId: string, seconds: number): Promise<void> {
  if (seconds <= 0) {
    await db.query('UPDATE messages SET pinned_at = NULL, pin_until = NULL WHERE id = $1', [messageId]);
    return;
  }
  await db.query(`UPDATE messages SET pinned_at = now(), pin_until = now() + make_interval(secs => $2) WHERE id = $1`, [messageId, seconds]);
  await db.query(
    `UPDATE messages SET pinned_at = NULL, pin_until = NULL
      WHERE conversation_id = $1 AND pinned_at IS NOT NULL
        AND id NOT IN (SELECT id FROM messages WHERE conversation_id = $1 AND pinned_at IS NOT NULL AND (pin_until IS NULL OR pin_until > now())
                        ORDER BY pinned_at DESC LIMIT $2)`,
    [conversationId, MAX_PINNED],
  );
}

// ---------------- Celular → sistema ----------------

/** Trata os eventos de sincronização; devolve false quando o evento não é deste tipo. */
export async function ingestSync(ctx: SyncCtx, e: InboundEvent): Promise<boolean> {
  const { db, events } = ctx;
  switch (e.kind) {
    case 'chat': {
      const id = await findConversationIdByPhone(db, e.phone);
      if (!id) return true;
      if (e.pinned !== undefined) await setPinned(db, id, e.pinned);
      if (e.archived !== undefined) await db.query('UPDATE conversations SET archived_at = CASE WHEN $2 THEN COALESCE(archived_at, now()) ELSE NULL END WHERE id = $1', [id, e.archived]);
      if (e.unread === true) await db.query('UPDATE conversations SET unread_count = GREATEST(unread_count, 1) WHERE id = $1', [id]);
      if (e.unread === false) await db.query('UPDATE conversations SET unread_count = 0 WHERE id = $1', [id]);
      if (e.mutedUntil !== undefined)
        await db.query(`UPDATE conversations SET muted_until = CASE WHEN $2::text = 'sempre' THEN 'infinity'::timestamptz ELSE $2::timestamptz END WHERE id = $1`, [
          id,
          e.mutedUntil === 'sempre' ? 'sempre' : (e.mutedUntil?.toISOString() ?? null),
        ]);
      events.emit({ type: 'conversation', conversationId: id });
      return true;
    }
    case 'star': {
      const m = await findMessageByProviderId(db, e.targetId);
      if (!m) return true;
      await db.query('UPDATE messages SET starred = $2 WHERE id = $1', [m.id, e.starred]);
      events.emit({ type: 'message', conversationId: m.conversation_id });
      return true;
    }
    case 'pin': {
      const m = await findMessageByProviderId(db, e.targetId);
      if (!m) return true;
      await setMessagePin(db, m.id, m.conversation_id, e.seconds);
      events.emit({ type: 'message', conversationId: m.conversation_id });
      return true;
    }
    case 'label': {
      await ingestLabel(db, e);
      events.emit({ type: 'conversation', conversationId: '' });
      return true;
    }
    case 'label-chat': {
      const id = await findConversationIdByPhone(db, e.phone);
      const { rows } = await db.query<{ id: string }>('SELECT id FROM tags WHERE wa_label_id = $1', [e.labelId]);
      if (!id || !rows[0]) return true;
      if (e.add) await db.query('INSERT INTO conversation_tags (conversation_id, tag_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, rows[0].id]);
      else await db.query('DELETE FROM conversation_tags WHERE conversation_id = $1 AND tag_id = $2', [id, rows[0].id]);
      events.emit({ type: 'conversation', conversationId: id });
      return true;
    }
    default:
      return false;
  }
}

/** Etiqueta criada, mudada ou apagada no celular. Etiqueta com o mesmo nome no sistema passa a ser a mesma. */
async function ingestLabel(db: Db, e: Extract<InboundEvent, { kind: 'label' }>): Promise<void> {
  const name = e.name.trim().toUpperCase().slice(0, 30);
  const { rows } = await db.query<{ id: string }>('SELECT id FROM tags WHERE wa_label_id = $1', [e.labelId]);
  const linked = rows[0];
  if (e.deleted) {
    if (linked) await db.query('DELETE FROM tags WHERE id = $1', [linked.id]);
    return;
  }
  if (name.length < 2) return;
  const color = tagColorOf(e.color);
  if (linked) {
    // Outro nome igual já existe: mantém o nome antigo (o índice não deixa repetir).
    await db.query(
      `UPDATE tags SET color = $3, name = CASE WHEN EXISTS (SELECT 1 FROM tags o WHERE lower(o.name) = lower($2) AND o.id <> $1) THEN name ELSE $2 END WHERE id = $1`,
      [linked.id, name, color],
    );
    return;
  }
  const { rows: same } = await db.query<{ id: string; wa_label_id: string | null }>('SELECT id, wa_label_id FROM tags WHERE lower(name) = lower($1)', [name]);
  if (same[0]) {
    if (!same[0].wa_label_id) await db.query('UPDATE tags SET wa_label_id = $2 WHERE id = $1', [same[0].id, e.labelId]);
    return;
  }
  await db.query('INSERT INTO tags (name, color, wa_label_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [name, color, e.labelId]);
}
