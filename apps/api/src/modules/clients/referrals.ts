import { voucherHandoutSchema, type ReferralReport, type ReferralSummary, type VoucherHandout } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../context';
import type { Db } from '../../db/db';
import { AppError, notFound } from '../../http/errors';
import { writeAudit } from '../audit/audit.repo';
import { requireScreen } from '../auth/guards';

// Indicações e vouchers: a cliente recebe vouchers de papel (quantidade, quem entregou, quando) e
// as clientes que chegam por Indicação/Voucher guardam quem as indicou. Os números são sempre contados
// a partir disso, então nunca ficam desencontrados.

const SP_DAY = `(now() AT TIME ZONE 'America/Sao_Paulo')::date`;
/** Primeiro atendimento concluído da cliente (data em São Paulo). */
const FIRST_VISIT = (alias: string) =>
  `(SELECT min((a.starts_at AT TIME ZONE 'America/Sao_Paulo')::date) FROM appointments a
     WHERE a.client_id = ${alias}.id AND a.status = 'atendido')`;

export async function referralSummary(db: Db, clientId: string): Promise<ReferralSummary> {
  const { rows: handouts } = await db.query<{ id: string; quantity: number; given_on: string; prof_id: string | null; prof_name: string | null }>(
    `SELECT v.id, v.quantity, to_char(v.given_on, 'YYYY-MM-DD') AS given_on, p.id AS prof_id, p.name AS prof_name
       FROM voucher_handouts v LEFT JOIN professionals p ON p.id = v.professional_id
      WHERE v.client_id = $1 ORDER BY v.given_on DESC, v.created_at DESC`,
    [clientId],
  );
  const { rows: referred } = await db.query<{ id: string; name: string; lead_source: string | null; created_at: Date; first_visit: string | null }>(
    `SELECT c.id, c.name, c.lead_source, c.created_at, to_char(${FIRST_VISIT('c')}, 'YYYY-MM-DD') AS first_visit
       FROM clients c WHERE c.referred_by_id = $1 AND c.anonymized_at IS NULL ORDER BY c.created_at DESC`,
    [clientId],
  );
  return {
    vouchers: handouts.reduce((n, h) => n + h.quantity, 0),
    registered: referred.length,
    came: referred.filter((r) => r.first_visit).length,
    handouts: handouts.map(
      (h): VoucherHandout => ({
        id: h.id,
        quantity: h.quantity,
        givenOn: h.given_on,
        professional: h.prof_id ? { id: h.prof_id, name: h.prof_name ?? '' } : null,
      }),
    ),
    referred: referred.map((r) => ({
      id: r.id,
      name: r.name,
      leadSource: r.lead_source,
      createdAt: new Date(r.created_at).toISOString(),
      firstVisit: r.first_visit,
    })),
  };
}

