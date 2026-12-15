import { formatCents, fromMinutes, STATUS_LABELS, toMinutes, utcToSp, type Appointment, type Block } from '@browtique/shared';
import { ProfessionalAvatar } from './ProfessionalPhoto';
import { useEffect, useState } from 'react';
import { clientCardStyle, groupVisits, PX_PER_MIN, SLOT_MIN, slotsBetween, STATUS_STYLES } from '../../agenda';

const isPaid = (a: Appointment) => a.priceCents > 0 && a.paidCents >= a.priceCents;

export interface GridColumn {
  key: string;
  label: string;
  date: string;
  professionalId: string;
  professionalName: string;
  /** Jornada da profissional naquele dia, em minutos. */
  shift?: { start: number; end: number };
  /** Foto da profissional no topo da coluna (só na visão do dia). */
  photo?: string | null;
}

export function AgendaGrid({
  columns,
  start,
  end,
  appointments,
  blocks,
  onSlot,
  onAppointment,
  onBlock,
  onResize,
}: {
  columns: GridColumn[];
  start: number;
  end: number;
  appointments: Appointment[];
  blocks: Block[];
  /** `endMinute` vem quando a pessoa arrastou para escolher a duração. */
  onSlot: (column: GridColumn, minute: number, endMinute?: number) => void;
  onAppointment: (a: Appointment) => void;
  onBlock: (b: Block) => void;
  /** Puxou a borda de baixo do horário: novo fim ("HH:MM"). */
  onResize?: (a: Appointment, endTime: string) => void;
}) {
  const [selecting, setSelecting] = useState<{ col: string; from: number; to: number } | null>(null);
  const [resizing, setResizing] = useState<{ id: string; startY: number; baseEnd: number; end: number } | null>(null);
  // Soltou o mouse fora da grade: cancela a seleção.
  useEffect(() => {
    if (!selecting) return;
    const cancel = () => setSelecting(null);
    window.addEventListener('pointerup', cancel);
    return () => window.removeEventListener('pointerup', cancel);
  }, [selecting]);
  const height = (end - start) * PX_PER_MIN;
  const nowSp = utcToSp(new Date());
  const now = { date: nowSp.date, minute: toMinutes(nowSp.time) };
  const hours = slotsBetween(start, end).filter((m) => m % 60 === 0);
  const top = (minute: number) => (minute - start) * PX_PER_MIN;

  return (
    <div className="overflow-x-auto card">
      <div className="flex min-w-full">
        <div className="sticky left-0 z-10 w-14 shrink-0 border-r border-linha bg-white">
          <div className="h-12 border-b border-linha" />
          <div className="relative" style={{ height }}>
            {hours.map((m) => (
              <span key={m} className="absolute right-2 -translate-y-1/2 text-[11px] font-medium text-tinta/40 tabular-nums" style={{ top: top(m) }}>
                {fromMinutes(m)}
              </span>
            ))}
          </div>
        </div>

        {columns.map((col) => {
          const colAppointments = appointments.filter(
            (a) => a.professional.id === col.professionalId && a.date === col.date && a.status !== 'cancelado',
          );
          const colBlocks = blocks.filter((b) => b.professionalId === col.professionalId && b.date === col.date);
          return (
            <div key={col.key} className="min-w-44 flex-1 border-r border-linha last:border-r-0">
              <div className="sticky top-0 flex h-12 items-center gap-2 border-b border-linha bg-white/90 px-3 backdrop-blur">
                {col.photo !== undefined && <ProfessionalAvatar name={col.professionalName} photoUrl={col.photo} />}
                <span className="truncate text-sm font-semibold">{col.label}</span>
                {!col.shift && (
                  <span className="rounded-full bg-tinta/[0.06] px-2 py-0.5 text-[11px] text-tinta/50">folga</span>
                )}
              </div>
              <div className="relative" style={{ height }}>
                {col.date === now.date && now.minute >= start && now.minute < end && (
                  <div
                    aria-hidden
                    className="pointer-events-none absolute inset-x-0 z-20 flex items-center"
                    style={{ top: top(now.minute) }}
                  >
                    <span className="-ml-1 size-2 rounded-full bg-rosa" />
                    <span className="h-[1.5px] flex-1 bg-rosa" />
                  </div>
                )}
                {selecting?.col === col.key && (
                  <div
                    aria-hidden
                    className="pointer-events-none absolute inset-x-1 z-10 flex items-start rounded-lg bg-bordo/85 px-2.5 py-1 text-xs font-medium text-white shadow-card"
                    style={{ top: top(Math.min(selecting.from, selecting.to)) + 1, height: (Math.abs(selecting.to - selecting.from) + SLOT_MIN) * PX_PER_MIN - 2 }}
                  >
                    {fromMinutes(Math.min(selecting.from, selecting.to))} – {fromMinutes(Math.max(selecting.from, selecting.to) + SLOT_MIN)} · solte para marcar
                  </div>
                )}
                {slotsBetween(start, end).map((m) => {
                  const working = col.shift && m >= col.shift.start && m < col.shift.end;
                  return (
                    <button
                      key={m}
                      type="button"
                      aria-label={`Marcar com ${col.professionalName} em ${col.date} às ${fromMinutes(m)}`}
                      // Mouse: clicar marca no horário; arrastar escolhe início e fim. Teclado: Enter marca.
                      onClick={(e) => e.detail === 0 && onSlot(col, m)}
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        e.preventDefault();
                        setSelecting({ col: col.key, from: m, to: m });
                      }}
                      onPointerEnter={() => setSelecting((s) => (s && s.col === col.key ? { ...s, to: m } : s))}
                      onPointerUp={() => {
                        if (!selecting || selecting.col !== col.key) return;
                        const a = Math.min(selecting.from, selecting.to);
                        const b = Math.max(selecting.from, selecting.to) + SLOT_MIN;
                        setSelecting(null);
                        onSlot(col, a, b - a > SLOT_MIN ? b : undefined);
                      }}
                      className={`group absolute inset-x-0 border-t text-left ${
                        m % 60 === 0 ? 'border-linha' : 'border-linha/40'
                      } ${working ? 'hover:bg-rosa/10' : 'bg-tinta/[0.04] hover:bg-tinta/[0.08]'}`}
                      style={{ top: top(m), height: SLOT_MIN * PX_PER_MIN }}
                    >
                      {/* Prévia do horário vago ao passar o mouse (ou focar pelo teclado). */}
                      <span
                        aria-hidden
                        className="pointer-events-none absolute inset-x-1 inset-y-0.5 flex items-center gap-1.5 rounded-lg border border-dashed border-rosa/60 bg-white/80 px-2 text-xs font-medium text-bordo opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
                      >
                        <span className="tabular-nums">{fromMinutes(m)}</span>
                        <span className="text-tinta/45">–</span>
                        <span className="tabular-nums text-tinta/60">{fromMinutes(m + SLOT_MIN)}</span>
                        <span className="ml-auto text-[11px] text-bordo/80">+ marcar</span>
                      </span>
                    </button>
                  );
                })}

                {colBlocks.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => onBlock(b)}
                    className="absolute inset-x-1 flex items-start overflow-hidden rounded-lg bg-[repeating-linear-gradient(135deg,transparent,transparent_6px,rgba(22,19,20,0.08)_6px,rgba(22,19,20,0.08)_12px)] px-2 py-1 text-left text-xs text-tinta/70 ring-1 ring-tinta/15"
                    style={{ top: top(toMinutes(b.start)), height: (toMinutes(b.end) - toMinutes(b.start)) * PX_PER_MIN }}
                  >
                    {b.seriesId ? "🔁 " : ""}{b.reason || "Bloqueado"}
                  </button>
                ))}

                {groupVisits(colAppointments).map(({ a, open, parts }) => {
                  const endMin = resizing?.id === a.id ? resizing.end : toMinutes(a.end);
                  const h = (endMin - toMinutes(a.start)) * PX_PER_MIN;
                  // Visita com vários serviços: um bloco só (a duração muda pelo "Editar atendimento").
                  const canResize = onResize && parts.length === 1 && (a.status === 'agendado' || a.status === 'confirmado');
                  return (
                    <div key={a.id} className="group/appt absolute inset-x-1" style={{ top: top(toMinutes(a.start)) + 1, height: h - 2 }}>
                      <button
                        type="button"
                        aria-label={`${a.start} às ${a.end}: ${a.client.name}${a.client.birthday ? " (aniversário)" : ""}, ${a.service.name}, ${STATUS_LABELS[a.status]}${isPaid(a) ? ', pago' : ''}`}
                        onClick={() => !resizing && onAppointment(open)}
                        className={`flex size-full flex-col items-start justify-start overflow-hidden rounded-lg px-2.5 py-1 text-left text-xs transition duration-200 ease-apple hover:brightness-[0.97] hover:shadow-card ${STATUS_STYLES[a.status]}`}
                        style={clientCardStyle(a.status, a.client.color)}
                      >
                        <span className="block truncate font-medium">{isPaid(a) && <span aria-hidden>✓ </span>}{a.client.name}{a.client.birthday && <span title="Aniversário dela hoje"> 🎂</span>}</span>
                        {h > 30 && (
                          // Bloco alto (visita com vários serviços): o texto quebra linha em vez de cortar.
                          <span className={`block opacity-80 ${h > 60 ? "break-words whitespace-normal" : "truncate"}`}>
                            {a.start}–{fromMinutes(endMin)} · {a.service.name}
                            {a.notes && <span className="font-medium"> · 📝 {a.notes}</span>}
                            <span className="font-semibold"> · {STATUS_LABELS[a.status]}</span>
                            {a.client.leadSource && <span> · {a.client.leadSource}</span>}
                          </span>
                        )}
                        {/* Valor no cartão, quando cabe (como na agenda antiga). */}
                        {h > 50 && a.priceCents > 0 && (
                          <span className="mt-auto block truncate text-[11px] font-medium opacity-75">{formatCents(a.priceCents)}</span>
                        )}
                      </button>
                      {canResize && (
                        // Alça embaixo: puxar muda o fim (duração) de 5 em 5 minutos.
                        <div
                          role="separator"
                          aria-label={`Puxar para mudar a duração de ${a.client.name}`}
                          title="Puxe para aumentar ou diminuir a duração"
                          className="absolute inset-x-3 -bottom-1 z-10 flex h-3 cursor-ns-resize items-center justify-center opacity-0 transition-opacity group-hover/appt:opacity-100"
                          onPointerDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            (e.target as HTMLElement).setPointerCapture(e.pointerId);
                            setResizing({ id: a.id, startY: e.clientY, baseEnd: toMinutes(a.end), end: toMinutes(a.end) });
                          }}
                          onPointerMove={(e) => {
                            if (!resizing || resizing.id !== a.id) return;
                            const delta = Math.round((e.clientY - resizing.startY) / PX_PER_MIN / 5) * 5;
                            const next = Math.min(end, Math.max(toMinutes(a.start) + 5, resizing.baseEnd + delta));
                            if (next !== resizing.end) setResizing({ ...resizing, end: next });
                          }}
                          onPointerUp={() => {
                            if (!resizing || resizing.id !== a.id) return;
                            const next = resizing.end;
                            setTimeout(() => setResizing(null), 0);
                            if (next !== toMinutes(a.end)) onResize(a, fromMinutes(next));
                          }}
                        >
                          <span className="h-1 w-8 rounded-full bg-current opacity-50" />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
