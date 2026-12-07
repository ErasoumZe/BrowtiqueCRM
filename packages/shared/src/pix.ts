import { z } from 'zod';
import { isValidCpf } from './clients';

/**
 * Pix "copia e cola" (BR Code estático, padrão EMV do Banco Central).
 * Não precisa de banco nem de conta de pagamento: qualquer app de banco lê o código e paga
 * direto na chave do studio. A confirmação é manual (o Pix comum não avisa o sistema).
 */

export const PIX_KEY_TYPES = ['cpf', 'cnpj', 'telefone', 'email', 'aleatoria'] as const;
export type PixKeyType = (typeof PIX_KEY_TYPES)[number];

export const PIX_KEY_LABELS: Record<PixKeyType, string> = {
  cpf: 'CPF',
  cnpj: 'CNPJ',
  telefone: 'Celular',
  email: 'E-mail',
  aleatoria: 'Chave aleatória',
};

const onlyDigits = (s: string) => s.replace(/\D/g, '');

function isValidCnpj(d: string): boolean {
  if (!/^\d{14}$/.test(d) || /^(\d)\1{13}$/.test(d)) return false;
  const calc = (len: number) => {
    const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce((acc, w, i) => acc + Number(d[i]) * w, 0);
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
}

/** Chave no formato que vai dentro do código (ou null se inválida). */
export function normalizePixKey(type: PixKeyType, raw: string): string | null {
  const value = raw.trim();
  switch (type) {
    case 'cpf': {
      const d = onlyDigits(value);
      return isValidCpf(d) ? d : null;
    }
    case 'cnpj': {
      const d = onlyDigits(value);
      return isValidCnpj(d) ? d : null;
    }
    case 'telefone': {
      let d = onlyDigits(value);
      if (d.length === 10 || d.length === 11) d = `55${d}`;
      return /^55\d{10,11}$/.test(d) ? `+${d}` : null;
    }
    case 'email': {
      const e = value.toLowerCase();
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 77 ? e : null;
    }
    case 'aleatoria': {
      const k = value.toLowerCase();
      return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(k) ? k : null;
    }
  }
}

/** Texto sem acento, só caracteres aceitos no código, cortado no tamanho máximo. */
function plain(text: string, max: number): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[^A-Za-z0-9 .\-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
    .trim();
}

/** CRC16-CCITT (polinômio 0x1021, início 0xFFFF), exigido no fim do BR Code. */
export function crc16(payload: string): string {
  let crc = 0xffff;
  for (const byte of new TextEncoder().encode(payload)) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

const field = (id: string, value: string) => `${id}${String(new TextEncoder().encode(value).length).padStart(2, '0')}${value}`;

export interface BrCodeInput {
  /** Chave já normalizada (ver normalizePixKey). */
  key: string;
  receiverName: string;
  city: string;
  amountCents: number;
  /** Identificador da cobrança (até 25 letras/números). */
  txid: string;
}

export function pixBrCode(i: BrCodeInput): string {
  const account = field('00', 'br.gov.bcb.pix') + field('01', i.key);
  const txid = i.txid.replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***';
  const body =
    field('00', '01') +
    field('26', account) +
    field('52', '0000') +
    field('53', '986') +
    field('54', (i.amountCents / 100).toFixed(2)) +
    field('58', 'BR') +
    field('59', plain(i.receiverName, 25) || 'RECEBEDOR') +
    field('60', plain(i.city, 15) || 'BRASIL') +
    field('62', field('05', txid)) +
    '6304';
  return body + crc16(body);
}

// ---------- Configuração e cobranças ----------

export const pixSettingsSchema = z
  .object({
    keyType: z.enum(PIX_KEY_TYPES),
    key: z.string().trim().min(1, 'Informe a chave Pix.'),
    receiverName: z.string().trim().min(2, 'Informe o nome do recebedor.').max(60),
    city: z.string().trim().min(2, 'Informe a cidade.').max(40),
    /** Mandar "Pagamento confirmado" para a cliente quando marcar como recebido. */
    sendConfirmation: z.boolean().default(true),
  })
  .transform((v, ctx) => {
    const key = normalizePixKey(v.keyType, v.key);
    if (!key) {
      ctx.addIssue({ code: 'custom', path: ['key'], message: `${PIX_KEY_LABELS[v.keyType]} inválido para chave Pix.` });
      return z.NEVER;
    }
    return { ...v, key };
  });
export type PixSettingsInput = z.infer<typeof pixSettingsSchema>;

export interface PixSettings {
  keyType: PixKeyType;
  key: string;
  receiverName: string;
  city: string;
  sendConfirmation: boolean;
}

export const CHARGE_STATUSES = ['pendente', 'paga', 'cancelada'] as const;
export type ChargeStatus = (typeof CHARGE_STATUSES)[number];

export const chargeCreateSchema = z.object({
  amountCents: z.number().int().min(100, 'Valor mínimo de R$ 1,00.').max(10_000_000, 'Valor alto demais.'),
  description: z.string().trim().min(2, 'Descreva a cobrança (ex.: Design de sobrancelha).').max(80),
  appointmentId: z.uuid().nullable().optional(),
});
export type ChargeCreate = z.infer<typeof chargeCreateSchema>;

export interface Charge {
  id: string;
  conversationId: string | null;
  phone: string;
  appointmentId: string | null;
  description: string;
  amountCents: number;
  status: ChargeStatus;
  brCode: string;
  createdBy: { id: string; name: string } | null;
  createdAt: string;
  paidAt: string | null;
  paidBy: { id: string; name: string } | null;
}

/** Opções para montar a cobrança dentro da conversa. */
export interface ChargeOptions {
  pixConfigured: boolean;
  appointments: { id: string; date: string; start: string; service: string; professional: string; priceCents: number; paidCents: number }[];
  services: { id: string; name: string; priceCents: number }[];
}
