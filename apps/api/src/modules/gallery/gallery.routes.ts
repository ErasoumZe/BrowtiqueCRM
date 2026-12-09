import { galleryPhotoPatchSchema, type GalleryPhoto } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../context';
import { AppError, notFound } from '../../http/errors';
import { detectImageType } from '../../storage/storage';
import { writeAudit } from '../audit/audit.repo';
import { requireAuth } from '../auth/guards';
import { storeFile } from '../whatsapp/media';
import { fieldValue, readUpload } from '../whatsapp/upload';

const idParams = z.object({ id: z.uuid('Foto inválida.') });
const listQuery = z.object({ album: z.string().trim().max(40).optional() });

interface Row {
  id: string;
  album: string;
  caption: string;
  created_at: Date;
  author_id: string | null;
  author_name: string | null;
}
const SELECT = `SELECT g.id, g.album, g.caption, g.created_at, u.id AS author_id, u.name AS author_name
                  FROM studio_photos g LEFT JOIN users u ON u.id = g.created_by`;
const toPhoto = (r: Row): GalleryPhoto => ({
  id: r.id,
  url: `/api/gallery/${r.id}/file`,
  album: r.album,
  caption: r.caption,
  createdAt: new Date(r.created_at).toISOString(),
  author: r.author_id ? { id: r.author_id, name: r.author_name ?? '' } : null,
});

/** Galeria do studio: toda a equipe vê e envia; apagar = quem enviou ou a administradora. */
export function registerGalleryRoutes(app: FastifyInstance, { db, storage }: Ctx): void {
  app.get('/api/gallery', async (req) => {
    requireAuth(req);
    const { album } = listQuery.parse(req.query);
    const { rows } = album
      ? await db.query<Row>(`${SELECT} WHERE g.album = $1 ORDER BY g.created_at DESC`, [album])
      : await db.query<Row>(`${SELECT} ORDER BY g.created_at DESC`);
    return rows.map(toPhoto);
  });

  app.post('/api/gallery', async (req, reply) => {
    const user = requireAuth(req);
    const upload = await readUpload(req);
    if (!detectImageType(upload.data)) throw new AppError(400, 'validation', 'Envie uma foto JPG, PNG ou WebP.');
    const album = (fieldValue(upload.fields, 'album') ?? 'Studio').slice(0, 40);
    const caption = (fieldValue(upload.fields, 'caption') ?? '').slice(0, 200);
    const file = await storeFile(storage, 'galeria', upload.data, upload.mime, upload.name);
    const { rows } = await db.query<{ id: string }>(
      'INSERT INTO studio_photos (storage_key, mime, album, caption, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [file.key, file.mime, album, caption, user.id],
    );
    await writeAudit(db, { actorUserId: user.id, action: 'gallery.photo_added', target: rows[0]!.id });
    const full = await db.query<Row>(`${SELECT} WHERE g.id = $1`, [rows[0]!.id]);
    return reply.status(201).send(toPhoto(full.rows[0]!));
  });

  app.get('/api/gallery/:id/file', async (req, reply) => {
    requireAuth(req);
    const { id } = idParams.parse(req.params);
    const { rows } = await db.query<{ storage_key: string; mime: string }>('SELECT storage_key, mime FROM studio_photos WHERE id = $1', [id]);
    const data = rows[0] ? await storage.get(rows[0].storage_key) : null;
    if (!data) throw notFound('Foto');
    return reply
      .header('Content-Type', rows[0]!.mime)
      .header('Cache-Control', 'private, max-age=86400')
      .header('X-Content-Type-Options', 'nosniff')
      .send(data);
  });

  app.patch('/api/gallery/:id', async (req) => {
    const user = requireAuth(req);
    const { id } = idParams.parse(req.params);
    const patch = galleryPhotoPatchSchema.parse(req.body);
    await assertCanEdit(id, user);
    await db.query('UPDATE studio_photos SET album = COALESCE($2, album), caption = COALESCE($3, caption) WHERE id = $1', [
      id,
      patch.album ?? null,
      patch.caption ?? null,
    ]);
    const full = await db.query<Row>(`${SELECT} WHERE g.id = $1`, [id]);
    return toPhoto(full.rows[0]!);
  });

  app.delete('/api/gallery/:id', async (req) => {
    const user = requireAuth(req);
    const { id } = idParams.parse(req.params);
    const key = await assertCanEdit(id, user);
    await db.query('DELETE FROM studio_photos WHERE id = $1', [id]);
    await storage.remove(key).catch(() => {});
    await writeAudit(db, { actorUserId: user.id, action: 'gallery.photo_deleted', target: id });
    return { ok: true };
  });

  async function assertCanEdit(id: string, user: { id: string; role: string }): Promise<string> {
    const { rows } = await db.query<{ created_by: string | null; storage_key: string }>(
      'SELECT created_by, storage_key FROM studio_photos WHERE id = $1',
      [id],
    );
    if (!rows[0]) throw notFound('Foto');
    if (rows[0].created_by !== user.id && user.role !== 'admin') {
      throw new AppError(403, 'forbidden', 'Só quem enviou a foto (ou a administradora) pode mudar ou apagar.');
    }
    return rows[0].storage_key;
  }
}
