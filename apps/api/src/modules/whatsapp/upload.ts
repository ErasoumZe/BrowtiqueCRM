import type { MultipartFields } from '@fastify/multipart';
import { MEDIA_MAX_BYTES } from '@browtique/shared';
import type { FastifyRequest } from 'fastify';
import { AppError } from '../../http/errors';

export function fieldValue(fields: MultipartFields, name: string): string | undefined {
  const field = fields[name];
  if (!field || Array.isArray(field) || field.type !== 'field') return undefined;
  const value = String(field.value ?? '').trim();
  return value || undefined;
}

/** Lê um arquivo (até 16 MB) de um envio multipart. Os campos de texto precisam vir antes do arquivo. */
export async function readUpload(req: FastifyRequest) {
  if (!req.isMultipart()) throw new AppError(400, 'validation', 'Envie o arquivo como anexo.');
  const file = await req.file({ limits: { fileSize: MEDIA_MAX_BYTES, files: 1, fields: 5 } });
  if (!file) throw new AppError(400, 'validation', 'Escolha um arquivo.');
  let data: Buffer;
  try {
    data = await file.toBuffer();
  } catch {
    throw new AppError(400, 'too_large', 'Arquivo maior que 16 MB.');
  }
  if (file.file.truncated) throw new AppError(400, 'too_large', 'Arquivo maior que 16 MB.');
  return { data, mime: file.mimetype, name: file.filename, fields: file.fields };
}
