import { DASHBOARD_PERIODS, layoutSchema } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../context';
import { requireAuth } from '../auth/guards';
import { dashboard, getLayout, saveLayout } from './dashboard.service';

const query = z.object({
  period: z.enum(DASHBOARD_PERIODS).default('mes'),
  professionalId: z.uuid().optional(),
});

/** Painel inicial: cada pessoa só recebe os números das telas que tem liberadas. */
export function registerDashboardRoutes(app: FastifyInstance, { db }: Ctx): void {
  app.get('/api/dashboard', async (req) => {
    const me = requireAuth(req);
    const { period, professionalId } = query.parse(req.query);
    // Quem só vê a própria agenda vê só os próprios números.
    return dashboard(db, me, { period, professionalId: me.agendaOnly?.id ?? professionalId ?? null });
  });
  app.get('/api/dashboard/layout', async (req) => getLayout(db, requireAuth(req).id));
  app.put('/api/dashboard/layout', async (req) => saveLayout(db, requireAuth(req).id, layoutSchema.parse(req.body)));
}
