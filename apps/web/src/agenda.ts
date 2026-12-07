import { addDays, toMinutes, weekdayOf, type AppointmentStatus, type WeeklyHours } from '@browtique/shared';

export const SLOT_MIN = 15;
/** Altura de cada minuto na grade, em pixels (1 hora = 84 px). */
export const PX_PER_MIN = 1.4;

/** Domingo a sábado da semana que contém a data. */
export function weekDates(date: string): string[] {
  const sunday = addDays(date, -weekdayOf(date));
  return Array.from({ length: 7 }, (_, i) => addDays(sunday, i));
}

/** Início e fim da grade: o expediente do studio nos dias mostrados, em horas cheias. */
export function dayBounds(studio: WeeklyHours[], weekdays: number[]) {
  const open = studio.filter((h) => weekdays.includes(h.weekday));
  if (open.length === 0) return { start: 8 * 60, end: 20 * 60 };
  const start = Math.min(...open.map((h) => toMinutes(h.start)));
  const end = Math.max(...open.map((h) => toMinutes(h.end)));
  return { start: Math.floor(start / 60) * 60, end: Math.ceil(end / 60) * 60 };
}

export function slotsBetween(start: number, end: number): number[] {
  const out: number[] = [];
  for (let m = start; m < end; m += SLOT_MIN) out.push(m);
  return out;
}

export const STATUS_STYLES: Record<AppointmentStatus, string> = {
  agendado: 'bg-white text-preto ring-1 ring-bordo/40 border-l-4 border-bordo',
  confirmado: 'bg-bordo text-offwhite border-l-4 border-dourado',
  atendido: 'bg-preto/85 text-offwhite border-l-4 border-dourado',
  faltou: 'bg-linha text-preto/60 border-l-4 border-preto/30',
  cancelado: 'bg-white/60 text-preto/40 line-through border-l-4 border-linha',
};
