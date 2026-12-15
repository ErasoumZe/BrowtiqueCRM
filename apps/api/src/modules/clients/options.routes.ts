import { clientColorSchema, leadSourceSchema, type ClientColor, type LeadSource } from '@browtique/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../context';
import { AppError, notFound } from '../../http/errors';
import { writeAudit } from '../audit/audit.repo';
import { requireAnyScreen } from '../auth/guards';

const idParams = z.object({ id: z.uuid('Registro inválido.') });
// Quem marca horário ou cuida das clientes usa e cria as opções.
const canUse = (req: FastifyRequest) => requireAnyScreen(req, ['agenda', 'clientes']);

/** Opções do cadastro da cliente: cores da agenda e origens (de onde conheceu o studio). */
export function registerClientOptionRoutes(app: FastifyInstance, { db }: Ctx): void {
  app.get('/api/client-colors', async (req) => {
    canUse(req);
    const { rows } = await db.query<ClientColor>('SELECT id, name, color, role FROM client_colors ORDER BY position, created_at');
    return rows;
  });
  app.post('/api/client-colors', async (req, reply) => {
    const user = canUse(req);
    const { name, color } = clientColorSchema.parse(req.body);
    const { rows } = await db.query<ClientColor>(
      `INSERT INTO client_colors (name, color, position) VALUES ($1, $2, (SELECT coalesce(max(position), 0) + 1 FROM client_colors))
       RETURNING id, name, color, role`,
      [name, color.toLowerCase()],
    );
    await writeAudit(db, { actorUserId: user.id, action: 'client_color.created', target: rows[0]!.id });
    return reply.status(201).send(rows[0]);
  });
  app.patch('/api/client-colors/:id', async (req) => {
    const user = canUse(req);
    const { id } = idParams.parse(req.params);
    const { name, color } = clientColorSchema.parse(req.body);
    const { rows } = await db.query<ClientColor>('UPDATE client_colors SET name = $2, color = $3 WHERE id = $1 RETURNING id, name, color, role', [id, name, color.toLowerCase()]);
    if (!rows[0]) throw notFound('Cor');
    await writeAudit(db, { actorUserId: user.id, action: 'client_color.updated', target: id });
    return rows[0];
  });
  app.delete('/api/client-colors/:id', async (req) => {
    const user = canUse(req);
    const { id } = idParams.parse(req.params);
    const { rows: found } = await db.query<{ role: string | null }>('SELECT role FROM client_colors WHERE id = $1', [id]);
    if (found[0]?.role) {
      throw new AppError(409, 'conflict', 'Esta cor é automática: dá para mudar o nome e o tom, mas não para tirar.');
    }
    // As clientes com essa cor ficam sem cor.
    const { rows } = await db.query('DELETE FROM client_colors WHERE id = $1 RETURNING id', [id]);
    if (!rows[0]) throw notFound('Cor');
    await writeAudit(db, { actorUserId: user.id, action: 'client_color.deleted', target: id });
    return { ok: true };
  });

  app.get('/api/lead-sources', async (req) => {
    canUse(req);
    const { rows } = await db.query<LeadSource>('SELECT id, name FROM lead_sources ORDER BY position, lower(name)');
    return rows;
  });
  app.post('/api/lead-sources', async (req, reply) => {
    const user = canUse(req);
    const { name } = leadSourceSchema.parse(req.body);
    const exists = await db.query('SELECT 1 FROM lead_sources WHERE lower(name) = lower($1)', [name]);
    if (exists.rows[0]) throw new AppError(409, 'conflict', 'Essa segmentação já existe.');
    const { rows } = await db.query<LeadSource>(
      'INSERT INTO lead_sources (name, position) VALUES ($1, (SELECT coalesce(max(position), 0) + 1 FROM lead_sources)) RETURNING id, name',
      [name],
    );
    await writeAudit(db, { actorUserId: user.id, action: 'lead_source.created', target: rows[0]!.id });
    return reply.status(201).send(rows[0]);
  });
  app.delete('/api/lead-sources/:id', async (req) => {
    const user = canUse(req);
    const { id } = idParams.parse(req.params);
    const { rows } = await db.query('DELETE FROM lead_sources WHERE id = $1 RETURNING id', [id]);
    if (!rows[0]) throw notFound('Segmentação');
    await writeAudit(db, { actorUserId: user.id, action: 'lead_source.deleted', target: id });
    return { ok: true };
  });
}
