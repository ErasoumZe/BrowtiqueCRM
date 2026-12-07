import { randomUUID } from 'node:crypto';
import { INLINE_MIMES, MEDIA_MAX_BYTES, mediaKindFromMime, type MediaKind } from '@browtique/shared';
import type { FastifyReply } from 'fastify';
import { AppError } from '../../http/errors';
import { detectImageType, type Storage } from '../../storage/storage';

export interface StoredFile {
  key: string;
  mime: string;
  kind: MediaKind;
  size: number;
  name: string;
}

/** Tipo do arquivo: imagem só se os bytes confirmam; o resto usa o tipo informado, se for um tipo válido. */
export function resolveMime(data: Buffer, declared: string | undefined): string {
  const image = detectImageType(data);
  if (image) return image;
  const mime = String(declared ?? '').split(';')[0]!.trim().toLowerCase();
  if (mime.startsWith('image/') || !/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(mime)) return 'application/octet-stream';
  return mime;
}

/** Nome seguro para mostrar e baixar (sem caminho nem caracteres de controle). */
export function safeFileName(name: string | null | undefined, fallback = 'arquivo'): string {
  const base = String(name ?? '').split(/[\\/]/).pop() ?? '';
  const clean = base.replace(/[\u0000-\u001f"<>|*?:]/g, '').trim().slice(0, 120);
  return clean || fallback;
}

/** Guarda um arquivo no armazenamento (local ou S3). */
export async function storeFile(
  storage: Storage,
  prefix: string,
  data: Buffer,
  declaredMime: string | undefined,
  name: string | null | undefined,
): Promise<StoredFile> {
  if (data.length === 0) throw new AppError(400, 'validation', 'O arquivo está vazio.');
  if (data.length > MEDIA_MAX_BYTES) throw new AppError(400, 'too_large', 'Arquivo maior que 16 MB.');
  const mime = resolveMime(data, declaredMime);
  const key = `${prefix}/${randomUUID()}`;
  await storage.put(key, data, mime);
  return { key, mime, kind: mediaKindFromMime(mime), size: data.length, name: safeFileName(name) };
}

/** Responde com o arquivo: tipos conhecidos abrem na tela; o resto sempre como download. */
export function sendStoredFile(reply: FastifyReply, data: Buffer, mime: string, name: string | null) {
  const inline = INLINE_MIMES.has(mime);
  const fileName = encodeURIComponent(safeFileName(name));
  return reply
    .header('Content-Type', inline ? mime : 'application/octet-stream')
    .header('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${fileName}`)
    .header('Cache-Control', 'private, max-age=3600')
    .header('X-Content-Type-Options', 'nosniff')
    .header('Content-Security-Policy', "default-src 'none'; media-src 'self'; img-src 'self'; sandbox")
    .send(data);
}
