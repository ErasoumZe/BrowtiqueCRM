import { randomBytes } from 'node:crypto';
import {
  formatCents,
  pixBrCode,
  renderTemplate,
  todaySp,
  type Charge,
  type ChargeCreate,
  type ChargeOptions,
  type ChargeStatus,
  type PixSettings,
  type PixSettingsInput,
} from '@browtique/shared';
import QRCode from 'qrcode';
import type { Ctx } from '../../context';
import type { Db } from '../../db/db';
import { AppError } from '../../http/errors';
import { writeAudit } from '../audit/audit.repo';
import { recordPayment } from '../finance/finance.service';
import { onPaymentRecorded } from '../funnel/funnel.service';
import { findAppointment, listClientAppointments } from '../schedule/schedule.repo';
import { storeFile } from '../whatsapp/media';
import { getConversation, sendMessage, sendStoredMedia } from '../whatsapp/whatsapp.service';

const PIX_KEY = 'pix';

// ---------- Configuração ----------

export async function getPixSettings(db: Db): Promise<PixSettings | null> {
  const { rows } = await db.query<{ value: PixSettings }>('SELECT value FROM settings WHERE key = $1', [PIX_KEY]);
  return rows[0]?.value ?? null;
}

export async function savePixSettings(db: Db, actorId: string, input: PixSettingsInput): Promise<PixSettings> {
  const value: PixSettings = {
    keyType: input.keyType,
    key: input.key,
    receiverName: input.receiverName,
    city: input.city,
    sendConfirmation: input.sendConfirmation,
  };
  await db.query(
    `INSERT INTO settings (key, value, updated_by, updated_at) VALUES ($1, $2::jsonb, $3, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [PIX_KEY, JSON.stringify(value), actorId],
  );
  await writeAudit(db, { actorUserId: actorId, action: 'settings.pix_updated', details: { keyType: value.keyType } });
  return value;
}

// ---------- Cobranças ----------

interface ChargeRow {
  id: string;
  conversation_id: string | null;
  phone: string;
  appointment_id: string | null;
  description: string;
  amount_cents: number;
  status: ChargeStatus;
  br_code: string;
  created_at: Date;
  paid_at: Date | null;
  created_id: string | null;
  created_name: string | null;
  paid_id: string | null;
  paid_name: string | null;
}

const CHARGE_SELECT = `
  SELECT ch.id, ch.conversation_id, ch.phone, ch.appointment_id, ch.description, ch.amount_cents, ch.status, ch.br_code,
         ch.created_at, ch.paid_at, cu.id AS created_id, cu.name AS created_name, pu.id AS paid_id, pu.name AS paid_name
    FROM charges ch
    LEFT JOIN users cu ON cu.id = ch.created_by
    LEFT JOIN users pu ON pu.id = ch.paid_by`;

const toCharge = (r: ChargeRow): Charge => ({
  id: r.id,
  conversationId: r.conversation_id,
  phone: r.phone,
  appointmentId: r.appointment_id,
  description: r.description,
  amountCents: r.amount_cents,
  status: r.status,
  brCode: r.br_code,
  createdBy: r.created_id ? { id: r.created_id, name: r.created_name ?? '' } : null,
  createdAt: new Date(r.created_at).toISOString(),
  paidAt: r.paid_at ? new Date(r.paid_at).toISOString() : null,
  paidBy: r.paid_id ? { id: r.paid_id, name: r.paid_name ?? '' } : null,
});

export async function getCharge(db: Db, id: string): Promise<Charge> {
  const { rows } = await db.query<ChargeRow>(`${CHARGE_SELECT} WHERE ch.id = $1`, [id]);
  if (!rows[0]) throw new AppError(404, 'not_found', 'Cobrança não encontrada.');
  return toCharge(rows[0]);
}

export async function listConversationCharges(db: Db, conversationId: string): Promise<Charge[]> {
  const { rows } = await db.query<ChargeRow>(`${CHARGE_SELECT} WHERE ch.conversation_id = $1 ORDER BY ch.created_at DESC LIMIT 50`, [
    conversationId,
  ]);
  return rows.map(toCharge);
}

export async function listPendingCharges(db: Db): Promise<Charge[]> {
  const { rows } = await db.query<ChargeRow>(`${CHARGE_SELECT} WHERE ch.status = 'pendente' ORDER BY ch.created_at DESC LIMIT 200`);
  return rows.map(toCharge);
}

async function clientByPhone(db: Db, phone: string) {
  const { rows } = await db.query<{ id: string; name: string }>(
    'SELECT id, name FROM clients WHERE phone = $1 AND anonymized_at IS NULL',
    [phone],
  );
  return rows[0] ?? null;
}

/** O que dá para cobrar nesta conversa: atendimentos da cliente ainda não pagos e os serviços. */
export async function chargeOptions(db: Db, conversationId: string): Promise<ChargeOptions> {
  const conversation = await getConversation(db, conversationId);
  const client = await clientByPhone(db, conversation.phone);
  const appointments = client
    ? (await listClientAppointments(db, client.id))
        .filter((a) => a.status !== 'cancelado' && a.paidCents < a.priceCents)
        .slice(0, 10)
        .map((a) => ({
          id: a.id,
          date: a.date,
          start: a.start,
          service: a.service.name,
          professional: a.professional.name,
          priceCents: a.priceCents,
          paidCents: a.paidCents,
        }))
    : [];
  const services = await db.query<{ id: string; name: string; price_cents: number }>(
    'SELECT id, name, price_cents FROM services WHERE active ORDER BY name',
  );
  return {
    pixConfigured: Boolean(await getPixSettings(db)),
    appointments,
    services: services.rows.map((s) => ({ id: s.id, name: s.name, priceCents: s.price_cents })),
  };
}

const brDate = (iso: string) => iso.split('-').reverse().slice(0, 2).join('/');

/**
 * Cria a cobrança e manda para a cliente: a imagem do QR Code com a explicação e,
 * em seguida, só o código "copia e cola" (fica fácil de copiar no celular).
 */
export async function createCharge(ctx: Ctx, userId: string | null, conversationId: string, input: ChargeCreate): Promise<Charge> {
  const { db, storage } = ctx;
  const settings = await getPixSettings(db);
  if (!settings) throw new AppError(400, 'pix_not_configured', 'Cadastre a chave Pix do studio antes (Caixa › Chave Pix).');
  const conversation = await getConversation(db, conversationId);

  let when = '';
  if (input.appointmentId) {
    const appointment = await findAppointment(db, input.appointmentId);
    if (!appointment || appointment.client.phone !== conversation.phone) {
      throw new AppError(400, 'validation', 'Este atendimento não é desta cliente.');
    }
    when = ` (${brDate(appointment.date)} às ${appointment.start})`;
  }

  const txid = `BTQ${randomBytes(8).toString('hex').toUpperCase()}`;
  const brCode = pixBrCode({ key: settings.key, receiverName: settings.receiverName, city: settings.city, amountCents: input.amountCents, txid });
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO charges (conversation_id, phone, appointment_id, description, amount_cents, txid, br_code, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [conversationId, conversation.phone, input.appointmentId ?? null, input.description, input.amountCents, txid, brCode, userId],
  );
  const id = rows[0]!.id;
  await writeAudit(db, { actorUserId: userId, action: 'charge.created', target: id, details: { amountCents: input.amountCents } });

  const nome = conversation.client?.name ?? conversation.contactName;
  const caption = renderTemplate(
    `Olá, #primeiroNome! 💳 Segue o Pix para *${input.description}*${when}.\n\n` +
      `Valor: *${formatCents(input.amountCents)}*\nFavorecido: ${settings.receiverName}\n\n` +
      `No app do banco, escolha *Pix › Pix Copia e Cola* e cole o código da próxima mensagem 👇 (ou leia este QR Code).`,
    { nome, atendente: null },
  );
  const png = await QRCode.toBuffer(brCode, { type: 'png', margin: 2, width: 640, errorCorrectionLevel: 'M' });
  const file = await storeFile(storage, `whatsapp/msg/${conversationId}`, png, 'image/png', 'pix.png');
  await sendStoredMedia(ctx, userId, conversation, { ...file, caption });
  await sendMessage(ctx, userId, conversationId, brCode);
  ctx.events.emit({ type: 'conversation', conversationId });
  return getCharge(db, id);
}

