import { z } from 'zod';

/**
 * Normaliza um telefone para E.164.
 * Números sem "+" (ou com +55) são tratados como brasileiros: DDD + número.
 * Celular antigo de 8 dígitos (começando com 6 a 9) ganha o 9.
 */
export function normalizePhone(raw: string): string | null {
  const trimmed = raw.trim();
  let digits = trimmed.replace(/\D/g, '');
  if (!digits) return null;

  if (trimmed.startsWith('+') && !digits.startsWith('55')) {
    return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  }
  if (digits.length >= 12 && digits.startsWith('55')) digits = digits.slice(2);
  // Prefixo de discagem interurbana: "032 99118-1088".
  if (digits.length > 10 && digits.startsWith('0')) digits = digits.replace(/^0+/, '');

  const ddd = digits.slice(0, 2);
  if (!/^[1-9]{2}$/.test(ddd)) return null;
  let number = digits.slice(2);
  if (number.length === 8 && /^[6-9]/.test(number)) number = `9${number}`;
  if (number.length === 9 && !number.startsWith('9')) return null;
  if (number.length !== 8 && number.length !== 9) return null;
  return `+55${ddd}${number}`;
}

export function formatPhone(e164: string): string {
  // Conversa de grupo guarda o identificador do grupo no lugar do telefone.
  if (e164.endsWith('@g.us')) return 'Grupo do WhatsApp';
  const m = /^\+55(\d{2})(\d{4,5})(\d{4})$/.exec(e164);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : e164;
}

export const normalizeCpf = (raw: string): string => raw.replace(/\D/g, '');

export function isValidCpf(digits: string): boolean {
  if (!/^\d{11}$/.test(digits) || /^(\d)\1{10}$/.test(digits)) return false;
  const check = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(digits[i]) * (len + 1 - i);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return check(9) === Number(digits[9]) && check(10) === Number(digits[10]);
}

/** Chave de busca: minúsculas, sem acento e com espaços simples. */
export function searchKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const nameField = z.string().trim().min(2, 'Informe o nome.').max(120, 'Nome muito longo.');

const phoneField = z.string().transform((value, ctx) => {
  const phone = normalizePhone(value);
  if (!phone) {
    ctx.addIssue({ code: 'custom', message: 'Telefone inválido.' });
    return z.NEVER;
  }
  return phone;
});

const cpfField = z
  .string()
  .nullish()
  .transform((value, ctx) => {
    if (!value || !value.trim()) return null;
    const cpf = normalizeCpf(value);
    if (!isValidCpf(cpf)) {
      ctx.addIssue({ code: 'custom', message: 'CPF inválido.' });
      return z.NEVER;
    }
    return cpf;
  });

/** Data real, entre 1900 e hoje, no formato YYYY-MM-DD. */
export function isValidBirthDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return false;
  return value >= '1900-01-01' && value <= new Date().toISOString().slice(0, 10);
}

const birthDateField = z
  .string('Informe a data de nascimento.')
  .min(1, 'Informe a data de nascimento.')
  .refine(isValidBirthDate, 'Data de nascimento inválida.');

/** De onde a cliente conheceu o studio. */
export const LEAD_SOURCES = ['Instagram', 'Indicação', 'Google', 'Passou na frente', 'Facebook', 'TikTok', 'WhatsApp', 'Outro'] as const;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

export const clientInputSchema = z.object({
  name: nameField,
  phone: phoneField,
  birthDate: birthDateField,
  cpf: cpfField,
  email: z
    .string()
    .trim()
    .max(120)
    .nullish()
    .transform((v) => v || null)
    .refine((v) => v === null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'E-mail inválido.'),
  city: optionalText(80),
  address: optionalText(200),
  /** Observação sobre a cliente (preferências, alergias que não são da ficha, etc.). */
  notes: optionalText(1000),
  leadSource: optionalText(40),
  /** Cor da cliente na agenda (uma das opções criadas pela equipe); null = sem cor. */
  colorId: z.uuid('Cor inválida.').nullish().transform((v) => v ?? null),
  /** Quem indicou (só vale com a segmentação "Indicação" ou "Voucher"). */
  referredById: z.uuid('Cliente que indicou inválida.').nullish().transform((v) => v ?? null),
});

/** Segmentações que pedem "quem indicou": Indicação e Voucher (com ou sem acento, qualquer caixa). */
export const isReferralSource = (source: string | null | undefined): boolean =>
  !!source && /^(indicacao|voucher)/.test(source.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim());
export type ClientInput = z.output<typeof clientInputSchema>;

