import { chargeCreateSchema, pixSettingsSchema } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../context';
import { requireAdmin, requireAnyScreen, requireScreen } from '../auth/guards';
import {
  cancelCharge,
  chargeOptions,
  createCharge,
  getPixSettings,
  listConversationCharges,
  listPendingCharges,
  markChargePaid,
  savePixSettings,
} from './pix.service';

const idParams = z.object({ id: z.uuid('Item inválido.') });

export function registerPixRoutes(app: FastifyInstance, ctx: Ctx): void {
  const { db } = ctx;

  // Chave Pix do studio: só a administradora vê os dados e altera.
  app.get('/api/settings/pix', async (req) => {
    requireAdmin(req);
    return (await getPixSettings(db)) ?? null;
  });
  app.put('/api/settings/pix', async (req) => {
    const user = requireAdmin(req);
    return savePixSettings(db, user.id, pixSettingsSchema.parse(req.body));
  });

  app.get('/api/whatsapp/conversations/:id/charge-options', async (req) => {
    requireScreen(req, 'whatsapp');
    return chargeOptions(db, idParams.parse(req.params).id);
  });
  app.get('/api/whatsapp/conversations/:id/charges', async (req) => {
    requireScreen(req, 'whatsapp');
    return listConversationCharges(db, idParams.parse(req.params).id);
  });
  app.post('/api/whatsapp/conversations/:id/charges', async (req, reply) => {
    const user = requireScreen(req, 'whatsapp');
    return reply.status(201).send(await createCharge(ctx, user.id, idParams.parse(req.params).id, chargeCreateSchema.parse(req.body)));
  });

  // Cobranças em aberto (para o caixa conferir) e confirmação manual.
  app.get('/api/charges', async (req) => {
    requireAnyScreen(req, ['whatsapp', 'financeiro']);
    return listPendingCharges(db);
  });
  app.post('/api/charges/:id/paid', async (req) => {
    const user = requireAnyScreen(req, ['whatsapp', 'financeiro']);
    return markChargePaid(ctx, user.id, idParams.parse(req.params).id);
  });
  app.post('/api/charges/:id/cancel', async (req) => {
    const user = requireAnyScreen(req, ['whatsapp', 'financeiro']);
    return cancelCharge(ctx, user.id, idParams.parse(req.params).id);
  });
}
