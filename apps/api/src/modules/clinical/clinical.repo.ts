import {
  DEFAULT_QUESTIONS,
  utcToSp,
  type Anamnesis,
  type AnamnesisTemplate,
  type Answer,
  type Photo,
  type PhotoKind,
  type Question,
} from '@browtique/shared';
import type { Db } from '../../db/db';

interface TemplateRow {
  version: number;
  questions: Question[];
  created_at: Date;
}

const toTemplate = (r: TemplateRow): AnamnesisTemplate => ({
  version: r.version,
  questions: r.questions,
  createdAt: new Date(r.created_at).toISOString(),
});

/** Versão pedida, ou a mais recente. A versão 1 (padrão) é criada na primeira consulta. */
export async function getTemplate(db: Db, version?: number): Promise<AnamnesisTemplate | null> {
  await db.query(
    `INSERT INTO anamnesis_templates (version, questions) VALUES (1, $1::text::jsonb)
     ON CONFLICT (version) DO NOTHING`,
    [JSON.stringify(DEFAULT_QUESTIONS)],
  );
  const { rows } = await db.query<TemplateRow>(
    version === undefined
      ? 'SELECT version, questions, created_at FROM anamnesis_templates ORDER BY version DESC LIMIT 1'
      : 'SELECT version, questions, created_at FROM anamnesis_templates WHERE version = $1',
    version === undefined ? [] : [version],
  );
  return rows[0] ? toTemplate(rows[0]) : null;
}

export async function insertTemplate(db: Db, questions: Question[], actorId: string) {
  const { rows } = await db.query<TemplateRow>(
    `INSERT INTO anamnesis_templates (version, questions, created_by)
     SELECT COALESCE(max(version), 0) + 1, $1::text::jsonb, $2 FROM anamnesis_templates
     RETURNING version, questions, created_at`,
    [JSON.stringify(questions), actorId],
  );
  return toTemplate(rows[0]!);
}

interface AnamnesisRow {
  id: string;
  template_version: number;
  questions: Question[];
  answers: Answer[];
  filled_by: string | null;
  created_at: Date;
}

const ANAMNESIS_SELECT = `
  SELECT a.id, a.template_version, t.questions, a.answers, u.name AS filled_by, a.created_at
    FROM anamneses a
    JOIN anamnesis_templates t ON t.version = a.template_version
    LEFT JOIN users u ON u.id = a.filled_by`;

const toAnamnesis = (r: AnamnesisRow): Anamnesis => ({
  id: r.id,
  templateVersion: r.template_version,
  questions: r.questions,
  answers: r.answers,
  filledBy: r.filled_by ?? '',
  createdAt: new Date(r.created_at).toISOString(),
});

export async function listAnamneses(db: Db, clientId: string): Promise<Anamnesis[]> {
  const { rows } = await db.query<AnamnesisRow>(
    `${ANAMNESIS_SELECT} WHERE a.client_id = $1 ORDER BY a.created_at DESC`,
    [clientId],
  );
  return rows.map(toAnamnesis);
}

export async function insertAnamnesis(
  db: Db,
  data: { clientId: string; version: number; answers: Answer[]; filledBy: string },
): Promise<Anamnesis> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO anamneses (client_id, template_version, answers, filled_by)
     VALUES ($1, $2, $3::text::jsonb, $4) RETURNING id`,
    [data.clientId, data.version, JSON.stringify(data.answers), data.filledBy],
  );
  const { rows: full } = await db.query<AnamnesisRow>(`${ANAMNESIS_SELECT} WHERE a.id = $1`, [rows[0]!.id]);
  return toAnamnesis(full[0]!);
}

export async function getConsent(db: Db, clientId: string) {
  const { rows } = await db.query<{ image_consent: boolean; image_consent_at: Date | null }>(
    'SELECT image_consent, image_consent_at FROM clients WHERE id = $1',
    [clientId],
  );
  const r = rows[0];
  return {
    imageConsent: r?.image_consent ?? false,
    imageConsentAt: r?.image_consent_at ? new Date(r.image_consent_at).toISOString() : null,
  };
}

export async function setConsent(db: Db, clientId: string, consent: boolean): Promise<void> {
  await db.query(
    `UPDATE clients SET image_consent = $2,
        image_consent_at = CASE WHEN $2 THEN now() ELSE NULL END, updated_at = now()
      WHERE id = $1`,
    [clientId, consent],
  );
}

interface PhotoRow {
  id: string;
  kind: PhotoKind;
  appointment_id: string | null;
  appointment_starts_at: Date | null;
  service_name: string | null;
  created_at: Date;
}

const toPhoto = (r: PhotoRow): Photo => ({
  id: r.id,
  kind: r.kind,
  appointment:
    r.appointment_id && r.appointment_starts_at
      ? {
          id: r.appointment_id,
          date: utcToSp(r.appointment_starts_at).date,
          service: r.service_name ?? '',
        }
      : null,
  createdAt: new Date(r.created_at).toISOString(),
  url: `/api/photos/${r.id}`,
});

const PHOTO_SELECT = `
  SELECT p.id, p.kind, p.appointment_id, a.starts_at AS appointment_starts_at,
         s.name AS service_name, p.created_at
    FROM client_photos p
    LEFT JOIN appointments a ON a.id = p.appointment_id
    LEFT JOIN services s ON s.id = a.service_id`;

export async function listPhotos(db: Db, clientId: string): Promise<Photo[]> {
  const { rows } = await db.query<PhotoRow>(
    `${PHOTO_SELECT} WHERE p.client_id = $1 ORDER BY p.created_at DESC`,
    [clientId],
  );
  return rows.map(toPhoto);
}

export async function insertPhoto(
  db: Db,
  data: {
    id: string;
    clientId: string;
    appointmentId: string | null;
    kind: PhotoKind;
    storageKey: string;
    contentType: string;
    size: number;
    createdBy: string;
  },
): Promise<Photo> {
  await db.query(
    `INSERT INTO client_photos
       (id, client_id, appointment_id, kind, storage_key, content_type, size_bytes, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [data.id, data.clientId, data.appointmentId, data.kind, data.storageKey, data.contentType, data.size, data.createdBy],
  );
  const { rows } = await db.query<PhotoRow>(`${PHOTO_SELECT} WHERE p.id = $1`, [data.id]);
  return toPhoto(rows[0]!);
}

export async function findPhotoFile(db: Db, id: string) {
  const { rows } = await db.query<{ client_id: string; storage_key: string; content_type: string }>(
    'SELECT client_id, storage_key, content_type FROM client_photos WHERE id = $1',
    [id],
  );
  return rows[0];
}

export async function deletePhotoRow(db: Db, id: string): Promise<void> {
  await db.query('DELETE FROM client_photos WHERE id = $1', [id]);
}

export async function appointmentBelongsTo(db: Db, appointmentId: string, clientId: string) {
  const { rows } = await db.query('SELECT 1 FROM appointments WHERE id = $1 AND client_id = $2', [
    appointmentId,
    clientId,
  ]);
  return rows.length > 0;
}

/** Apaga anamneses, fotos e autorização; devolve as chaves dos arquivos para remover do armazenamento. */
export async function deleteClinicalData(db: Db, clientId: string): Promise<string[]> {
  const { rows } = await db.query<{ storage_key: string }>(
    'DELETE FROM client_photos WHERE client_id = $1 RETURNING storage_key',
    [clientId],
  );
  await db.query('DELETE FROM anamneses WHERE client_id = $1', [clientId]);
  await setConsent(db, clientId, false);
  return rows.map((r) => r.storage_key);
}
