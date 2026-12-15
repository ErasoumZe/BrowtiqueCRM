import { CLIENT_SEGMENTS, clientInputSchema, clientPatchSchema, importRowsSchema } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../context';
import { requireAdmin, requireAnyScreen, requireScreen } from '../auth/guards';
import { findSimilar, listAniversariantes, listRetornos, listSumidas, searchClients } from './clients.repo';
import {
  createClient,
  editClient,
  getClient,
  previewImport,
  removeClientData,
  runImport,
} from './clients.service';

const idParams = z.object({ id: z.uuid('Cliente inválida.') });
const listQuery = z.object({
  q: z.string().max(100).default(''),
  offset: z.coerce.number().int().min(0).default(0),
});
const similarQuery = z.object({ name: z.string().max(120).default('') });

export function registerClientRoutes(app: FastifyInstance, { db, storage }: Ctx): void {
  // Agenda e ficha clínica também buscam clientes (para marcar horário e abrir a ficha).
  app.get('/api/clients', async (req) => {
    requireAnyScreen(req, ['clientes', 'agenda', 'ficha_clinica']);
    const { q, offset } = listQuery.parse(req.query);
    return searchClients(db, q, offset);
  });

  // Listas prontas: quem está na hora de voltar, quem sumiu e as aniversariantes do mês.
  app.get('/api/clients/segment/:kind', async (req) => {
    requireAnyScreen(req, ['clientes', 'agenda']);
    const { kind } = z.object({ kind: z.enum(CLIENT_SEGMENTS) }).parse(req.params);
    const query = z
      .object({
        days: z.coerce.number().int().min(15).max(1095).default(90),
        month: z.coerce.number().int().min(1).max(12).optional(),
      })
      .parse(req.query);
    if (kind === 'sumidas') return listSumidas(db, query.days);
    if (kind === 'retornos') return listRetornos(db);
    const month = query.month ?? Number(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo', month: 'numeric' }));
    return listAniversariantes(db, month);
  });

  app.get('/api/clients/similar', async (req) => {
    requireAnyScreen(req, ['clientes', 'agenda']);
    return findSimilar(db, similarQuery.parse(req.query).name);
  });

  app.post('/api/clients', async (req, reply) => {
    const user = requireScreen(req, 'clientes');
    const client = await createClient(db, user.id, clientInputSchema.parse(req.body));
    return reply.status(201).send(client);
  });

  app.get('/api/clients/:id', async (req) => {
    requireScreen(req, 'clientes');
    return getClient(db, idParams.parse(req.params).id);
  });

  app.patch('/api/clients/:id', async (req) => {
    const user = requireScreen(req, 'clientes');
    const { id } = idParams.parse(req.params);
    return editClient(db, user.id, id, clientPatchSchema.parse(req.body));
  });

  app.post('/api/clients/:id/anonymize', async (req) => {
    const admin = requireAdmin(req);
    return removeClientData(db, storage, admin.id, idParams.parse(req.params).id);
  });

  app.post('/api/clients/import/preview', async (req) => {
    requireAdmin(req);
    return previewImport(db, importRowsSchema.parse(req.body));
  });

  app.post('/api/clients/import', async (req) => {
    const admin = requireAdmin(req);
    return runImport(db, admin.id, importRowsSchema.parse(req.body));
  });
}
