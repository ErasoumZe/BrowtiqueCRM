import type { MultipartFields } from '@fastify/multipart';
import { anamnesisInputSchema, PHOTO_KINDS, templateInputSchema } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../context';
import { AppError } from '../../http/errors';
import { requireAdmin, requireScreen } from '../auth/guards';
import {
  addPhoto,
  changeConsent,
  currentTemplate,
  fillAnamnesis,
  openRecord,
  readPhoto,
  removePhoto,
  saveTemplate,
} from './clinical.service';

const idParams = z.object({ id: z.uuid('Registro inválido.') });
const consentBody = z.object({ consent: z.boolean() });
const photoFields = z.object({
  kind: z.enum(PHOTO_KINDS, 'Escolha se a foto é de antes ou depois.'),
  appointmentId: z.uuid('Atendimento inválido.').optional(),
});

function fieldValue(fields: MultipartFields, name: string): string | undefined {
  const field = fields[name];
  if (!field || Array.isArray(field) || field.type !== 'field') return undefined;
  const value = String(field.value ?? '').trim();
  return value || undefined;
}

export function registerClinicalRoutes(app: FastifyInstance, { db, storage }: Ctx): void {
  app.get('/api/anamnesis/template', async (req) => {
    requireScreen(req, 'ficha_clinica');
    return currentTemplate(db);
  });

  app.put('/api/anamnesis/template', async (req) => {
    const admin = requireAdmin(req);
    return saveTemplate(db, admin.id, templateInputSchema.parse(req.body).questions);
  });

  app.get('/api/clients/:id/clinical', async (req) => {
    const user = requireScreen(req, 'ficha_clinica');
    return openRecord(db, user.id, idParams.parse(req.params).id);
  });

  app.post('/api/clients/:id/anamneses', async (req, reply) => {
    const user = requireScreen(req, 'ficha_clinica');
    const { id } = idParams.parse(req.params);
    const anamnesis = await fillAnamnesis(db, user.id, id, anamnesisInputSchema.parse(req.body));
    return reply.status(201).send(anamnesis);
  });

  app.put('/api/clients/:id/image-consent', async (req) => {
    const user = requireScreen(req, 'ficha_clinica');
    const { id } = idParams.parse(req.params);
    return changeConsent(db, user.id, id, consentBody.parse(req.body).consent);
  });

  app.post('/api/clients/:id/photos', async (req, reply) => {
    const user = requireScreen(req, 'ficha_clinica');
    const { id } = idParams.parse(req.params);
    if (!req.isMultipart()) throw new AppError(400, 'validation', 'Envie a foto como arquivo.');
    const file = await req.file();
    if (!file) throw new AppError(400, 'validation', 'Escolha uma foto.');
    const data = await file.toBuffer();
    const input = photoFields.parse({
      kind: fieldValue(file.fields, 'kind'),
      appointmentId: fieldValue(file.fields, 'appointmentId'),
    });
    return reply.status(201).send(await addPhoto(db, storage, user.id, id, input, data));
  });

  app.get('/api/photos/:id', async (req, reply) => {
    requireScreen(req, 'ficha_clinica');
    const { data, contentType } = await readPhoto(db, storage, idParams.parse(req.params).id);
    return reply
      .header('Content-Type', contentType)
      .header('Cache-Control', 'private, max-age=300')
      .header('X-Content-Type-Options', 'nosniff')
      .send(data);
  });

  app.delete('/api/photos/:id', async (req) => {
    const user = requireScreen(req, 'ficha_clinica');
    await removePhoto(db, storage, user.id, idParams.parse(req.params).id);
    return { ok: true };
  });
}
