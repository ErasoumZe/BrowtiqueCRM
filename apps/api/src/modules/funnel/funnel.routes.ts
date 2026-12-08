import {
  addDays,
  dealBatchSchema,
  dealCreateSchema,
  dealMoveSchema,
  dealPatchSchema,
  funnelSchema,
  normalizePhone,
  reorderSchema,
  stageSchema,
  todaySp,
} from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../context';
import { AppError } from '../../http/errors';
import { requireScreen } from '../auth/guards';
import {
  batchDeals,
  board,
  clearStage,
  createDeal,
  createFunnel,
  createStage,
  dealHistory,
  dealsByPhone,
  deleteDeal,
  deleteFunnel,
  deleteStage,
  getDeal,
  listFunnels,
  moveDeal,
  renameFunnel,
  reorderStages,
  funnelReport,
  updateDeal,
  updateStage,
} from './funnel.service';

const idParams = z.object({ id: z.uuid('Item inválido.') });
const date = z.iso.date();

export function registerFunnelRoutes(app: FastifyInstance, { db }: Ctx): void {
  const guard = (req: Parameters<typeof requireScreen>[0]) => requireScreen(req, 'funil');

  app.get('/api/funnels', async (req) => {
    guard(req);
    return listFunnels(db);
  });
  app.post('/api/funnels', async (req, reply) => {
    const user = guard(req);
    return reply.status(201).send(await createFunnel(db, user.id, funnelSchema.parse(req.body).name));
  });
  app.put('/api/funnels/:id', async (req) => {
    guard(req);
    return renameFunnel(db, idParams.parse(req.params).id, funnelSchema.parse(req.body).name);
  });
  app.delete('/api/funnels/:id', async (req) => {
    const user = guard(req);
    await deleteFunnel(db, user.id, idParams.parse(req.params).id);
    return { ok: true };
  });

  app.get('/api/funnels/:id/board', async (req) => {
    guard(req);
    const { q } = z.object({ q: z.string().max(100).default('') }).parse(req.query);
    return board(db, idParams.parse(req.params).id, q);
  });

  app.get('/api/funnels/:id/report', async (req) => {
    guard(req);
    const today = todaySp();
    const { from, to } = z.object({ from: date.default(addDays(today, -29)), to: date.default(today) }).parse(req.query);
    if (from > to) throw new AppError(400, 'validation', 'A data inicial é depois da final.');
    return funnelReport(db, idParams.parse(req.params).id, from, to);
  });

  // Etapas
  app.post('/api/funnels/:id/stages', async (req, reply) => {
    guard(req);
    return reply.status(201).send(await createStage(db, idParams.parse(req.params).id, stageSchema.parse(req.body)));
  });
  app.put('/api/funnels/:id/stages/order', async (req) => {
    guard(req);
    return reorderStages(db, idParams.parse(req.params).id, reorderSchema.parse(req.body).ids);
  });
  app.put('/api/funnel-stages/:id', async (req) => {
    guard(req);
    return updateStage(db, idParams.parse(req.params).id, stageSchema.parse(req.body));
  });
  app.delete('/api/funnel-stages/:id', async (req) => {
    guard(req);
    const { moveTo } = z.object({ moveTo: z.uuid().optional() }).parse(req.query);
    return deleteStage(db, idParams.parse(req.params).id, moveTo ?? null);
  });

  app.post('/api/funnel-stages/:id/clear', async (req) => {
    const me = guard(req);
    const { moveTo } = z.object({ moveTo: z.uuid().nullable().default(null) }).parse(req.body ?? {});
    return { count: await clearStage(db, me.id, idParams.parse(req.params).id, moveTo) };
  });

  // Cartões
  app.post('/api/deals/batch', async (req) => {
    const me = guard(req);
    return batchDeals(db, me.id, dealBatchSchema.parse(req.body));
  });
  app.post('/api/funnels/:id/deals', async (req, reply) => {
    const user = guard(req);
    return reply.status(201).send(await createDeal(db, user.id, idParams.parse(req.params).id, dealCreateSchema.parse(req.body)));
  });
  app.get('/api/deals/:id', async (req) => {
    guard(req);
    return getDeal(db, idParams.parse(req.params).id);
  });
  app.patch('/api/deals/:id', async (req) => {
    guard(req);
    return updateDeal(db, idParams.parse(req.params).id, dealPatchSchema.parse(req.body));
  });
  app.post('/api/deals/:id/move', async (req) => {
    const user = guard(req);
    return moveDeal(db, user.id, idParams.parse(req.params).id, dealMoveSchema.parse(req.body).stageId);
  });
  app.delete('/api/deals/:id', async (req) => {
    const user = guard(req);
    await deleteDeal(db, user.id, idParams.parse(req.params).id);
    return { ok: true };
  });
  app.get('/api/deals/:id/history', async (req) => {
    guard(req);
    return dealHistory(db, idParams.parse(req.params).id);
  });

  // Equipe ativa, para escolher a responsável pelo cartão.
  app.get('/api/funnels/team', async (req) => {
    guard(req);
    const { rows } = await db.query<{ id: string; name: string }>('SELECT id, name FROM users WHERE active ORDER BY name');
    return rows;
  });

  // Cartões de um contato (usado dentro da conversa do WhatsApp).
  app.get('/api/deals', async (req) => {
    guard(req);
    const { phone } = z.object({ phone: z.string() }).parse(req.query);
    const normalized = normalizePhone(phone);
    if (!normalized) throw new AppError(400, 'validation', 'Telefone inválido.');
    return dealsByPhone(db, normalized);
  });
}
