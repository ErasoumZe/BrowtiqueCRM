import { z } from 'zod';
import { recurrenceSchema } from './recurrence';
import { clientInputSchema } from './clients';

export const TIME_ZONE = 'America/Sao_Paulo';

export const WEEKDAY_LABELS = [
  'Domingo',
  'Segunda',
  'Terça',
  'Quarta',
  'Quinta',
  'Sexta',
  'Sábado',
] as const;

const partsFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function localParts(ms: number) {
  const p: Record<string, string> = {};
  for (const part of partsFormat.formatToParts(new Date(ms))) p[part.type] = part.value;
  return p as Record<'year' | 'month' | 'day' | 'hour' | 'minute' | 'second', string>;
}

/** O horário de parede de São Paulo naquele instante, lido como se fosse UTC. */
function localAsUtc(ms: number): number {
  const p = localParts(ms);
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
}

export function weekdayOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10);
}

export const toMinutes = (time: string): number => {
  const [h, m] = time.split(':').map(Number);
  return h! * 60 + m!;
};

export const fromMinutes = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** Data e hora de São Paulo → instante UTC. Não supõe offset fixo. */
export function spToUtc(date: string, time: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const guess = Date.UTC(y!, m! - 1, d!, h!, mi!);
  let utc = guess - (localAsUtc(guess) - guess);
  const recheck = localAsUtc(utc) - utc;
  if (guess - recheck !== utc) utc = guess - recheck;
  return new Date(utc);
}

export function utcToSp(input: Date | string): { date: string; time: string; weekday: number } {
  const p = localParts(new Date(input).getTime());
  const date = `${p.year}-${p.month}-${p.day}`;
  return { date, time: `${p.hour}:${p.minute}`, weekday: weekdayOf(date) };
}

/** Hoje em São Paulo, no formato YYYY-MM-DD. */
export const todaySp = (): string => utcToSp(new Date()).date;