export const clientPatchSchema = clientInputSchema
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nada para alterar.');
export type ClientPatch = z.output<typeof clientPatchSchema>;

export const IMPORT_MAX_ROWS = 5000;

export const importRowsSchema = z.object({
  rows: z
    .array(
      z.object({
        line: z.number().int().positive(),
        name: z.string(),
        phone: z.string(),
        cpf: z.string().optional(),
      }),
    )
    .min(1, 'A planilha não tem linhas.')
    .max(IMPORT_MAX_ROWS, 'Máximo de 5.000 linhas por importação.'),
});
export type ImportRows = z.infer<typeof importRowsSchema>;

export interface Client {
  id: string;
  name: string;
  phone: string;
  /** YYYY-MM-DD. Pode faltar em clientes importadas do WaSeller. */
  birthDate: string | null;
  cpf: string | null;
  email: string | null;
  city: string | null;
  address: string | null;
  notes: string | null;
  /** De onde conheceu o studio (Instagram, indicação…). */
  leadSource: string | null;
  /** Cor na agenda (ex.: azul "Cliente nova"). */
  color: ClientColor | null;
  /** Cliente que indicou esta (segmentação Indicação ou Voucher). */
  referredBy: { id: string; name: string } | null;
  anonymized: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Opção de cor que a equipe cria (nome + cor) e escolhe para cada cliente. */
/** Papel das cores automáticas: nova (ao cadastrar), studio (depois do 1º atendimento), aniversario (no dia, na agenda). */
export type ClientColorRole = 'nova' | 'studio' | 'aniversario';

export interface ClientColor {
  id: string;
  name: string;
  color: string;
  /** Cor automática (não pode ser apagada); null = cor criada pela equipe. */
  role: ClientColorRole | null;
}
export const clientColorSchema = z.object({
  name: z.string().trim().min(1, 'Dê um nome para a cor.').max(40, 'Nome muito longo.'),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Escolha uma cor.'),
});

/** Opção de origem (de onde conheceu o studio). */
export interface LeadSource {
  id: string;
  name: string;
}
export const leadSourceSchema = z.object({ name: z.string().trim().min(1, 'Escreva a segmentação.').max(40, 'Nome muito longo.') });

export interface ClientList {
  items: Client[];
  total: number;
}

// ---------- Indicações e vouchers ----------

export const voucherHandoutSchema = z.object({
  /** Profissional que entregou os vouchers (escolhida numa lista; pode ser outra pessoa que registra). */
  professionalId: z.uuid('Escolha quem entregou.').nullable(),
  quantity: z.number().int().min(1, 'Pelo menos 1 voucher.').max(100, 'No máximo 100 de uma vez.'),
  /** YYYY-MM-DD; sem data = hoje. */
  givenOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida.').optional(),
});
export type VoucherHandoutInput = z.infer<typeof voucherHandoutSchema>;

export interface VoucherHandout {
  id: string;
  quantity: number;
  givenOn: string;
  professional: { id: string; name: string } | null;
}

/** Quadro da ficha: vouchers entregues a ela e as clientes que ela indicou. */
export interface ReferralSummary {
  vouchers: number;
  /** Indicadas cadastradas (com ela como "quem indicou"). */
  registered: number;
  /** Indicadas que já foram atendidas pelo menos uma vez. */
  came: number;
  handouts: VoucherHandout[];
  referred: { id: string; name: string; leadSource: string | null; createdAt: string; firstVisit: string | null }[];
}

/** Aba Indicações: ranking das clientes que indicam e vouchers por profissional, num período. */
export interface ReferralReport {
  from: string;
  to: string;
  totals: { vouchers: number; registered: number; came: number };
  ranking: { client: { id: string; name: string; phone: string }; vouchers: number; registered: number; came: number }[];
  byProfessional: { professional: { id: string; name: string } | null; vouchers: number }[];
}

/** Listas prontas, como no MinhaAgenda: quem está na hora de voltar, quem sumiu e quem faz aniversário. */
export const CLIENT_SEGMENTS = ['retornos', 'sumidas', 'aniversariantes'] as const;
export type ClientSegment = (typeof CLIENT_SEGMENTS)[number];

export interface SegmentItem {
  client: Client;
  /** Última visita (atendimento concluído), YYYY-MM-DD. */
  lastVisit: string | null;
  /** Retornos: serviço e data sugerida para voltar (YYYY-MM-DD). */
  service?: string;
  dueDate?: string;
}

export interface ImportPreview {
  toCreate: number;
  toMerge: number;
  duplicatesInFile: number;
  invalid: { line: number; reason: string }[];
}
