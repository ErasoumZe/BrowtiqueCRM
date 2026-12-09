import type { ContactNote } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../context';
import { AppError, notFound } from '../../http/errors';
import { requireScreen } from '../auth/guards';

const idParams = z.object({ id: z.uuid('Registro inválido.') });
const noteSchema = z.object({ body: z.string().trim().min(1, 'Escreva a nota.').max(2000, 'Nota muito longa.') });

interface NoteRow {
  id: string;
  body: string;
  created_at: Date;
  author_id: string | null;
  author_name: string | null;
}
const toNote = (r: NoteRow): ContactNote => ({
  id: r.id,
  body: r.body,
  createdAt: new Date(r.created_at).toISOString(),
  author: r.author_id ? { id: r.author_id, name: r.author_name ?? '' } : null,
});
const SELECT = `SELECT n.id, n.body, n.created_at, u.id AS author_id, u.name AS author_name
                  FROM contact_notes n LEFT JOIN users u ON u.id = n.created_by`;

/** Notas do contato dentro da conversa (como no WaSeller): só a equipe vê, a cliente não. */
export function registerNoteRoutes(app: FastifyInstance, { db }: Ctx): void {
  app.get('/api/whatsapp/conversations/:id/notes', async (req) => {
    requireScreen(req, 'whatsapp');
    const { rows } = await db.query<NoteRow>(`${SELECT} WHERE n.conversation_id = $1 ORDER BY n.created_at DESC`, [
      idParams.parse(req.params).id,
    ]);
    return rows.map(toNote);
  });

  app.post('/api/whatsapp/conversations/:id/notes', async (req, reply) => {
    const user = requireScreen(req, 'whatsapp');
    const { id } = idParams.parse(req.params);
    const { body } = noteSchema.parse(req.body);
    const exists = await db.query('SELECT 1 FROM conversations WHERE id = $1', [id]);
    if (!exists.rows[0]) throw notFound('Conversa');
    const { rows } = await db.query<{ id: string }>(
      'INSERT INTO contact_notes (conversation_id, body, created_by) VALUES ($1, $2, $3) RETURNING id',
      [id, body, user.id],
    );
    const full = await db.query<NoteRow>(`${SELECT} WHERE n.id = $1`, [rows[0]!.id]);
    return reply.status(201).send(toNote(full.rows[0]!));
  });

  app.delete('/api/whatsapp/notes/:id', async (req) => {
    const user = requireScreen(req, 'whatsapp');
    const { id } = idParams.parse(req.params);
    const { rows } = await db.query<{ created_by: string | null }>('SELECT created_by FROM contact_notes WHERE id = $1', [id]);
    if (!rows[0]) throw notFound('Nota');
    if (rows[0].created_by !== user.id && user.role !== 'admin') {
      throw new AppError(403, 'forbidden', 'Só quem escreveu a nota (ou a administradora) pode apagar.');
    }
    await db.query('DELETE FROM contact_notes WHERE id = $1', [id]);
    return { ok: true };
  });
}
