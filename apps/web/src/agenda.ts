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

/** Cor de cada situação, no estilo dos eventos do Calendário da Apple. */
export const STATUS_STYLES: Record<AppointmentStatus, string> = {
  agendado: 'bg-rosa-claro/35 text-bordo border-l-[3px] border-rosa',
  confirmado: 'bg-bordo text-white border-l-[3px] border-rosa-claro',
  atendido: 'bg-tinta/[0.06] text-tinta/70 border-l-[3px] border-tinta/25',
  faltou: 'bg-white text-tinta/45 line-through border-l-[3px] border-dashed border-tinta/25 ring-1 ring-linha',
  cancelado: 'bg-white/70 text-tinta/35 line-through border-l-[3px] border-linha',
};

export const STATUS_DOT: Record<AppointmentStatus, string> = {
  agendado: 'bg-rosa',
  confirmado: 'bg-bordo',
  atendido: 'bg-tinta/40',
  faltou: 'bg-tinta/20',
  cancelado: 'bg-linha',
};
