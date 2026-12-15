import { STATUS_LABELS, type Appointment, type Block } from '@browtique/shared';
import { clientCardStyle, groupVisits, STATUS_STYLES } from '../../agenda';
import { formatLongDate } from '../../catalog';

/** Visão de celular: horários em lista, agrupados por dia. */
export function AgendaList({
  dates,
  appointments,
  blocks,
  professionalNames,
  onAppointment,
  onBlock,
}: {
  dates: string[];
  appointments: Appointment[];
  blocks: Block[];
  professionalNames: Map<string, string>;
  onAppointment: (a: Appointment) => void;
  onBlock: (b: Block) => void;
}) {
  return (
    <div className="space-y-6">
      {dates.map((date) => {
        const items = [
          // Cancelado sai da agenda (continua no histórico da cliente).
          ...groupVisits(appointments.filter((a) => a.date === date && a.status !== 'cancelado')).map(({ a, open }) => ({ kind: 'a' as const, start: a.start, a, open })),
          ...blocks.filter((b) => b.date === date).map((b) => ({ kind: 'b' as const, start: b.start, b })),
        ].sort((x, y) => x.start.localeCompare(y.start));
        return (
          <section key={date}>
            {dates.length > 1 && <h3 className="mb-2 text-lg first-letter:uppercase">{formatLongDate(date)}</h3>}
            {items.length === 0 ? (
              <p className="text-sm text-tinta/50">Nenhum horário.</p>
            ) : (
              <ul className="space-y-2">
                {items.map((item) =>
                  item.kind === 'a' ? (
                    <li key={item.a.id}>
                      <button
                        type="button"
                        onClick={() => onAppointment(item.open)}
                        className={`w-full rounded-xl p-4 text-left shadow-sm ${STATUS_STYLES[item.a.status]}`}
                        style={clientCardStyle(item.a.status, item.a.client.color)}
                      >
                        <span className="flex items-center justify-between gap-2 text-sm">
                          <span className="font-semibold">
                            {item.a.start}–{item.a.end}
                          </span>
                          <span className="text-xs uppercase tracking-wide opacity-80">
                            {STATUS_LABELS[item.a.status]}
                          </span>
                        </span>
                        <span className="mt-1 block font-medium">{item.a.client.name}{item.a.client.birthday && <span title="Aniversário dela hoje"> 🎂</span>}</span>
                        <span className="block text-sm opacity-80">
                          {item.a.service.name} · {item.a.professional.name}
                          {item.a.notes && <span className="font-medium"> · 📝 {item.a.notes}</span>}
                          {item.a.client.leadSource && <span> · {item.a.client.leadSource}</span>}
                        </span>
                      </button>
                    </li>
                  ) : (
                    <li key={item.b.id}>
                      <button
                        type="button"
                        onClick={() => onBlock(item.b)}
                        className="w-full rounded-xl border border-dashed border-tinta/20 p-3 text-left text-sm text-tinta/60"
                      >
                        {item.b.start}–{item.b.end} · Bloqueio de {professionalNames.get(item.b.professionalId)}
                        {item.b.reason ? ` (${item.b.reason})` : ''}
                      </button>
                    </li>
                  ),
                )}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
