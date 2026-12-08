import { addDays, apiKeySchema, metaPixelSchema, todaySp, webhookSchema } from '@browtique/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../context';
import { AppError } from '../../http/errors';
import { writeAudit } from '../audit/audit.repo';
import { requireAdmin } from '../auth/guards';
import { listAppointments } from '../schedule/schedule.repo';
import { periodFromDates } from '../schedule/schedule.service';
import {
  backup,
  checkApiKey,
  contactsVcf,
  createApiKey,
  deleteWebhook,
  getMetaPixel,
  listApiKeys,
  listWebhooks,
  revokeApiKey,
  saveMetaPixel,
  saveWebhook,
  testWebhook,
} from './integrations.service';

const idParams = z.object({ id: z.uuid() });
const today = () => new Date().toISOString().slice(0, 10);

/** Integrações (só admin) e a API própria (com chave), que outros sistemas usam para ler dados. */
export function registerIntegrationRoutes(app: FastifyInstance, { db }: Ctx): void {
  // ---- Configuração ----
  app.get('/api/integrations/webhooks', async (req) => {
    requireAdmin(req);
    return listWebhooks(db);
  });
  app.post('/api/integrations/webhooks', async (req) => {
    const me = requireAdmin(req);
    return saveWebhook(db, me.id, null, webhookSchema.parse(req.body));
  });
  app.put('/api/integrations/webhooks/:id', async (req) => {
    const me = requireAdmin(req);
    return saveWebhook(db, me.id, idParams.parse(req.params).id, webhookSchema.parse(req.body));
  });
  app.delete('/api/integrations/webhooks/:id', async (req) => {
    requireAdmin(req);
    await deleteWebhook(db, idParams.parse(req.params).id);
    return { ok: true };
  });
  app.post('/api/integrations/webhooks/:id/test', async (req) => {
    requireAdmin(req);
    return testWebhook(db, idParams.parse(req.params).id);
  });

  app.get('/api/integrations/api-keys', async (req) => {
    requireAdmin(req);
    return listApiKeys(db);
  });
  app.post('/api/integrations/api-keys', async (req) => {
    const me = requireAdmin(req);
    return createApiKey(db, me.id, apiKeySchema.parse(req.body).name);
  });
  app.delete('/api/integrations/api-keys/:id', async (req) => {
    const me = requireAdmin(req);
    await revokeApiKey(db, me.id, idParams.parse(req.params).id);
    return { ok: true };
  });

  app.get('/api/integrations/meta-pixel', async (req) => {
    requireAdmin(req);
    return getMetaPixel(db);
  });
  app.put('/api/integrations/meta-pixel', async (req) => {
    const me = requireAdmin(req);
    return saveMetaPixel(db, me.id, metaPixelSchema.parse(req.body));
  });

  // ---- Downloads ----
  app.get('/api/export/backup.json', async (req, reply) => {
    const me = requireAdmin(req);
    const data = await backup(db);
    await writeAudit(db, { actorUserId: me.id, action: 'backup.downloaded' });
    return reply
      .header('Content-Type', 'application/json; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="browtique-backup-${today()}.json"`)
      .send(JSON.stringify({ geradoEm: new Date().toISOString(), tabelas: data }, null, 1));
  });
  app.get('/api/export/contacts.vcf', async (req, reply) => {
    const me = requireAdmin(req);
    await writeAudit(db, { actorUserId: me.id, action: 'contacts.exported' });
    return reply
      .header('Content-Type', 'text/vcard; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="clientes-browtique-${today()}.vcf"`)
      .send(await contactsVcf(db));
  });

  // ---- API própria (v1, só leitura) ----
  const requireKey = async (req: FastifyRequest) => {
    if (!(await checkApiKey(db, req.headers.authorization))) throw new AppError(401, 'unauthorized', 'Chave da API inválida.');
  };
  const limited = { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } };

  app.get('/api/v1/clients', limited, async (req) => {
    await requireKey(req);
    const { updatedSince } = z.object({ updatedSince: z.iso.datetime({ offset: true }).optional() }).parse(req.query);
    const { rows } = await db.query(
      `SELECT id, name, phone, to_char(birth_date, 'YYYY-MM-DD') AS "birthDate", email, city, lead_source AS "leadSource",
              created_at AS "createdAt", updated_at AS "updatedAt"
         FROM clients WHERE anonymized_at IS NULL AND ($1::timestamptz IS NULL OR updated_at >= $1) ORDER BY updated_at LIMIT 1000`,
      [updatedSince ?? null],
    );
    return { items: rows };
  });
  app.get('/api/v1/appointments', limited, async (req) => {
    await requireKey(req);
    const { from, to } = z
      .object({ from: z.iso.date().default(todaySp()), to: z.iso.date().default(addDays(todaySp(), 30)) })
      .parse(req.query);
    if (from > to || addDays(from, 92) < to) throw new AppError(400, 'validation', 'Período de até 92 dias.');
    return { items: await listAppointments(db, periodFromDates(from, to)) };
  });
}
