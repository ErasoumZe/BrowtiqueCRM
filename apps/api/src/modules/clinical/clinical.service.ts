import { randomUUID } from 'node:crypto';
import {
  normalizeAnswers,
  validateAnswers,
  type Anamnesis,
  type AnamnesisInput,
  type AnamnesisTemplate,
  type ClinicalRecord,
  type Photo,
  type PhotoKind,
  type Question,
} from '@browtique/shared';
import type { Db } from '../../db/db';
import { AppError, notFound } from '../../http/errors';
import { detectImageType, type Storage } from '../../storage/storage';
import { writeAudit } from '../audit/audit.repo';
import { getClient } from '../clients/clients.service';
import {
  appointmentBelongsTo,
  deletePhotoRow,
  findPhotoFile,
  getConsent,
  getTemplate,
  insertAnamnesis,
  insertPhoto,
  insertTemplate,
  listAnamneses,
  listPhotos,
  setConsent,
} from './clinical.repo';

async function activeClient(db: Db, clientId: string) {
  const client = await getClient(db, clientId);
  if (client.anonymized) {
    throw new AppError(409, 'anonymized', 'Os dados desta cliente foram removidos.');
  }
  return client;
}

export async function currentTemplate(db: Db): Promise<AnamnesisTemplate> {
  return (await getTemplate(db))!;
}

export async function saveTemplate(
  db: Db,
  actorId: string,
  questions: Question[],
): Promise<AnamnesisTemplate> {
  await getTemplate(db); // garante a versão 1 antes de criar a próxima
  const template = await insertTemplate(db, questions, actorId);
  await writeAudit(db, {
    actorUserId: actorId,
    action: 'anamnesis.template_saved',
    details: { version: template.version },
  });
  return template;
}

export async function openRecord(db: Db, actorId: string, clientId: string): Promise<ClinicalRecord> {
  const client = await getClient(db, clientId);
  await writeAudit(db, { actorUserId: actorId, action: 'clinical.viewed', target: clientId });
  const [consent, anamneses, photos] = await Promise.all([
    getConsent(db, clientId),
    listAnamneses(db, clientId),
    listPhotos(db, clientId),
  ]);
  return { client: { id: client.id, name: client.name }, ...consent, anamneses, photos };
}

export async function fillAnamnesis(
  db: Db,
  actorId: string,
  clientId: string,
  input: AnamnesisInput,
): Promise<Anamnesis> {
  await activeClient(db, clientId);
  const template = await getTemplate(db, input.templateVersion);
  if (!template) {
    throw new AppError(400, 'validation', 'Este questionário não existe mais. Recarregue a página.');
  }
  const problem = validateAnswers(template.questions, input.answers);
  if (problem) throw new AppError(400, 'validation', problem);
  const anamnesis = await insertAnamnesis(db, {
    clientId,
    version: template.version,
    answers: normalizeAnswers(template.questions, input.answers),
    filledBy: actorId,
  });
  await writeAudit(db, { actorUserId: actorId, action: 'anamnesis.created', target: clientId });
  return anamnesis;
}

export async function changeConsent(db: Db, actorId: string, clientId: string, consent: boolean) {
  await activeClient(db, clientId);
  await setConsent(db, clientId, consent);
  await writeAudit(db, {
    actorUserId: actorId,
    action: 'image_consent.changed',
    target: clientId,
    details: { consent },
  });
  return getConsent(db, clientId);
}

export async function addPhoto(
  db: Db,
  storage: Storage,
  actorId: string,
  clientId: string,
  input: { kind: PhotoKind; appointmentId?: string },
  data: Buffer,
): Promise<Photo> {
  await activeClient(db, clientId);
  if (input.appointmentId && !(await appointmentBelongsTo(db, input.appointmentId, clientId))) {
    throw new AppError(400, 'validation', 'Atendimento não encontrado para esta cliente.');
  }
  const contentType = detectImageType(data);
  if (!contentType) throw new AppError(400, 'invalid_image', 'Envie uma foto JPG, PNG ou WebP.');

  const id = randomUUID();
  const storageKey = `photos/${clientId}/${id}`;
  await storage.put(storageKey, data, contentType);
  try {
    const photo = await insertPhoto(db, {
      id,
      clientId,
      appointmentId: input.appointmentId ?? null,
      kind: input.kind,
      storageKey,
      contentType,
      size: data.length,
      createdBy: actorId,
    });
    await writeAudit(db, { actorUserId: actorId, action: 'photo.uploaded', target: clientId, details: { photoId: id } });
    return photo;
  } catch (err) {
    await storage.remove(storageKey);
    throw err;
  }
}

export async function readPhoto(db: Db, storage: Storage, id: string) {
  const file = await findPhotoFile(db, id);
  const data = file && (await storage.get(file.storage_key));
  if (!file || !data) throw notFound('Foto');
  return { data, contentType: file.content_type };
}

export async function removePhoto(db: Db, storage: Storage, actorId: string, id: string) {
  const file = await findPhotoFile(db, id);
  if (!file) throw notFound('Foto');
  await deletePhotoRow(db, id);
  await storage.remove(file.storage_key);
  await writeAudit(db, {
    actorUserId: actorId,
    action: 'photo.deleted',
    target: file.client_id,
    details: { photoId: id },
  });
}
