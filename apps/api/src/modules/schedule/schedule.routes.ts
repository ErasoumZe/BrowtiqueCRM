import { appointmentCreateSchema, appointmentPatchSchema, blockSchema } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../context';
import { requireAnyScreen, requireScreen } from '../auth/guards';
import { getClient } from '../clients/clients.service';
import { findAppointment, listAppointments, listBlocks, listClientAppointments, listStatusHistory } from './schedule.repo';
import { AppError, notFound } from '../../http/errors';
import { PAYMENT_METHODS, utcToSp, type Me } from '@browtique/shared';
import { sellProducts } from '../inventory/inventory.service';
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

/** Quem só vê a própria agenda não mexe na das outras. */
function assertOwn(me: Me, professionalId: string | null | undefined) {
  if (me.agendaOnly && professionalId && professionalId !== me.agendaOnly.id) {
    throw new AppError(403, 'forbidden', `Você só mexe na agenda de ${me.agendaOnly.name}.`);
  }
}

export function registerScheduleRoutes(app: FastifyInstance, { db }: Ctx): void {
  app.get('/api/appointments', async (req) => {
    const me = requireScreen(req, 'agenda');
    const { from, to } = rangeQuery.parse(req.query);
    const list = await listAppointments(db, periodFromDates(from, to));
    return me.agendaOnly ? list.filter((a) => a.professional.id === me.agendaOnly!.id) : list;
  });

  app.post('/api/appointments', async (req, reply) => {
    const user = requireScreen(req, 'agenda');
    const input = appointmentCreateSchema.parse(req.body);
    assertOwn(user, input.professionalId);
    const appointment = await bookAppointment(db, user.id, input);
    return reply.status(201).send(appointment);
  });

  app.post('/api/appointments/:id/cancel-series', async (req) => {
    const user = requireScreen(req, 'agenda');
    const { id } = idParams.parse(req.params);
    assertOwn(user, (await findAppointment(db, id))?.professional.id);
    return { ok: true, cancelled: await cancelSeries(db, user.id, id) };
  });

  // Produtos que a cliente levou: registra a venda (entra no caixa e sai do estoque) de uma vez.
  app.post('/api/appointments/:id/products/sell', async (req) => {
    const user = requireScreen(req, 'agenda');
    const { id } = idParams.parse(req.params);
    const { method } = z.object({ method: z.enum(PAYMENT_METHODS, 'Escolha a forma de pagamento.') }).parse(req.body);
    const appointment = await findAppointment(db, id);
    if (!appointment) throw new AppError(404, 'not_found', 'Agendamento não encontrado.');
    assertOwn(user, appointment.professional.id);
    const pending = appointment.products.filter((p) => !p.sold);
    if (!pending.length) throw new AppError(400, 'validation', 'Não há produto para vender neste horário.');
    const payment = await sellProducts(db, user.id, {
      items: pending.map((p) => ({ productId: p.productId, quantity: p.quantity })),
      method,
      date: utcToSp(new Date()).date,
      clientId: appointment.client.id,
    });
    await db.query('UPDATE appointment_products SET payment_id = $2 WHERE id = ANY($1::uuid[])', [pending.map((p) => p.id), payment.id]);
    return findAppointment(db, id);
  });

  app.delete('/api/appointments/:id/products/:lineId', async (req) => {
    const user = requireScreen(req, 'agenda');
    const { id, lineId } = z.object({ id: z.uuid(), lineId: z.uuid() }).parse(req.params);
    const appointment = await findAppointment(db, id);
    if (!appointment) throw new AppError(404, 'not_found', 'Agendamento não encontrado.');
    assertOwn(user, appointment.professional.id);
    const { rows } = await db.query('DELETE FROM appointment_products WHERE id = $1 AND appointment_id = $2 AND payment_id IS NULL RETURNING id', [lineId, id]);
    if (!rows[0]) throw new AppError(400, 'validation', 'Produto já vendido ou não encontrado.');
    return findAppointment(db, id);
  });

  app.patch('/api/appointments/:id', async (req) => {
    const user = requireScreen(req, 'agenda');
    const { id } = idParams.parse(req.params);
    const patch = appointmentPatchSchema.parse(req.body);
    assertOwn(user, (await findAppointment(db, id))?.professional.id);
    assertOwn(user, patch.professionalId);
    return changeAppointment(db, user.id, id, patch);
  });

  app.get('/api/blocks', async (req) => {
    const me = requireScreen(req, 'agenda');
    const { from, to } = rangeQuery.parse(req.query);
    const list = await listBlocks(db, periodFromDates(from, to));
    return me.agendaOnly ? list.filter((b) => b.professionalId === me.agendaOnly!.id) : list;
  });

  app.post('/api/blocks', async (req, reply) => {
    const user = requireScreen(req, 'agenda');
    const input = blockSchema.parse(req.body);
    if (user.agendaOnly && input.allProfessionals) throw new AppError(403, 'forbidden', 'Só a administradora bloqueia a agenda de todas.');
    assertOwn(user, input.professionalId);
    return reply.status(201).send(await createBlock(db, user.id, input));
  });

  app.delete('/api/blocks/:id', async (req) => {
    const user = requireScreen(req, 'agenda');
    const serie = ['1', 'true'].includes(z.object({ serie: z.string().optional() }).parse(req.query).serie ?? '');
    const { id } = idParams.parse(req.params);
    if (user.agendaOnly) {
      const { rows } = await db.query<{ professional_id: string }>('SELECT professional_id FROM blocks WHERE id = $1', [id]);
      assertOwn(user, rows[0]?.professional_id);
    }
    const removed = await removeBlock(db, user.id, id, serie);
    return { ok: true, removed };
  });

  app.get('/api/appointments/:id/status-history', async (req) => {
    requireAnyScreen(req, ['clientes', 'agenda']);
    const { id } = idParams.parse(req.params);
    if (!(await findAppointment(db, id))) throw notFound('Agendamento');
    return listStatusHistory(db, id);
  });

  app.get('/api/clients/:id/appointments', async (req) => {
    requireAnyScreen(req, ['clientes', 'agenda']);
    const { id } = idParams.parse(req.params);
    await getClient(db, id);
    return listClientAppointments(db, id);
  });
}