export async function referralReport(db: Db, from: string, to: string): Promise<ReferralReport> {
  const { rows: vouchers } = await db.query<{ client_id: string; qty: number }>(
    `SELECT client_id, sum(quantity)::int AS qty FROM voucher_handouts WHERE given_on BETWEEN $1::date AND $2::date GROUP BY client_id`,
    [from, to],
  );
  const { rows: referred } = await db.query<{ referrer: string; registered: number; came: number }>(
    `SELECT c.referred_by_id AS referrer,
            count(*) FILTER (WHERE (c.created_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN $1::date AND $2::date)::int AS registered,
            count(*) FILTER (WHERE ${FIRST_VISIT('c')} BETWEEN $1::date AND $2::date)::int AS came
       FROM clients c WHERE c.referred_by_id IS NOT NULL AND c.anonymized_at IS NULL GROUP BY c.referred_by_id`,
    [from, to],
  );
  const byClient = new Map<string, { vouchers: number; registered: number; came: number }>();
  const slot = (id: string) => byClient.get(id) ?? byClient.set(id, { vouchers: 0, registered: 0, came: 0 }).get(id)!;
  for (const v of vouchers) slot(v.client_id).vouchers += v.qty;
  for (const r of referred) {
    if (!r.registered && !r.came) continue;
    slot(r.referrer).registered += r.registered;
    slot(r.referrer).came += r.came;
  }
  const ids = [...byClient.keys()];
  const { rows: people } = ids.length
    ? await db.query<{ id: string; name: string; phone: string }>('SELECT id, name, phone FROM clients WHERE id = ANY($1::uuid[])', [ids])
    : { rows: [] };
  const ranking = people
    .map((p) => ({ client: p, ...byClient.get(p.id)! }))
    .sort((a, b) => b.came - a.came || b.registered - a.registered || b.vouchers - a.vouchers || a.client.name.localeCompare(b.client.name));

  const { rows: byProf } = await db.query<{ id: string | null; name: string | null; qty: number }>(
    `SELECT p.id, p.name, sum(v.quantity)::int AS qty FROM voucher_handouts v LEFT JOIN professionals p ON p.id = v.professional_id
      WHERE v.given_on BETWEEN $1::date AND $2::date GROUP BY p.id, p.name ORDER BY qty DESC`,
    [from, to],
  );
  return {
    from,
    to,
    totals: ranking.reduce((t, r) => ({ vouchers: t.vouchers + r.vouchers, registered: t.registered + r.registered, came: t.came + r.came }), { vouchers: 0, registered: 0, came: 0 }),
    ranking,
    byProfessional: byProf.map((r) => ({ professional: r.id ? { id: r.id, name: r.name ?? '' } : null, vouchers: r.qty })),
  };
}

const idParams = z.object({ id: z.uuid('Registro inválido.') });
const period = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida.'),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida.'),
});

export function registerReferralRoutes(app: FastifyInstance, { db }: Ctx): void {
  app.get('/api/clients/:id/referrals', async (req) => {
    requireScreen(req, 'clientes');
    const { id } = idParams.parse(req.params);
    const { rows } = await db.query('SELECT 1 FROM clients WHERE id = $1', [id]);
    if (!rows[0]) throw notFound('Cliente');
    return referralSummary(db, id);
  });

  app.post('/api/clients/:id/vouchers', async (req, reply) => {
    const user = requireScreen(req, 'clientes');
    const { id } = idParams.parse(req.params);
    const input = voucherHandoutSchema.parse(req.body);
    const { rows } = await db.query<{ anonymized: boolean }>('SELECT anonymized_at IS NOT NULL AS anonymized FROM clients WHERE id = $1', [id]);
    if (!rows[0]) throw notFound('Cliente');
    if (rows[0].anonymized) throw new AppError(409, 'anonymized', 'Os dados desta cliente foram removidos.');
    const { rows: created } = await db.query<{ id: string }>(
      `INSERT INTO voucher_handouts (client_id, professional_id, quantity, given_on, created_by)
       VALUES ($1, $2, $3, COALESCE($4::date, ${SP_DAY}), $5) RETURNING id`,
      [id, input.professionalId, input.quantity, input.givenOn ?? null, user.id],
    );
    await writeAudit(db, { actorUserId: user.id, action: 'vouchers.handed_out', target: id, details: { quantity: input.quantity } });
    return reply.status(201).send(await referralSummary(db, id).then((s) => ({ ...s, createdId: created[0]!.id })));
  });

  app.delete('/api/vouchers/:id', async (req) => {
    const user = requireScreen(req, 'clientes');
    const { id } = idParams.parse(req.params);
    const { rows } = await db.query<{ client_id: string }>('DELETE FROM voucher_handouts WHERE id = $1 RETURNING client_id', [id]);
    if (!rows[0]) throw notFound('Entrega de vouchers');
    await writeAudit(db, { actorUserId: user.id, action: 'vouchers.removed', target: rows[0].client_id });
    return referralSummary(db, rows[0].client_id);
  });

  app.get('/api/referrals', async (req) => {
    requireScreen(req, 'clientes');
    const { from, to } = period.parse(req.query);
    if (from > to) throw new AppError(400, 'validation', 'O início do período precisa ser antes do fim.');
    return referralReport(db, from, to);
  });
}

