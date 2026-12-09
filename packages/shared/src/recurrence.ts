import { z } from 'zod';

/**
 * Repetição no estilo do Calendário do iPhone/Mac: "Todos os dias", "Todas as semanas",
 * "A cada 2 semanas", "Todos os meses", "Todos os anos" ou "Personalizar…",
 * com "Fim da repetição": nunca, numa data ou depois de N vezes.
 * Serve para bloqueios e para os horários das clientes.
 */
export const RECURRENCE_FREQS = ['diaria', 'semanal', 'mensal', 'anual'] as const;
export type RecurrenceFreq = (typeof RECURRENCE_FREQS)[number];

/** "Nunca" termina = vai até um ano à frente (os dias são criados na agenda). */
export const RECURRENCE_HORIZON_DAYS = 365;
export const RECURRENCE_MAX = 366;

const dateField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida.');

export const recurrenceSchema = z
  .object({
    freq: z.enum(RECURRENCE_FREQS),
    /** A cada quantos dias/semanas/meses/anos. */
    interval: z.number().int().min(1, 'A cada pelo menos 1.').max(99, 'Número alto demais.').default(1),
    /** Só na semanal: em quais dias da semana (0 = domingo). Vazio = o mesmo dia da data. */
    weekdays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
    end: z
      .discriminatedUnion('type', [
        z.object({ type: z.literal('nunca') }),
        z.object({ type: z.literal('data'), until: dateField }),
        z.object({ type: z.literal('vezes'), count: z.number().int().min(1, 'Pelo menos 1 vez.').max(RECURRENCE_MAX, 'No máximo 366 vezes.') }),
      ])
      .default({ type: 'nunca' }),
  });
export type Recurrence = z.infer<typeof recurrenceSchema>;

const parse = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return { y: y!, m: m!, d: d! };
};
const fmt = (y: number, m: number, d: number) =>
  `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const plusDays = (date: string, n: number) => {
  const { y, m, d } = parse(date);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const weekday = (date: string) => {
  const { y, m, d } = parse(date);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};

/**
 * Datas da repetição, começando pela própria data. `skip` tira dias (ex.: studio fechado) sem contar
 * como "vez". Dia 31 em mês sem 31 (ou 29/02 fora do bissexto) é pulado, como no iPhone.
 */
export function recurrenceDates(start: string, r: Recurrence, skip: (date: string) => boolean = () => false): string[] {
  const horizon = plusDays(start, RECURRENCE_HORIZON_DAYS);
  const until = r.end.type === 'data' ? (r.end.until < horizon ? r.end.until : horizon) : horizon;
  const max = r.end.type === 'vezes' ? r.end.count : RECURRENCE_MAX;
  const out: string[] = [];
  const push = (date: string) => {
    if (date < start || date > until || out.length >= max || skip(date)) return;
    out.push(date);
  };
  const s = parse(start);

  if (r.freq === 'diaria') {
    for (let date = start; date <= until && out.length < max; date = plusDays(date, r.interval)) push(date);
  } else if (r.freq === 'semanal') {
    const days = r.weekdays.length ? [...new Set(r.weekdays)].sort() : [weekday(start)];
    // Semana começando no domingo da data inicial; anda de N em N semanas.
    const sunday = plusDays(start, -weekday(start));
    for (let week = sunday; week <= until && out.length < max; week = plusDays(week, 7 * r.interval)) {
      for (const wd of days) push(plusDays(week, wd));
    }
  } else if (r.freq === 'mensal') {
    for (let i = 0; out.length < max; i += r.interval) {
      const total = s.m - 1 + i;
      const y = s.y + Math.floor(total / 12);
      const m = (total % 12) + 1;
      if (fmt(y, m, 1) > until) break;
      if (s.d <= daysIn(y, m)) push(fmt(y, m, s.d));
    }
  } else {
    for (let i = 0; out.length < max; i += r.interval) {
      const y = s.y + i;
      if (fmt(y, s.m, 1) > until) break;
      if (s.d <= daysIn(y, s.m)) push(fmt(y, s.m, s.d));
    }
  }
  return out;
}

const WEEKDAY_NAMES = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const UNIT: Record<RecurrenceFreq, [string, string]> = {
  diaria: ['dia', 'dias'],
  semanal: ['semana', 'semanas'],
  mensal: ['mês', 'meses'],
  anual: ['ano', 'anos'],
};

/** Texto da repetição, como o iPhone mostra: "Todas as semanas", "A cada 2 semanas na terça e quinta"… */
export function describeRecurrence(r: Recurrence | null): string {
  if (!r) return 'Nunca';
  const simple: Record<RecurrenceFreq, string> = {
    diaria: 'Todos os dias',
    semanal: 'Todas as semanas',
    mensal: 'Todos os meses',
    anual: 'Todos os anos',
  };
  let text = r.interval === 1 ? simple[r.freq] : `A cada ${r.interval} ${UNIT[r.freq][1]}`;
  if (r.freq === 'semanal' && r.weekdays.length) {
    const names = [...new Set(r.weekdays)].sort().map((d) => WEEKDAY_NAMES[d]!);
    text += ` na ${names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names.at(-1)}` : names[0]}`;
  }
  if (r.end.type === 'data') {
    const [y, m, d] = r.end.until.split('-');
    text += `, até ${d}/${m}/${y}`;
  } else if (r.end.type === 'vezes') text += `, ${r.end.count} ${r.end.count === 1 ? 'vez' : 'vezes'}`;
  return text;
}