export function parsePriceToCents(raw: string): number | null {
  let s = raw.replace(/R\$/gi, '').replace(/\s/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

const priceFormat = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const formatPrice = (cents: number): string => priceFormat.format(cents / 100);

const dateField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida.');
const timeField = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora inválida.');
const endAfterStart = { message: 'O fim precisa ser depois do início.', path: ['end'] };
const notEmpty = (v: object) => Object.values(v).some((x) => x !== undefined);

const durationMin = z
  .number()
  .int()
  .min(5, 'Duração entre 5 e 600 minutos.')
  .max(600, 'Duração entre 5 e 600 minutos.');
const priceCents = z.number().int().min(0, 'Preço inválido.');
/** Valor no cartão, quando é diferente do dinheiro/Pix (ex.: R$ 50 no dinheiro, R$ 52 no cartão). */
const cardPriceCents = z.number().int().min(1, 'Valor no cartão inválido.').nullable();
/** Comissão da profissional sobre o valor recebido, em %. */
export const DEFAULT_COMMISSION_PCT = 50;
const commissionPct = z.number().int().min(0, 'Comissão entre 0 e 100%.').max(100, 'Comissão entre 0 e 100%.');
const serviceName = z.string().trim().min(2, 'Informe o nome do serviço.').max(80);

/** Retorno sugerido do serviço, em dias (ex.: design a cada 20 dias); null = sem retorno. */
const returnDays = z.number().int().min(1, 'Retorno de pelo menos 1 dia.').max(730, 'Retorno de no máximo 730 dias.').nullable();

export const serviceSchema = z.object({
  name: serviceName,
  durationMin,
  priceCents,
  cardPriceCents: cardPriceCents.optional(),
  commissionPct: commissionPct.optional(),
  active: z.boolean().optional(),
  returnDays: returnDays.optional(),
});
export type ServiceInput = z.infer<typeof serviceSchema>;

export const servicePatchSchema = z
  .object({
    name: serviceName.optional(),
    durationMin: durationMin.optional(),
    priceCents: priceCents.optional(),
    cardPriceCents: cardPriceCents.optional(),
    commissionPct: commissionPct.optional(),
    active: z.boolean().optional(),
    returnDays: returnDays.optional(),
  })
  .refine(notEmpty, 'Nada para alterar.');
export type ServicePatch = z.infer<typeof servicePatchSchema>;

const professionalName = z.string().trim().min(2, 'Informe o nome.').max(80);
const serviceIds = z.array(z.uuid('Serviço inválido.')).max(100);

export const professionalSchema = z.object({
  name: professionalName,
  serviceIds,
  earnsCommission: z.boolean().optional(),
  active: z.boolean().optional(),
});
export type ProfessionalInput = z.infer<typeof professionalSchema>;

export const professionalPatchSchema = z
  .object({
    name: professionalName.optional(),
    serviceIds: serviceIds.optional(),
    earnsCommission: z.boolean().optional(),
    active: z.boolean().optional(),
    /** Login de acesso da profissional (só a admin muda); null desfaz o vínculo. */
    userId: z.uuid('Login inválido.').nullable().optional(),
  })
  .refine(notEmpty, 'Nada para alterar.');
export type ProfessionalPatch = z.infer<typeof professionalPatchSchema>;

export const weeklyHoursSchema = z
  .array(
    z
      .object({ weekday: z.number().int().min(0).max(6), start: timeField, end: timeField })
      .refine((v) => toMinutes(v.end) > toMinutes(v.start), endAfterStart),
  )
  .max(7)
  .refine(
    (rows) => new Set(rows.map((r) => r.weekday)).size === rows.length,
    'Cada dia aparece uma vez só.',
  );
export type WeeklyHours = z.infer<typeof weeklyHoursSchema>[number];

export const blockSchema = z
  .object({
    /** Vazio com "todas" ligado: bloqueia todas as profissionais. */
    professionalId: z.uuid('Profissional inválida.').nullable().default(null),
    allProfessionals: z.boolean().default(false),
    date: dateField,
    start: timeField,
    end: timeField,
    reason: z.string().trim().max(120).default(''),
    /** Repetir todo dia em que o studio abre até esta data (ex.: "Limpeza do Studio"). */
    repeatUntil: dateField.nullable().default(null),
    /** Repetição estilo iPhone (pula os dias em que o studio está fechado). */
    repeat: recurrenceSchema.nullable().default(null),
  })
  .refine((v) => toMinutes(v.end) > toMinutes(v.start), endAfterStart)
  .refine((v) => v.allProfessionals || Boolean(v.professionalId), { message: 'Escolha a profissional.', path: ['professionalId'] })
  .refine((v) => !v.repeatUntil || v.repeatUntil >= v.date, { message: 'A data final precisa ser depois do início.', path: ['repeatUntil'] });
export type BlockInput = z.infer<typeof blockSchema>;

export const APPOINTMENT_STATUSES = [
  'agendado',
  'confirmado',
  'atendido',
  'faltou',
  'cancelado',
] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export const STATUS_LABELS: Record<AppointmentStatus, string> = {
  agendado: 'Agendado',
  confirmado: 'Confirmado',
  atendido: 'Atendido',
  faltou: 'Faltou',
  cancelado: 'Cancelado',
};

/** Quem mudou a situação: alguém da equipe, a própria cliente (pelo WhatsApp) ou o sistema (robô, integração). */
export type StatusSource = 'equipe' | 'cliente' | 'sistema';

export interface StatusChange {
  status: AppointmentStatus;
  source: StatusSource;
  /** Nome de quem mudou, quando foi alguém da equipe. */
  by: string | null;
  /** Data e hora (ISO). */
  at: string;
}

export const appointmentCreateSchema = z
  .object({
    clientId: z.uuid('Cliente inválida.').optional(),
    newClient: clientInputSchema.pick({ name: true, phone: true, birthDate: true, leadSource: true, colorId: true, referredById: true }).optional(),
    professionalId: z.uuid('Escolha a profissional.'),
    serviceId: z.uuid('Escolha o serviço.'),
    date: dateField,
    time: timeField,
    endTime: timeField.optional(),
    /** Repetir o horário (ex.: design toda 3ª semana): cria um horário em cada data. */
    repeat: recurrenceSchema.nullable().optional(),
    /** Mais serviços na mesma visita: cada um entra logo depois do anterior, com a mesma profissional. */
    extraServices: z
      .array(z.object({ serviceId: z.uuid('Escolha o serviço.'), durationMin: z.number().int().min(5).max(600).optional() }))
      .max(5, 'No máximo 6 serviços por visita.')
      .optional(),
    /** Produtos que ela vai levar (a venda e a baixa no estoque saem ao registrar a venda no horário). */
    products: z
      .array(z.object({ productId: z.uuid('Produto inválido.'), quantity: z.number().int().min(1).max(99) }))
      .max(20)
      .optional(),
    /** Observação para quem vai atender (alergia, preferência…). */
    notes: z.string().trim().max(1000).optional(),
  })
  .refine((v) => Boolean(v.clientId || v.newClient), 'Escolha a cliente.');
export type AppointmentCreate = z.infer<typeof appointmentCreateSchema>;

export const appointmentPatchSchema = z
  .object({
    /** Trocar a cliente do horário (marcou na cliente errada). */
    clientId: z.uuid('Cliente inválida.').optional(),
    professionalId: z.uuid('Escolha a profissional.').optional(),
    serviceId: z.uuid('Escolha o serviço.').optional(),
    date: dateField.optional(),
    time: timeField.optional(),
    endTime: timeField.optional(),
    status: z.enum(APPOINTMENT_STATUSES).optional(),
    /** Observação do horário. */
    notes: z.string().trim().max(1000).optional(),
    /** Desconto no valor do serviço, em %. */
    discountPct: z.number().int().min(0, "Desconto entre 0 e 100%.").max(100, "Desconto entre 0 e 100%.").optional(),
  })
  .refine(notEmpty, 'Nada para alterar.');
export type AppointmentPatch = z.infer<typeof appointmentPatchSchema>;

export interface Service {
  id: string;
  name: string;
  durationMin: number;
  priceCents: number;
  /** Valor no cartão; `null` = o mesmo do dinheiro. */
  cardPriceCents: number | null;
  commissionPct: number;
  active: boolean;
  /** Retorno sugerido em dias; null = o serviço não entra na lista de retornos. */
  returnDays: number | null;
}

export interface Professional {
  id: string;
  name: string;
  active: boolean;
  earnsCommission: boolean;
  serviceIds: string[];
  /** Foto da profissional (aparece na agenda); null = mostra as iniciais. */
  photoUrl: string | null;
  /** Login de acesso ligado a esta profissional (a agenda e o início abrem nela). */
  userId: string | null;
}

export interface HoursView {
  studio: WeeklyHours[];
  professionals: Record<string, WeeklyHours[]>;
}

export interface Block {
  id: string;
  professionalId: string;
  date: string;
  start: string;
  end: string;
  reason: string;
  /** Bloqueio que se repete: os dias da série têm o mesmo id. */
  seriesId: string | null;
}

export interface Appointment {
  id: string;
  /** color = cor da cliente na agenda (null = sem cor escolhida). */
  /** color já vem amarela (Aniversariante) quando o horário cai no aniversário dela; birthday diz isso. */
  client: { id: string; name: string; phone: string; color: string | null; leadSource: string | null; birthday: boolean };
  /** Produtos que ela vai levar; sold = a venda já foi registrada (saiu do estoque). */
  products: { id: string; productId: string; name: string; quantity: number; priceCents: number; sold: boolean }[];
  professional: { id: string; name: string };
  service: { id: string; name: string };
  date: string;
  start: string;
  end: string;
  status: AppointmentStatus;
  /** Observação do horário. */
  notes: string;
  /** Valor do atendimento (preço do serviço menos o desconto) e total já recebido, em centavos. */
  priceCents: number;
  /** Preço cheio do serviço e desconto aplicado (%). */
  fullPriceCents: number;
  discountPct: number;
  paidCents: number;
  /** Valor no cartão do serviço; `null` = o mesmo. */
  cardPriceCents: number | null;
  /** Série do horário que se repete; null = horário avulso. */
  seriesId: string | null;
  /** Visita com mais de um serviço (aparece como um bloco só na agenda); null = serviço único. */
  visitId: string | null;
}

/** Resposta ao marcar com repetição: o primeiro horário e o resumo da série. */
export interface BookedAppointment extends Appointment {
  series?: { created: number; skipped: { date: string; reason: string }[] };
}

/**
 * Horário em que dá para marcar, além do expediente: a profissional pode chegar mais cedo ou sair mais tarde.
 * O expediente continua valendo para os horários que o robô oferece e para a ocupação.
 */
export const BOOKING_HOURS = { start: '07:00', end: '20:00' } as const;
