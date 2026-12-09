import { appointmentCreateSchema, appointmentPatchSchema, blockSchema } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../context';
import { requireAnyScreen, requireScreen } from '../auth/guards';
import { getClient } from '../clients/clients.service';
import { listAppointments, listBlocks, listClientAppointments } from './schedule.repo';
import {
  bookAppointment,
  cancelSeries,
  changeAppointment,
  createBlock,
  periodFromDates,
  removeBlock,
} from './schedule.service';

const idParams = z.object({ id: z.uuid('Registro inválido.') });
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida.');
const rangeQuery = z.object({ from: date, to: date });

export function registerScheduleRoutes(app: FastifyInstance, { db }: Ctx): void {
  app.get('/api/appointments', async (req) => {
    requireScreen(req, 'agenda');
    const { from, to } = rangeQuery.parse(req.query);
    return listAppointments(db, periodFromDates(from, to));
  });

  app.post('/api/appointments', async (req, reply) => {
    const user = requireScreen(req, 'agenda');
    const appointment = await bookAppointment(db, user.id, appointmentCreateSchema.parse(req.body));
    return reply.status(201).send(appointment);
  });

  app.post('/api/appointments/:id/cancel-series', async (req) => {
    const user = requireScreen(req, 'agenda');
    return { ok: true, cancelled: await cancelSeries(db, user.id, idParams.parse(req.params).id) };
  });

  app.patch('/api/appointments/:id', async (req) => {
    const user = requireScreen(req, 'agenda');
    const { id } = idParams.parse(req.params);
    return changeAppointment(db, user.id, id, appointmentPatchSchema.parse(req.body));
  });

  app.get('/api/blocks', async (req) => {
    requireScreen(req, 'agenda');
    const { from, to } = rangeQuery.parse(req.query);
    return listBlocks(db, periodFromDates(from, to));
  });

  app.post('/api/blocks', async (req, reply) => {
    const user = requireScreen(req, 'agenda');
    return reply.status(201).send(await createBlock(db, user.id, blockSchema.parse(req.body)));
  });

  app.delete('/api/blocks/:id', async (req) => {
    const user = requireScreen(req, 'agenda');
    const serie = ['1', 'true'].includes(z.object({ serie: z.string().optional() }).parse(req.query).serie ?? '');
    const removed = await removeBlock(db, user.id, idParams.parse(req.params).id, serie);
    return { ok: true, removed };
  });

  app.get('/api/clients/:id/appointments', async (req) => {
    requireAnyScreen(req, ['clientes', 'agenda']);
    const { id } = idParams.parse(req.params);
    await getClient(db, id);
    return listClientAppointments(db, id);
  });
}
