import { addDays, describeRecurrence, type Recurrence, type RecurrenceFreq } from '@browtique/shared';
import { Repeat } from 'lucide-react';
import { Select } from '../Modal';
import { Field } from '../ui';

/** Opções rápidas, na mesma ordem do Calendário do iPhone/Mac. */
const PRESETS: { key: string; label: string; freq?: RecurrenceFreq; interval?: number }[] = [
  { key: 'nunca', label: 'Nunca' },
  { key: 'dia', label: 'Todos os dias', freq: 'diaria' },
  { key: 'semana', label: 'Todas as semanas', freq: 'semanal' },
  { key: '2semanas', label: 'A cada 2 semanas', freq: 'semanal', interval: 2 },
  { key: 'mes', label: 'Todos os meses', freq: 'mensal' },
  { key: 'ano', label: 'Todos os anos', freq: 'anual' },
  { key: 'personalizar', label: 'Personalizar…' },
];
const UNITS: Record<RecurrenceFreq, string> = { diaria: 'dia(s)', semanal: 'semana(s)', mensal: 'mês(es)', anual: 'ano(s)' };
const WEEK = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const WEEK_FULL = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

function presetOf(r: Recurrence | null, custom: boolean): string {
  if (!r) return 'nunca';
  if (custom || r.weekdays.length) return 'personalizar';
  return PRESETS.find((p) => p.freq === r.freq && (p.interval ?? 1) === r.interval)?.key ?? 'personalizar';
}

/**
 * Campo "Repetir" como no Calendário do iPhone: Nunca, Todos os dias, Todas as semanas, A cada 2 semanas,
 * Todos os meses, Todos os anos ou Personalizar…, e "Fim da repetição" (nunca, numa data ou depois de N vezes).
 */
export function RepeatField({
  value,
  onChange,
  date,
  custom,
  onCustom,
}: {
  value: Recurrence | null;
  onChange: (r: Recurrence | null) => void;
  /** Data do primeiro dia (para a data final sugerida). */
  date: string;
  custom: boolean;
  onCustom: (v: boolean) => void;
}) {
  const preset = presetOf(value, custom);
  const base: Recurrence = value ?? { freq: 'semanal', interval: 1, weekdays: [], end: { type: 'nunca' } };
  const set = (patch: Partial<Recurrence>) => onChange({ ...base, ...patch });

  function pick(key: string) {
    if (key === 'nunca') {
      onCustom(false);
      return onChange(null);
    }
    if (key === 'personalizar') {
      onCustom(true);
      return onChange(base);
    }
    const p = PRESETS.find((x) => x.key === key)!;
    onCustom(false);
    onChange({ ...base, freq: p.freq!, interval: p.interval ?? 1, weekdays: [] });
  }

  return (
    <div className="mb-4 rounded-2xl bg-tinta/[0.03] p-3 ring-1 ring-linha/70">
      <Select label="Repetir" value={preset} onChange={(e) => pick(e.target.value)}>
        {PRESETS.map((p) => (
          <option key={p.key} value={p.key}>
            {p.label}
          </option>
        ))}
      </Select>

      {value && preset === 'personalizar' && (
        <div className="-mt-1 mb-3">
          <div className="grid grid-cols-2 gap-x-3">
            <Select label="Frequência" value={value.freq} onChange={(e) => set({ freq: e.target.value as RecurrenceFreq, weekdays: [] })}>
              <option value="diaria">Diária</option>
              <option value="semanal">Semanal</option>
              <option value="mensal">Mensal</option>
              <option value="anual">Anual</option>
            </Select>
            <Field
              label={`A cada (${UNITS[value.freq]})`}
              type="number"
              min={1}
              max={99}
              value={value.interval}
              onChange={(e) => set({ interval: Math.max(1, Math.min(99, Number(e.target.value) || 1)) })}
            />
          </div>
          {value.freq === 'semanal' && (
            <div role="group" aria-label="Dias da semana" className="flex justify-between gap-1">
              {WEEK.map((d, i) => {
                const on = value.weekdays.includes(i);
                return (
                  <button
                    key={i}
                    type="button"
                    aria-pressed={on}
                    aria-label={WEEK_FULL[i]}
                    onClick={() => set({ weekdays: on ? value.weekdays.filter((x) => x !== i) : [...value.weekdays, i] })}
                    className={`size-9 rounded-full text-sm font-medium transition ${on ? 'bg-bordo text-white' : 'bg-white ring-1 ring-linha hover:bg-tinta/[0.04]'}`}
                  >
                    {d}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {value && (
        <>
          <div className="grid grid-cols-2 gap-x-3">
            <Select
              label="Fim da repetição"
              value={value.end.type}
              onChange={(e) => {
                const t = e.target.value;
                set({ end: t === 'data' ? { type: 'data', until: addDays(date, 90) } : t === 'vezes' ? { type: 'vezes', count: 10 } : { type: 'nunca' } });
              }}
            >
              <option value="nunca">Nunca</option>
              <option value="data">Na data</option>
              <option value="vezes">Depois de…</option>
            </Select>
            {value.end.type === 'data' && (
              <Field label="Data final" type="date" required min={date} value={value.end.until} onChange={(e) => set({ end: { type: 'data', until: e.target.value } })} />
            )}
            {value.end.type === 'vezes' && (
              <Field
                label="Quantas vezes"
                type="number"
                min={1}
                max={366}
                value={value.end.count}
                onChange={(e) => set({ end: { type: 'vezes', count: Math.max(1, Math.min(366, Number(e.target.value) || 1)) } })}
              />
            )}
          </div>
          <p className="-mt-1 flex items-start gap-1.5 text-xs text-tinta/55">
            <Repeat className="mt-0.5 size-3.5 shrink-0" />
            <span>
              {describeRecurrence(value)}. Dias com o studio fechado são pulados
              {value.end.type === 'nunca' ? '; "nunca" vale por um ano na agenda' : ''}.
            </span>
          </p>
        </>
      )}
    </div>
  );
}
