import {
  addDays,
  fromMinutes,
  todaySp,
  toMinutes,
  weekdayOf,
  STATUS_LABELS,
  type Appointment,
  type AppointmentStatus,
  type Block,
} from '@browtique/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const WEEKDAY_SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
import { api, errorMessage } from '../api';
import { dayBounds, weekDates } from '../agenda';
import { formatLongDate, formatShortDate, useCatalog } from '../catalog';
import { AgendaGrid, type GridColumn } from '../components/agenda/AgendaGrid';
import { AgendaList } from '../components/agenda/AgendaList';
import {
  EditAppointmentDialog,
  NewAppointmentDialog,
  type NewPreset,
} from '../components/agenda/AppointmentDialog';
import { BlockDetailDialog, NewBlockDialog } from '../components/agenda/BlockDialog';
import { Alert, Button, Empty, PageTitle, ScrollRow, Segmented } from '../components/ui';
import { CalendarDays, ChevronLeft, ChevronRight, Lock, Plus } from 'lucide-react';
import { useAuth } from '../auth';

type View = 'dia' | 'semana';
type Dialog =
  | { kind: 'new'; preset: NewPreset }
  | { kind: 'edit'; appointment: Appointment }
  | { kind: 'block' }
  | { kind: 'blockDetail'; block: Block }
  | null;

type AgendaOrder = 'movimento' | 'nome' | 'cadastro';
const ORDER_KEY = 'browtique:agenda-ordem';

