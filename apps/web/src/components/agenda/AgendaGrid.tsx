import { fromMinutes, STATUS_LABELS, toMinutes, type Appointment, type Block } from '@browtique/shared';
import { PX_PER_MIN, SLOT_MIN, slotsBetween, STATUS_STYLES } from '../../agenda';

export interface GridColumn {
  key: string;
  label: string;
  date: string;
  professionalId: string;
  professionalName: string;
  /** Jornada da profissional naquele dia, em minutos. */
  shift?: { start: number; end: number };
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
}: {
  columns: GridColumn[];
  start: number;
  end: number;
  appointments: Appointment[];
  blocks: Block[];
  onSlot: (column: GridColumn, minute: number) => void;
  onAppointment: (a: Appointment) => void;
  onBlock: (b: Block) => void;
}) {
  const height = (end - start) * PX_PER_MIN;
  const hours = slotsBetween(start, end).filter((m) => m % 60 === 0);
  const top = (minute: number) => (minute - start) * PX_PER_MIN;

  return (
    <div className="overflow-x-auto rounded-xl bg-white ring-1 ring-linha">
      <div className="flex min-w-max">
        <div className="sticky left-0 z-10 w-14 shrink-0 border-r border-linha bg-white">
          <div className="h-12 border-b border-linha" />
          <div className="relative" style={{ height }}>
            {hours.map((m) => (
              <span key={m} className="absolute right-2 -translate-y-1/2 text-xs text-preto/50" style={{ top: top(m) }}>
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
            <div key={col.key} className="w-44 shrink-0 border-r border-linha last:border-r-0">
              <div className="sticky top-0 flex h-12 flex-col justify-center border-b border-linha bg-preto px-3 text-offwhite">
                <span className="truncate text-sm font-medium">{col.label}</span>
                {!col.shift && <span className="text-xs text-offwhite/50">Não trabalha</span>}
              </div>
              <div className="relative" style={{ height }}>
                {slotsBetween(start, end).map((m) => {
                  const working = col.shift && m >= col.shift.start && m < col.shift.end;
                  return (
                    <button
                      key={m}
                      type="button"
                      aria-label={`Marcar com ${col.professionalName} em ${col.date} às ${fromMinutes(m)}`}
                      onClick={() => onSlot(col, m)}
                      className={`absolute inset-x-0 border-t ${
                        m % 60 === 0 ? 'border-linha' : 'border-linha/40'
                      } ${working ? 'hover:bg-dourado/10' : 'bg-preto/[0.04] hover:bg-preto/[0.08]'}`}
                      style={{ top: top(m), height: SLOT_MIN * PX_PER_MIN }}
                    />
                  );
                })}

                {colBlocks.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => onBlock(b)}
                    className="absolute inset-x-1 overflow-hidden rounded-md bg-[repeating-linear-gradient(135deg,transparent,transparent_6px,rgba(22,19,20,0.08)_6px,rgba(22,19,20,0.08)_12px)] px-2 py-1 text-left text-xs text-preto/70 ring-1 ring-preto/15"
                    style={{ top: top(toMinutes(b.start)), height: (toMinutes(b.end) - toMinutes(b.start)) * PX_PER_MIN }}
                  >
                    Bloqueado{b.reason ? `: ${b.reason}` : ''}
                  </button>
                ))}

                {colAppointments.map((a) => {
                  const h = (toMinutes(a.end) - toMinutes(a.start)) * PX_PER_MIN;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      aria-label={`${a.start} às ${a.end}: ${a.client.name}, ${a.service.name}, ${STATUS_LABELS[a.status]}`}
                      onClick={() => onAppointment(a)}
                      className={`absolute inset-x-1 overflow-hidden rounded-md px-2 py-1 text-left text-xs shadow-sm transition hover:shadow-md ${STATUS_STYLES[a.status]}`}
                      style={{ top: top(toMinutes(a.start)) + 1, height: h - 2 }}
                    >
                      <span className="block truncate font-medium">{a.client.name}</span>
                      {h > 30 && (
                        <span className="block truncate opacity-80">
                          {a.start}–{a.end} · {a.service.name}
                        </span>
                      )}
                    </button>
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
