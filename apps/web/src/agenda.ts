import { addDays, toMinutes, weekdayOf, type Appointment, type AppointmentStatus, type WeeklyHours } from '@browtique/shared';
import type { CSSProperties } from 'react';

/** Horários de 30 em 30 minutos. */
export const SLOT_MIN = 30;
/** A agenda mostra pelo menos das 07:00 às 20:00 (o horário de atendimento do studio). */
export const AGENDA_START = 7 * 60;
export const AGENDA_END = 20 * 60;
/** Altura de cada minuto na grade, em pixels (1 hora = 84 px). */
export const PX_PER_MIN = 1.4;

/** Domingo a sábado da semana que contém a data. */
export function weekDates(date: string): string[] {
  const sunday = addDays(date, -weekdayOf(date));
  return Array.from({ length: 7 }, (_, i) => addDays(sunday, i));
}

/** Início e fim da grade: das 07:00 às 20:00, ou mais se o expediente do studio passar disso. */
export function dayBounds(studio: WeeklyHours[], weekdays: number[]) {
  const open = studio.filter((h) => weekdays.includes(h.weekday));
  if (open.length === 0) return { start: AGENDA_START, end: AGENDA_END };
  const start = Math.min(...open.map((h) => toMinutes(h.start)));
  const end = Math.max(...open.map((h) => toMinutes(h.end)));
  return {
    start: Math.min(AGENDA_START, Math.floor(start / 60) * 60),
    end: Math.max(AGENDA_END, Math.ceil(end / 60) * 60),
  };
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

/** Texto escuro em cores claras (amarelo…) e branco nas escuras. */
function readableOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.299 * r + 0.587 * g + 0.114 * b > 165 ? '#1f1a1c' : '#ffffff';
}

/**
 * Cor da cliente no cartão da agenda (escolhida no cadastro dela): agendado fica clarinho na cor dela,
 * confirmado fica cheio. Atendido, faltou e cancelado continuam neutros, para não confundir.
 */
export function clientCardStyle(status: AppointmentStatus, color: string | null): CSSProperties | undefined {
  if (!color || (status !== 'agendado' && status !== 'confirmado')) return undefined;
  return status === 'agendado'
    ? { background: `${color}2e`, borderLeftColor: color, color: '#1f1a1c' }
    : { background: color, borderLeftColor: color, color: readableOn(color) };
}

/**
 * Visita com vários serviços vira um bloco só na agenda (como na agenda antiga):
 * do início do primeiro ao fim do último, com os serviços juntos ("Design + Henna").
 * `open` é o primeiro serviço (é ele que abre ao tocar); `parts` são todos.
 */
export function groupVisits(list: Appointment[]): { a: Appointment; open: Appointment; parts: Appointment[] }[] {
  const out: { a: Appointment; open: Appointment; parts: Appointment[] }[] = [];
  const byVisit = new Map<string, Appointment[]>();
  for (const a of list) {
    if (!a.visitId) out.push({ a, open: a, parts: [a] });
    else byVisit.set(a.visitId, [...(byVisit.get(a.visitId) ?? []), a]);
  }
  for (const parts of byVisit.values()) {
    const sorted = [...parts].sort((x, y) => x.start.localeCompare(y.start));
    const first = sorted[0]!;
    const last = sorted[sorted.length - 1]!;
    out.push({
      open: first,
      parts: sorted,
      a: {
        ...first,
        end: last.end,
        service: { ...first.service, name: sorted.map((p) => p.service.name).join(' + ') },
        notes: sorted.map((p) => p.notes).find(Boolean) ?? '',
        priceCents: sorted.reduce((s, p) => s + p.priceCents, 0),
        paidCents: sorted.reduce((s, p) => s + p.paidCents, 0),
      },
    });
  }
  return out.sort((x, y) => x.a.start.localeCompare(y.a.start));
}