/** Dinheiro caiu: lança no caixa (Pix), move o cartão do funil e avisa a cliente. */
export async function markChargePaid(ctx: Ctx, userId: string, chargeId: string): Promise<Charge> {
  const { db } = ctx;
  const charge = await getCharge(db, chargeId);
  if (charge.status !== 'pendente') throw new AppError(400, 'validation', 'Esta cobrança não está mais pendente.');

  // Tudo numa transação: "pega" a cobrança primeiro, então dois cliques ao mesmo tempo não lançam duas vezes.
  await db.transaction(async (tx) => {
    const claimed = await tx.query<{ id: string }>(
      `UPDATE charges SET status = 'paga', paid_at = now(), paid_by = $2 WHERE id = $1 AND status = 'pendente' RETURNING id`,
      [chargeId, userId],
    );
    if (!claimed.rows[0]) throw new AppError(409, 'conflict', 'Outra pessoa já marcou esta cobrança.');

    let appointmentId: string | undefined;
    if (charge.appointmentId) {
      const appointment = await findAppointment(tx, charge.appointmentId);
      if (appointment && appointment.status !== 'cancelado') appointmentId = appointment.id;
    }
    const payment = await recordPayment(tx, userId, {
      appointmentId,
      amountCents: charge.amountCents,
      method: 'pix',
      date: todaySp(),
      description: `Pix pelo WhatsApp: ${charge.description}`,
    });
    // Pagamento sem atendimento ligado não move o funil sozinho: move pelo telefone.
    if (!appointmentId) {
      const client = await clientByPhone(tx, charge.phone);
      await onPaymentRecorded(tx, userId, charge.phone, client?.name ?? '');
    }
    await tx.query('UPDATE charges SET payment_id = $2 WHERE id = $1', [chargeId, payment.id]);
    await writeAudit(tx, { actorUserId: userId, action: 'charge.paid', target: chargeId, details: { paymentId: payment.id } });
  });

  const settings = await getPixSettings(db);
  if (settings?.sendConfirmation && charge.conversationId) {
    const conversation = await getConversation(db, charge.conversationId);
    const text = renderTemplate(
      `Pagamento confirmado ✅\nRecebemos ${formatCents(charge.amountCents)} referente a *${charge.description}*. Obrigada, #primeiroNome! 💕`,
      { nome: conversation.client?.name ?? conversation.contactName, atendente: null },
    );
    await sendMessage(ctx, userId, charge.conversationId, text);
  }
  if (charge.conversationId) ctx.events.emit({ type: 'conversation', conversationId: charge.conversationId });
  return getCharge(db, chargeId);
}

export async function cancelCharge(ctx: Ctx, userId: string, chargeId: string): Promise<Charge> {
  const charge = await getCharge(ctx.db, chargeId);
  if (charge.status !== 'pendente') throw new AppError(400, 'validation', 'Só dá para cancelar cobrança pendente.');
  await ctx.db.query(`UPDATE charges SET status = 'cancelada' WHERE id = $1`, [chargeId]);
  await writeAudit(ctx.db, { actorUserId: userId, action: 'charge.cancelled', target: chargeId });
  if (charge.conversationId) ctx.events.emit({ type: 'conversation', conversationId: charge.conversationId });
  return getCharge(ctx.db, chargeId);
}
