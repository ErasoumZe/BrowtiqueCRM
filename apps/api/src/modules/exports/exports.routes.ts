import { formatCents } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../context';
import { sendCsv, toCsv } from '../../http/csv';
import { AppError } from '../../http/errors';
import { writeAudit } from '../audit/audit.repo';
import { requireAdmin, requireScreen } from '../auth/guards';

const idParams = z.object({ id: z.uuid() });
const dateBr = (d: Date | string | null) => (d ? new Date(d).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '');
const today = () => new Date().toISOString().slice(0, 10);

/** Exportar para planilha (Excel). Dados pessoais: clientes só a admin, e fica registrado. */
export function registerExportRoutes(app: FastifyInstance, { db }: Ctx): void {
  app.get('/api/export/clients.csv', async (req, reply) => {
    const me = requireAdmin(req);
    const { rows } = await db.query<{
      name: string;
      phone: string;
      birth_date: string | null;
      cpf: string | null;
      email: string | null;
      city: string | null;
      lead_source: string | null;
      created_at: Date;
      last_visit: Date | null;
      visits: number;
      opted_out: boolean;
    }>(
      `SELECT c.name, c.phone, to_char(c.birth_date, 'DD/MM/YYYY') AS birth_date, c.cpf, c.email, c.city, c.lead_source, c.created_at,
              (SELECT max(a.starts_at) FROM appointments a WHERE a.client_id = c.id AND a.status = 'atendido') AS last_visit,
              (SELECT count(*)::int FROM appointments a WHERE a.client_id = c.id AND a.status = 'atendido') AS visits,
              EXISTS (SELECT 1 FROM opt_outs o WHERE o.phone = c.phone) AS opted_out
         FROM clients c WHERE c.anonymized_at IS NULL ORDER BY c.search_name`,
    );
    await writeAudit(db, { actorUserId: me.id, action: 'clients.exported', details: { count: rows.length } });
    const csv = toCsv(
      ['Nome', 'Telefone', 'Nascimento', 'CPF', 'E-mail', 'Cidade', 'Como conheceu', 'Cadastro', 'Atendimentos', 'Última visita', 'Recebe divulgação'],
      rows.map((r) => [
        r.name,
        r.phone,
        r.birth_date,
        r.cpf,
        r.email,
        r.city,
        r.lead_source,
        dateBr(r.created_at),
        r.visits,
        dateBr(r.last_visit),
        r.opted_out ? 'Não (pediu SAIR)' : 'Sim',
      ]),
    );
    return sendCsv(reply, `clientes-${today()}.csv`, csv);
  });

  app.get('/api/export/funnels/:id.csv', async (req, reply) => {
    requireScreen(req, 'funil');
    const { id } = idParams.parse(req.params);
    const { rows: f } = await db.query<{ name: string }>('SELECT name FROM funnels WHERE id = $1', [id]);
    if (!f[0]) throw new AppError(404, 'not_found', 'Funil não encontrado.');
    const { rows } = await db.query<{
      stage: string;
      name: string;
      phone: string;
      value_cents: number | null;
      service: string | null;
      assigned: string | null;
      stage_entered_at: Date;
      created_at: Date;
    }>(
      `SELECT s.name AS stage, COALESCE(c.name, NULLIF(d.name, ''), cv.contact_name, '') AS name, d.phone, d.value_cents,
              sv.name AS service, u.name AS assigned, d.stage_entered_at, d.created_at
         FROM deals d JOIN funnel_stages s ON s.id = d.stage_id
         LEFT JOIN clients c ON c.phone = d.phone AND c.anonymized_at IS NULL
         LEFT JOIN conversations cv ON cv.phone = d.phone
         LEFT JOIN services sv ON sv.id = d.service_id
         LEFT JOIN users u ON u.id = d.assigned_user_id
        WHERE d.funnel_id = $1 ORDER BY s.position, d.stage_entered_at`,
      [id],
    );
    const csv = toCsv(
      ['Etapa', 'Nome', 'Telefone', 'Valor', 'Serviço de interesse', 'Responsável', 'Na etapa desde', 'Entrou no funil'],
      rows.map((r) => [r.stage, r.name, r.phone, r.value_cents === null ? '' : formatCents(r.value_cents), r.service, r.assigned, dateBr(r.stage_entered_at), dateBr(r.created_at)]),
    );
    return sendCsv(reply, `funil-${f[0].name.toLowerCase().replace(/\W+/g, '-')}-${today()}.csv`, csv);
  });

  app.get('/api/export/campaigns/:id.csv', async (req, reply) => {
    requireAdmin(req);
    const { id } = idParams.parse(req.params);
    const { rows } = await db.query<{ name: string; phone: string; status: string; note: string | null; sent_at: Date | null }>(
      'SELECT name, phone, status, note, sent_at FROM campaign_recipients WHERE campaign_id = $1 ORDER BY position',
      [id],
    );
    const label: Record<string, string> = { pendente: 'Na fila', enviada: 'Enviada', falhou: 'Falhou', pulada: 'Pulada' };
    const csv = toCsv(
      ['Nome', 'Telefone', 'Situação', 'Motivo', 'Enviada em'],
      rows.map((r) => [r.name, r.phone, label[r.status] ?? r.status, r.note, r.sent_at ? new Date(r.sent_at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '']),
    );
    return sendCsv(reply, `campanha-${today()}.csv`, csv);
  });
}
