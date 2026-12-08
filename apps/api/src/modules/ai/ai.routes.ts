import { aiSettingsSchema, rewriteSchema } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../context';
import { requireAdmin, requireScreen } from '../auth/guards';
import { aiStatus, getAiSettings, rewrite, saveAiSettings, suggestReply, summarize } from './ai.service';

const idParams = z.object({ id: z.uuid('Conversa inválida.') });
/** Cada pedido custa dinheiro: limite por pessoa. */
const limited = { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } };

export function registerAiRoutes(app: FastifyInstance, ctx: Ctx): void {
  const { db } = ctx;
  app.get('/api/ai/status', async (req) => {
    requireScreen(req, 'whatsapp');
    return aiStatus(ctx);
  });
  app.get('/api/ai/settings', async (req) => {
    requireAdmin(req);
    return getAiSettings(db);
  });
  app.put('/api/ai/settings', async (req) => {
    const me = requireAdmin(req);
    return saveAiSettings(db, me.id, aiSettingsSchema.parse(req.body));
  });
  app.post('/api/ai/conversations/:id/suggest', limited, async (req) => {
    const me = requireScreen(req, 'whatsapp');
    return suggestReply(ctx, me.id, idParams.parse(req.params).id);
  });
  app.post('/api/ai/rewrite', limited, async (req) => {
    const me = requireScreen(req, 'whatsapp');
    return rewrite(ctx, me.id, rewriteSchema.parse(req.body));
  });
  app.post('/api/ai/conversations/:id/summary', limited, async (req) => {
    const me = requireScreen(req, 'whatsapp');
    return summarize(ctx, me.id, idParams.parse(req.params).id);
  });
}
