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
import { AppError } from '../../http/errors';
import { detectImageType } from '../../storage/storage';
import { writeAudit } from '../audit/audit.repo';
import { storeFile } from '../whatsapp/media';
import { readUpload } from '../whatsapp/upload';
import { findProfessional, getHours, listProfessionals, listServices } from './catalog.repo';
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

export function registerCatalogRoutes(app: FastifyInstance, { db, storage }: Ctx): void {
  // Foto da profissional (aparece no topo da coluna da agenda).
  app.post('/api/professionals/:id/photo', async (req) => {
    const user = canWrite(req);
    const { id } = idParams.parse(req.params);
    const upload = await readUpload(req);
    if (!detectImageType(upload.data)) throw new AppError(400, 'validation', 'Envie uma foto (JPG, PNG ou WebP).');
    const file = await storeFile(storage, `profissionais/${id}`, upload.data, upload.mime, upload.name);
    const { rows } = await db.query<{ old: string | null }>(
      `UPDATE professionals p SET photo_key = $2, photo_mime = $3
         FROM (SELECT photo_key AS old FROM professionals WHERE id = $1) o
        WHERE p.id = $1 RETURNING o.old`,
      [id, file.key, file.mime],
    );
    if (!rows[0]) throw new AppError(404, 'not_found', 'Profissional não encontrada.');
    if (rows[0].old) await storage.remove(rows[0].old).catch(() => {});
    await writeAudit(db, { actorUserId: user.id, action: 'professional.photo_updated', target: id });
    return findProfessional(db, id);
  });
  app.delete('/api/professionals/:id/photo', async (req) => {
    canWrite(req);
    const { id } = idParams.parse(req.params);
    const { rows } = await db.query<{ old: string | null }>(
      `UPDATE professionals p SET photo_key = NULL, photo_mime = NULL
         FROM (SELECT photo_key AS old FROM professionals WHERE id = $1) o
        WHERE p.id = $1 RETURNING o.old`,
      [id],
    );
    if (rows[0]?.old) await storage.remove(rows[0].old).catch(() => {});
    return findProfessional(db, id);
  });
  app.get('/api/professionals/:id/photo', async (req, reply) => {
    canRead(req);
    const { id } = idParams.parse(req.params);
    const { rows } = await db.query<{ photo_key: string | null; photo_mime: string | null }>(
      'SELECT photo_key, photo_mime FROM professionals WHERE id = $1',
      [id],
    );
    const data = rows[0]?.photo_key ? await storage.get(rows[0].photo_key) : null;
    if (!data) return reply.status(404).send({ code: 'not_found', message: 'Sem foto.' });
    return reply
      .header('Content-Type', rows[0]!.photo_mime ?? 'image/jpeg')
      .header('Cache-Control', 'private, max-age=300')
      .header('X-Content-Type-Options', 'nosniff')
      .send(data);
  });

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
    const patch = professionalPatchSchema.parse(req.body);
    if (patch.userId !== undefined && user.role !== 'admin') {
      throw new AppError(403, 'forbidden', 'Só a administradora liga o login à profissional.');
    }
    return editProfessional(db, user.id, id, patch);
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
