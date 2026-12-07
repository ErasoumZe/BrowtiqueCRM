import {
  professionalPatchSchema,
  professionalSchema,
  servicePatchSchema,
  serviceSchema,
  weeklyHoursSchema,
} from '@browtique/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../context';
import { requireAnyScreen, requireScreen } from '../auth/guards';
import { getHours, listProfessionals, listServices } from './catalog.repo';
import {
  createProfessional,
  createService,
  editProfessional,
  editService,
  setProfessionalHours,
  setStudioHours,
} from './catalog.service';

const idParams = z.object({ id: z.uuid('Registro inválido.') });
const canRead = (req: FastifyRequest) => requireAnyScreen(req, ['agenda', 'servicos_horarios', 'funil']);
const canWrite = (req: FastifyRequest) => requireScreen(req, 'servicos_horarios');

export function registerCatalogRoutes(app: FastifyInstance, { db }: Ctx): void {
  app.get('/api/services', async (req) => {
    canRead(req);
    return listServices(db);
  });

  app.post('/api/services', async (req, reply) => {
    const user = canWrite(req);
    return reply.status(201).send(await createService(db, user.id, serviceSchema.parse(req.body)));
  });

  app.patch('/api/services/:id', async (req) => {
    const user = canWrite(req);
    const { id } = idParams.parse(req.params);
    return editService(db, user.id, id, servicePatchSchema.parse(req.body));
  });

  app.get('/api/professionals', async (req) => {
    canRead(req);
    return listProfessionals(db);
  });

  app.post('/api/professionals', async (req, reply) => {
    const user = canWrite(req);
    const professional = await createProfessional(db, user.id, professionalSchema.parse(req.body));
    return reply.status(201).send(professional);
  });

  app.patch('/api/professionals/:id', async (req) => {
    const user = canWrite(req);
    const { id } = idParams.parse(req.params);
    return editProfessional(db, user.id, id, professionalPatchSchema.parse(req.body));
  });

  app.get('/api/hours', async (req) => {
    canRead(req);
    return getHours(db);
  });

  app.put('/api/hours/studio', async (req) => {
    const user = canWrite(req);
    return setStudioHours(db, user.id, weeklyHoursSchema.parse(req.body));
  });

  app.put('/api/professionals/:id/hours', async (req) => {
    const user = canWrite(req);
    const { id } = idParams.parse(req.params);
    return setProfessionalHours(db, user.id, id, weeklyHoursSchema.parse(req.body));
  });
}
