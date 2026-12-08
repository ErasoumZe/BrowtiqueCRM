import {
  cardMachineSchema,
  feeOf,
  rateFor,
  type CardBrand,
  type CardMachine,
  type CardMachineInput,
  type CardProvider,
  type CardRates,
  type PaymentMethod,
} from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../context';
import type { Db } from '../../db/db';
import { AppError, forbidden, notFound } from '../../http/errors';
import { writeAudit } from '../audit/audit.repo';
import { requireAdmin, requireAuth } from '../auth/guards';

interface MachineRow {
  id: string;
  name: string;
  provider: CardProvider;
  active: boolean;
  is_default: boolean;
  max_installments: number;
  same_for_all_brands: boolean;
  rates: CardRates | string;
}

const toMachine = (r: MachineRow): CardMachine => ({
  id: r.id,
  name: r.name,
  provider: r.provider,
  active: r.active,
  isDefault: r.is_default,
  maxInstallments: r.max_installments,
  sameForAllBrands: r.same_for_all_brands,
  rates: typeof r.rates === 'string' ? (JSON.parse(r.rates) as CardRates) : r.rates,
});

const COLUMNS = 'id, name, provider, active, is_default, max_installments, same_for_all_brands, rates';

export async function listMachines(db: Db): Promise<CardMachine[]> {
  const { rows } = await db.query<MachineRow>(
    `SELECT ${COLUMNS} FROM card_machines ORDER BY is_default DESC, active DESC, created_at`,
  );
  return rows.map(toMachine);
}

export async function findMachine(db: Db, id: string): Promise<CardMachine | null> {
  const { rows } = await db.query<MachineRow>(`SELECT ${COLUMNS} FROM card_machines WHERE id = $1`, [id]);
  return rows[0] ? toMachine(rows[0]) : null;
}

/** Só uma maquininha é a principal; a primeira cadastrada já nasce principal. */
async function settleDefault(db: Db, id: string, wantsDefault: boolean) {
  if (wantsDefault) {
    await db.query('UPDATE card_machines SET is_default = (id = $1)', [id]);
    return;
  }
  const { rows } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM card_machines WHERE is_default AND active');
  if (rows[0]!.n === 0) {
    await db.query(
      `UPDATE card_machines SET is_default = (id = (SELECT id FROM card_machines WHERE active ORDER BY created_at LIMIT 1))`,
    );
  }
}

export async function saveMachine(db: Db, actorId: string, input: CardMachineInput, id?: string): Promise<CardMachine> {
  return db.transaction(async (tx) => {
    const params = [
      input.name,
      input.provider,
      input.active,
      input.isDefault && input.active,
      input.maxInstallments,
      input.sameForAllBrands,
      JSON.stringify(input.rates),
    ];
    let machineId = id;
    if (id) {
      const { rows } = await tx.query<{ id: string }>(
        `UPDATE card_machines SET name = $2, provider = $3, active = $4, is_default = $5, max_installments = $6,
                same_for_all_brands = $7, rates = $8::jsonb
          WHERE id = $1 RETURNING id`,
        [id, ...params],
      );
      if (!rows[0]) throw notFound('Maquininha');
    } else {
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO card_machines (name, provider, active, is_default, max_installments, same_for_all_brands, rates)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb) RETURNING id`,
        params,
      );
      machineId = rows[0]!.id;
    }
    await settleDefault(tx, machineId!, input.isDefault && input.active);
    await writeAudit(tx, {
      actorUserId: actorId,
      action: id ? 'card_machine.updated' : 'card_machine.created',
      target: machineId!,
      details: { name: input.name, provider: input.provider },
    });
    return (await findMachine(tx, machineId!))!;
  });
}

export async function removeMachine(db: Db, actorId: string, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const { rows } = await tx.query<{ name: string }>('DELETE FROM card_machines WHERE id = $1 RETURNING name', [id]);
    if (!rows[0]) throw notFound('Maquininha');
    await settleDefault(tx, id, false);
    await writeAudit(tx, { actorUserId: actorId, action: 'card_machine.deleted', target: id, details: { name: rows[0].name } });
  });
}

/** Taxa de um recebimento na maquininha (guardada no pagamento; mudar a taxa depois não muda o passado). */
export async function machineFee(
  db: Db,
  input: { machineId?: string | null; method: PaymentMethod; amountCents: number; cardBrand?: CardBrand | null; installments?: number | null },
): Promise<{ machineId: string | null; machineName: string | null; cardBrand: CardBrand | null; installments: number | null; feeCents: number }> {
  const none = { machineId: null, machineName: null, cardBrand: null, installments: null, feeCents: 0 };
  if (!input.machineId) return none;
  if (input.method === 'dinheiro') throw new AppError(400, 'validation', 'Dinheiro não passa na maquininha.');
  const machine = await findMachine(db, input.machineId);
  if (!machine) throw notFound('Maquininha');
  const installments = input.method === 'credito' ? (input.installments ?? 1) : null;
  if (installments && installments > machine.maxInstallments) {
    throw new AppError(400, 'validation', `A ${machine.name} parcela em até ${machine.maxInstallments}x.`);
  }
  const cardBrand = input.method === 'pix' ? null : (input.cardBrand ?? null);
  const rate = rateFor(machine, input.method, cardBrand ?? 'visa', installments ?? 1);
  return {
    machineId: machine.id,
    machineName: machine.name,
    cardBrand,
    installments,
    feeCents: rate ? feeOf(input.amountCents, rate) : 0,
  };
}

const idParams = z.object({ id: z.uuid('Maquininha inválida.') });

export function registerCardMachineRoutes(app: FastifyInstance, { db }: Ctx): void {
  // Quem registra recebimentos (Caixa) escolhe a maquininha; só a administradora cadastra e muda taxas.
  app.get('/api/card-machines', async (req) => {
    const user = requireAuth(req);
    if (user.role !== 'admin' && !user.screens.includes('financeiro')) throw forbidden();
    return listMachines(db);
  });
  app.post('/api/card-machines', async (req, reply) => {
    const admin = requireAdmin(req);
    return reply.status(201).send(await saveMachine(db, admin.id, cardMachineSchema.parse(req.body)));
  });
  app.put('/api/card-machines/:id', async (req) => {
    const admin = requireAdmin(req);
    return saveMachine(db, admin.id, cardMachineSchema.parse(req.body), idParams.parse(req.params).id);
  });
  app.delete('/api/card-machines/:id', async (req) => {
    const admin = requireAdmin(req);
    await removeMachine(db, admin.id, idParams.parse(req.params).id);
    return { ok: true };
  });
}
