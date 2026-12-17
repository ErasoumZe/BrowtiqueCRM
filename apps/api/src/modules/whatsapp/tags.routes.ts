import { conversationTagsSchema, tagSchema, type Tag, type TagColor } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../context';
import { AppError } from '../../http/errors';
import { requireScreen } from '../auth/guards';
import { getConversation } from './whatsapp.service';
import { ensureWaLabel, pushConversationLabels, pushLabelDeleted } from './whatsapp.sync';

const idParams = z.object({ id: z.uuid() });

/** Etiquetas de interesse e abas do funil (pastas) com contador, para a lista de conversas. */
export function registerTagRoutes(app: FastifyInstance, ctx: Ctx): void {
  const { db, events } = ctx;
  app.get('/api/whatsapp/tags', async (req) => {
    requireScreen(req, 'whatsapp');
    const { rows } = await db.query<Tag & { count: number }>(
      `SELECT t.id, t.name, t.color, (SELECT count(*)::int FROM conversation_tags ct WHERE ct.tag_id = t.id) AS count FROM tags t ORDER BY t.name`,
    );
    return rows;
  });
  app.post('/api/whatsapp/tags', async (req, reply) => {
    requireScreen(req, 'whatsapp');
    const input = tagSchema.parse(req.body);
    const { rows } = await db.query<Tag>(
      `INSERT INTO tags (name, color) VALUES ($1, $2) ON CONFLICT (lower(name)) DO NOTHING RETURNING id, name, color`,
      [input.name, input.color],
    );
    if (!rows[0]) throw new AppError(409, 'conflict', 'Já existe uma etiqueta com esse nome.');
    // WhatsApp Business: a etiqueta aparece também no celular.
    await ensureWaLabel(ctx, rows[0].id);
    return reply.status(201).send(rows[0]);
  });
  app.delete('/api/whatsapp/tags/:id', async (req) => {
    requireScreen(req, 'whatsapp');
    const { rows } = await db.query<{ name: string; color: TagColor; wa_label_id: string | null }>(
      'DELETE FROM tags WHERE id = $1 RETURNING name, color, wa_label_id',
      [idParams.parse(req.params).id],
    );
    if (rows[0]) await pushLabelDeleted(ctx, rows[0]);
    return { ok: true };
  });
  app.put('/api/whatsapp/conversations/:id/tags', async (req) => {
    requireScreen(req, 'whatsapp');
    const { id } = idParams.parse(req.params);
    const { tagIds } = conversationTagsSchema.parse(req.body);
    await getConversation(db, id);
    const { rows: before } = await db.query<{ tag_id: string }>('SELECT tag_id FROM conversation_tags WHERE conversation_id = $1', [id]);
    await db.transaction(async (tx) => {
      await tx.query('DELETE FROM conversation_tags WHERE conversation_id = $1', [id]);
      for (const t of tagIds) await tx.query('INSERT INTO conversation_tags (conversation_id, tag_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, t]);
    });
    await pushConversationLabels(ctx, id, before.map((r) => r.tag_id), tagIds);
    events.emit({ type: 'conversation', conversationId: id });
    return getConversation(db, id);
  });

  // Abas do funil em cima da lista: etapas do funil escolhido com quantas conversas há em cada uma.
  app.get('/api/whatsapp/stage-tabs', async (req) => {
    requireScreen(req, 'whatsapp');
    const { funnelId } = z.object({ funnelId: z.uuid().optional() }).parse(req.query);
    const { rows } = await db.query<{ id: string; name: string; color: string; funnel_id: string; funnel_name: string; count: number }>(
      `SELECT s.id, s.name, s.color, s.funnel_id, f.name AS funnel_name,
              (SELECT count(*)::int FROM deals d JOIN conversations cv ON cv.phone = d.phone WHERE d.stage_id = s.id) AS count
         FROM funnel_stages s JOIN funnels f ON f.id = s.funnel_id
        WHERE NOT s.hidden AND ($1::uuid IS NULL OR s.funnel_id = $1::uuid)
        ORDER BY f.is_default DESC, f.position, s.position`,
      [funnelId ?? null],
    );
    return rows.map((r) => ({ id: r.id, name: r.name, color: r.color, funnelId: r.funnel_id, funnelName: r.funnel_name, count: r.count }));
  });
}
