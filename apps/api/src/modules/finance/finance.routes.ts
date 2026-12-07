import { expenseInputSchema, paymentInputSchema, payoutInputSchema } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../context';
import { requireAdmin, requireScreen } from '../auth/guards';
import { cashSummary, commissionReport, payOut, recordExpense, recordPayment, removeEntry } from './finance.service';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida.');
const rangeQuery = z.object({ from: date, to: date });
const idParams = z.object({ id: z.uuid('Registro inválido.') });

export function registerFinanceRoutes(app: FastifyInstance, { db }: Ctx): void {
  app.get('/api/finance/summary', async (req) => {
    requireScreen(req, 'financeiro');
    const { from, to } = rangeQuery.parse(req.query);
    return cashSummary(db, from, to);
  });

  app.get('/api/finance/commissions', async (req) => {
    requireScreen(req, 'financeiro');
    const { from, to } = rangeQuery.parse(req.query);
    return commissionReport(db, from, to);
  });

  app.post('/api/finance/payouts', async (req, reply) => {
    const admin = requireAdmin(req);
    return reply.status(201).send(await payOut(db, admin.id, payoutInputSchema.parse(req.body)));
  });

  app.post('/api/finance/payments', async (req, reply) => {
    const user = requireScreen(req, 'financeiro');
    return reply.status(201).send(await recordPayment(db, user.id, paymentInputSchema.parse(req.body)));
  });

  app.post('/api/finance/expenses', async (req, reply) => {
    const user = requireScreen(req, 'financeiro');
    return reply.status(201).send(await recordExpense(db, user.id, expenseInputSchema.parse(req.body)));
  });

  app.delete('/api/finance/payments/:id', async (req) => {
    const admin = requireAdmin(req);
    await removeEntry(db, admin.id, 'payment', idParams.parse(req.params).id);
    return { ok: true };
  });

  app.delete('/api/finance/expenses/:id', async (req) => {
    const admin = requireAdmin(req);
    await removeEntry(db, admin.id, 'expense', idParams.parse(req.params).id);
    return { ok: true };
  });
}
