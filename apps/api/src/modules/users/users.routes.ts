import { createUserSchema, updateUserSchema } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../context';
import { requireAdmin } from '../auth/guards';
import { listUsers } from './users.repo';
import { createResetLink, createUser, updateUser } from './users.service';

const idParams = z.object({ id: z.uuid('Usuária inválida.') });

export function registerUserRoutes(app: FastifyInstance, { db, config, mailer }: Ctx): void {
  app.get('/api/users', async (req) => {
    requireAdmin(req);
    return listUsers(db);
  });

  app.post('/api/users', async (req, reply) => {
    const actor = requireAdmin(req);
    const body = createUserSchema.parse(req.body);
    const result = await createUser(db, config, actor.id, body, mailer);
    return reply.status(201).send(result);
  });

  app.patch('/api/users/:id', async (req) => {
    const actor = requireAdmin(req);
    const { id } = idParams.parse(req.params);
    return updateUser(db, actor.id, id, updateUserSchema.parse(req.body));
  });

  app.post('/api/users/:id/reset-link', async (req) => {
    const actor = requireAdmin(req);
    const { id } = idParams.parse(req.params);
    return createResetLink(db, config, actor.id, id, mailer);
  });
}