export function AgendaPage() {
  const { catalog: fullCatalog, error: catalogError } = useCatalog();
  // Quem só vê a própria agenda: o catálogo da agenda fica só com a profissional dela.
  const { me } = useAuth();
  const only = me?.agendaOnly ?? null;
  const catalog = useMemo(
    () => (fullCatalog && only ? { ...fullCatalog, professionals: fullCatalog.professionals.filter((p) => p.id === only.id) } : fullCatalog),
    [fullCatalog, only],
  );
  const [date, setDate] = useState(todaySp);
  const [view, setView] = useState<View>('dia');
  const [weekProfessional, setWeekProfessional] = useState('');
  const [mobileProfessional, setMobileProfessional] = useState('');
  const [mobileList, setMobileList] = useState(false);
  // Filtro por situação ('' = todas). Cancelados já não aparecem na agenda.
  const [statusFilter, setStatusFilter] = useState<AppointmentStatus | ''>('');
  // Ordem das colunas do dia: por movimento (quem tem mais horários primeiro) é o padrão; fica salva neste aparelho.
  const [order, setOrderState] = useState<AgendaOrder>(() => {
    try {
      const saved = localStorage.getItem(ORDER_KEY);
      return saved === 'nome' || saved === 'cadastro' ? saved : 'movimento';
    } catch {
      return 'movimento';
    }
  });
  const setOrder = (next: AgendaOrder) => {
    setOrderState(next);
    try {
      localStorage.setItem(ORDER_KEY, next);
    } catch {
      // Sem armazenamento: vale só nesta visita.
    }
  };
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);

  const dates = useMemo(() => (view === 'dia' ? [date] : weekDates(date)), [view, date]);
  const from = dates[0]!;
  const to = dates[dates.length - 1]!;

  // Só a resposta da última busca vale: se a data muda enquanto um dia ainda carrega,
  // a resposta antiga (que pode chegar depois) não apaga os horários do dia novo.
  const lastLoad = useRef(0);
  const load = useCallback(async () => {
    const ticket = ++lastLoad.current;
    try {
      const [a, b] = await Promise.all([
        api<Appointment[]>(`/appointments?from=${from}&to=${to}`),
        api<Block[]>(`/blocks?from=${from}&to=${to}`),
      ]);
      if (ticket !== lastLoad.current) return;
      setAppointments(a);
      setBlocks(b);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [from, to]);

  useEffect(() => {
    void load();
  }, [load]);

  const registered = catalog?.professionals.filter((p) => p.active) ?? [];
  // Movimento do dia: horários (visitas com vários serviços contam uma vez) que não foram cancelados.
  const movement = new Map<string, number>();
  if (view === 'dia') {
    const seen = new Set<string>();
    for (const a of appointments) {
      if (a.date !== date || a.status === 'cancelado') continue;
      const key = a.visitId ?? a.id;
      if (seen.has(key)) continue;
      seen.add(key);
      movement.set(a.professional.id, (movement.get(a.professional.id) ?? 0) + 1);
    }
  }
  const active =
    order === 'nome'
      ? [...registered].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
      : order === 'movimento' && view === 'dia'
        ? [...registered].sort((a, b) => (movement.get(b.id) ?? 0) - (movement.get(a.id) ?? 0))
        : registered;
  // Profissional ligada a quem está logada: a agenda já abre nela.
  const mine = active.find((p) => p.userId === me?.id)?.id;
  const selectedWeekProfessional = weekProfessional || mine || active[0]?.id || '';
  const names = new Map(catalog?.professionals.map((p) => [p.id, p.name]) ?? []);

  const shiftOf = (professionalId: string, d: string) => {
    const h = catalog?.hours.professionals[professionalId]?.find((x) => x.weekday === weekdayOf(d));
    return h ? { start: toMinutes(h.start), end: toMinutes(h.end) } : undefined;
  };

  const columns: GridColumn[] =
    view === 'dia'
      ? active.map((p) => ({
          key: p.id,
          label: movement.get(p.id) ? `${p.name} · ${movement.get(p.id)}` : p.name,
          date,
          professionalId: p.id,
          professionalName: p.name,
          shift: shiftOf(p.id, date),
          photo: p.photoUrl,
        }))
      : dates.map((d) => ({
          key: d,
          label: formatShortDate(d),
          date: d,
          professionalId: selectedWeekProfessional,
          professionalName: names.get(selectedWeekProfessional) ?? '',
          shift: shiftOf(selectedWeekProfessional, d),
        }));

  // Celular: a grade do dia mostra uma profissional por vez (escolhida nos botões); a semana já é de uma só.
  const selectedMobileProfessional = mobileProfessional || mine || active[0]?.id || '';
  const orderLabel: Record<AgendaOrder, string> = { movimento: 'Mais horários primeiro', nome: 'Nome (A–Z)', cadastro: 'Ordem do cadastro' };
  const mobileColumns = view === 'dia' ? columns.filter((c) => c.professionalId === selectedMobileProfessional) : columns;

  const bounds = dayBounds(catalog?.hours.studio ?? [], dates.map(weekdayOf));
  const visibleAppointments = (
    view === 'semana' ? appointments.filter((a) => a.professional.id === selectedWeekProfessional) : appointments
  ).filter((a) => !statusFilter || a.status === statusFilter);
  const visibleBlocks =
    view === 'semana' ? blocks.filter((b) => b.professionalId === selectedWeekProfessional) : blocks;
  const step = view === 'dia' ? 1 : 7;
  const saved = () => {
    setDialog(null);
    void load();
  };

  return (
    <section>
      <PageTitle
        subtitle={
          <span className="inline-block first-letter:uppercase">
            {view === 'dia' ? formatLongDate(date) : `${formatShortDate(from)} a ${formatShortDate(to)}`}
          </span>
        }
        actions={
          <>
            <Button variant="ghost" disabled={!catalog} onClick={() => setDialog({ kind: 'block' })}>
              <Lock className="size-4" strokeWidth={2} />
              Bloquear horário
            </Button>
            <Button
              disabled={!catalog}
              onClick={() => setDialog({ kind: 'new', preset: { date, time: fromMinutes(bounds.start) } })}
            >
              <Plus className="size-4" strokeWidth={2.4} />
              Novo horário
            </Button>
          </>
        }
      >
        Agenda
      </PageTitle>

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <div className="flex h-10 items-center rounded-full bg-white shadow-card ring-1 ring-linha/80">
          <button
            type="button"
            aria-label="Anterior"
            className="flex size-10 items-center justify-center rounded-full text-tinta/60 transition hover:text-bordo"
            onClick={() => setDate(addDays(date, -step))}
          >
            <ChevronLeft className="size-[18px]" />
          </button>
          <input
            type="date"
            aria-label="Data"
            value={date}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            className="bg-transparent px-1 text-sm font-medium tabular-nums outline-none"
          />
          <button
            type="button"
            aria-label="Próximo"
            className="flex size-10 items-center justify-center rounded-full text-tinta/60 transition hover:text-bordo"
            onClick={() => setDate(addDays(date, step))}
          >
            <ChevronRight className="size-[18px]" />
          </button>
        </div>
        <Button variant="ghost" onClick={() => setDate(todaySp())}>
          Hoje
        </Button>
        <Segmented
          label="Visão da agenda"
          value={view}
          onChange={setView}
          options={[
            { value: 'dia', label: 'Dia' },
            { value: 'semana', label: 'Semana' },
          ]}
        />
        <select
          aria-label="Situação"
          title="Mostrar só os horários nesta situação"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as AppointmentStatus | '')}
          className={`h-10 rounded-full border px-4 text-sm font-medium outline-none focus:ring-4 focus:ring-rosa/15 ${
            statusFilter ? 'border-bordo bg-bordo text-white' : 'border-linha bg-white'
          }`}
        >
          <option value="">Todas as situações</option>
          {(['agendado', 'confirmado', 'atendido', 'faltou'] as const).map((st) => (
            <option key={st} value={st}>
              Só {STATUS_LABELS[st].toLowerCase()}
            </option>
          ))}
        </select>
        {view === 'dia' && (
          <select
            aria-label="Ordem das profissionais"
            title="Ordem das colunas"
            value={order}
            onChange={(e) => setOrder(e.target.value as AgendaOrder)}
            className="h-10 rounded-full border border-linha bg-white px-4 text-sm font-medium outline-none focus:ring-4 focus:ring-rosa/15"
          >
            {(Object.keys(orderLabel) as AgendaOrder[]).map((k) => (
              <option key={k} value={k}>
                {orderLabel[k]}
              </option>
            ))}
          </select>
        )}
        {view === 'semana' && (
          <select
            aria-label="Profissional da semana"
            value={selectedWeekProfessional}
            onChange={(e) => setWeekProfessional(e.target.value)}
            className="h-10 rounded-full border border-linha bg-white px-4 text-sm font-medium outline-none focus:ring-4 focus:ring-rosa/15"
          >
            {active.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Dias da semana em botões, como na agenda antiga: um clique muda o dia. */}
      {view === 'dia' && (
        <div className="mb-4">
          <ScrollRow label="Dias da semana">
            {weekDates(date).map((d) => {
              const on = d === date;
              const today = d === todaySp();
              return (
                <button
                  key={d}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => setDate(d)}
                  className={`flex shrink-0 flex-col items-center rounded-xl px-3 py-1.5 text-[12px] leading-tight font-medium transition ${
                    on ? 'bg-bordo text-white shadow-sm' : today ? 'bg-rosa-claro/40 text-bordo' : 'bg-tinta/[0.05] text-tinta/65 hover:text-tinta'
                  }`}
                >
                  <span className="capitalize">{WEEKDAY_SHORT[weekdayOf(d)]}</span>
                  <span className="tabular-nums">{d.slice(8, 10)}/{d.slice(5, 7)}</span>
                </button>
              );
            })}
          </ScrollRow>
        </div>
      )}

      {(error || catalogError) && <Alert>{error ?? catalogError}</Alert>}
      {catalog && active.length === 0 && (
        <Empty icon={<CalendarDays className="size-8" strokeWidth={1.5} />}>
          Cadastre as profissionais e o expediente em Serviços e horários para começar a usar a agenda.
        </Empty>
      )}

      {catalog && active.length > 0 && (
        <>
          {/* Celular: profissional do dia e troca grade/lista */}
          <div className="mb-3 flex items-center gap-2 md:hidden">
            {view === 'dia' && !mobileList && (
              <div className="min-w-0 flex-1">
                <ScrollRow label="Profissional">
                  {active.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      role="tab"
                      aria-selected={p.id === selectedMobileProfessional}
                      onClick={() => setMobileProfessional(p.id)}
                      className={`shrink-0 rounded-full px-3.5 py-1.5 text-[13px] font-medium whitespace-nowrap transition ${
                        p.id === selectedMobileProfessional ? 'bg-bordo text-white shadow-sm' : 'bg-tinta/[0.06] text-tinta/65'
                      }`}
                    >
                      {p.name}
                      {movement.get(p.id) ? <span className="ml-1 opacity-70">· {movement.get(p.id)}</span> : null}
                    </button>
                  ))}
                </ScrollRow>
              </div>
            )}
            <button
              type="button"
              onClick={() => setMobileList(!mobileList)}
              className="ml-auto shrink-0 rounded-full px-3 py-1.5 text-[13px] font-medium text-bordo hover:bg-bordo/[0.06]"
            >
              {mobileList ? 'Ver grade' : 'Ver lista'}
            </button>
          </div>
          {(['desktop', 'mobile'] as const).map((kind) => (
          <div key={kind} className={kind === 'desktop' ? 'hidden md:block' : mobileList ? 'hidden' : 'md:hidden'}>
            <AgendaGrid
              columns={kind === 'desktop' ? columns : mobileColumns}
              start={bounds.start}
              end={bounds.end}
              appointments={visibleAppointments}
              blocks={visibleBlocks}
              onSlot={(col, minute, endMinute) =>
                setDialog({
                  kind: 'new',
                  preset: {
                    date: col.date,
                    time: fromMinutes(minute),
                    professionalId: col.professionalId,
                    ...(endMinute ? { endTime: fromMinutes(endMinute) } : {}),
                  },
                })
              }
              onResize={(a, endTime) => {
                api(`/appointments/${a.id}`, { method: 'PATCH', body: { endTime } })
                  .then(() => void load())
                  .catch((err) => {
                    setError(errorMessage(err));
                    void load();
                  });
              }}
              onAppointment={(a) => setDialog({ kind: 'edit', appointment: a })}
              onBlock={(b) => setDialog({ kind: 'blockDetail', block: b })}
            />
          </div>
          ))}
          <div className={mobileList ? 'md:hidden' : 'hidden'}>
            <AgendaList
              dates={dates}
              appointments={visibleAppointments}
              blocks={visibleBlocks}
              professionalNames={names}
              onAppointment={(a) => setDialog({ kind: 'edit', appointment: a })}
              onBlock={(b) => setDialog({ kind: 'blockDetail', block: b })}
            />
          </div>
        </>
      )}

      {catalog && dialog?.kind === 'new' && (
        <NewAppointmentDialog catalog={catalog} preset={dialog.preset} onClose={() => setDialog(null)} onSaved={saved} />
      )}
      {catalog && dialog?.kind === 'edit' && (
        <EditAppointmentDialog
          catalog={catalog}
          appointment={dialog.appointment}
          visit={dialog.appointment.visitId ? appointments.filter((x) => x.visitId === dialog.appointment.visitId && x.status !== 'cancelado') : []}
          onClose={() => setDialog(null)}
          onSaved={saved}
        />
      )}
      {catalog && dialog?.kind === 'block' && (
        <NewBlockDialog catalog={catalog} date={date} onClose={() => setDialog(null)} onSaved={saved} />
      )}
      {dialog?.kind === 'blockDetail' && (
        <BlockDetailDialog
          block={dialog.block}
          professionalName={names.get(dialog.block.professionalId) ?? ''}
          onClose={() => setDialog(null)}
          onDeleted={saved}
        />
      )}
    </section>
  );
}
