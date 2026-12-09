import {
  canSeeWidget,
  DASHBOARD_PERIOD_LABELS,
  DASHBOARD_PERIODS,
  DEFAULT_LAYOUT,
  todaySp,
  WIDGET_KINDS,
  WIDGET_SIZE_LABELS,
  WIDGETS,
  type DashboardData,
  type DashboardPeriod,
  type Me,
  type Widget,
  type WidgetKind,
  type WidgetSize,
} from '@browtique/shared';
import {
  closestCenter,
  MeasuringStrategy,
  pointerWithin,
  type CollisionDetection,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable';
import { House, Minus, Plus, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEventHandler, type ReactNode, type SyntheticEvent } from 'react';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { formatLongDate } from '../catalog';
import { WIDGET_ICONS, WIDGET_VIEWS } from '../components/dashboard/widgets';
import { Modal } from '../components/Modal';
import { SetupGuide } from '../components/dashboard/SetupGuide';
import { Alert, Button, Empty, PageTitle } from '../components/ui';

function greeting() {
  const hour = Number(
    new Intl.DateTimeFormat('pt-BR', { hour: 'numeric', hour12: false, timeZone: 'America/Sao_Paulo' }).format(new Date()),
  );
  if (hour < 12) return 'Bom dia';
  if (hour < 18) return 'Boa tarde';
  return 'Boa noite';
}

/** Ocupação na grade: pequeno = 1×1, médio = 2×1, grande = 2×2 (como os widgets do iPhone). */
/** Solta onde o ponteiro está (sem pular de um lado para o outro); pelo teclado, o mais próximo. */
const collision: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length ? hits : closestCenter(args);
};

/** Nomes curtos do período no celular (os longos quebravam em duas linhas). */
const SHORT_PERIOD: Record<DashboardPeriod, string> = { semana: "Semana", mes: "Mês", "30d": "30 dias", ano: "Ano" };

const SPAN: Record<WidgetSize, string> = {
  p: 'col-span-1 row-span-1',
  m: 'col-span-2 row-span-1',
  g: 'col-span-2 row-span-2',
};

export function HomePage() {
  const { me } = useAuth();
  if (!me) return null;
  const today = formatLongDate(todaySp());
  const nothing = me.screens.length === 0 && me.role !== 'admin';
  return (
    <section>
      <Dashboard me={me} nothing={nothing} subtitle={today.charAt(0).toUpperCase() + today.slice(1)} />
    </section>
  );
}

function Dashboard({ me, nothing, subtitle }: { me: Me; nothing: boolean; subtitle: string }) {
  const [period, setPeriod] = useState<DashboardPeriod>('mes');
  // Quem não é admin e tem profissional ligada ao login abre o painel já nos números dela.
  // null = ainda descobrindo qual é (não carrega o painel duas vezes).
  const [professionalId, setProfessionalId] = useState<string | null>(me.role === 'admin' ? '' : null);
  useEffect(() => {
    if (professionalId !== null) return;
    api<{ id: string; userId: string | null }[]>('/professionals')
      .then((list) => setProfessionalId(list.find((p) => p.userId === me.id)?.id ?? ''))
      .catch(() => setProfessionalId(''));
  }, [professionalId, me.id]);
  const [data, setData] = useState<DashboardData | null>(null);
  const [layout, setLayout] = useState<Widget[] | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [activeId, setActiveId] = useState<WidgetKind | null>(null);
  const loaded = useRef(false);

  useEffect(() => {
    if (nothing) return;
    api<Widget[]>('/dashboard/layout')
      .then((l) => setLayout(l))
      .catch((e) => setError(errorMessage(e)));
  }, [nothing]);

  useEffect(() => {
    if (nothing || professionalId === null) return;
    const qs = new URLSearchParams({ period });
    if (professionalId) qs.set('professionalId', professionalId);
    let alive = true;
    api<DashboardData>(`/dashboard?${qs}`)
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(errorMessage(e)));
    return () => {
      alive = false;
    };
  }, [period, professionalId, nothing]);

  // Salva o layout (com pequena espera) sempre que ele muda depois de carregado.
  useEffect(() => {
    if (!layout) return;
    if (!loaded.current) {
      loaded.current = true;
      return;
    }
    const t = setTimeout(() => {
      api('/dashboard/layout', { method: 'PUT', body: layout }).catch((e) => setError(errorMessage(e)));
    }, 500);
    return () => clearTimeout(t);
  }, [layout]);

  const visible = useMemo(() => (layout ?? []).filter((w) => canSeeWidget(w.kind, me.screens)), [layout, me.screens]);
  const hidden = WIDGET_KINDS.filter((k) => canSeeWidget(k, me.screens) && !visible.some((w) => w.kind === k));

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: editing ? { distance: 4 } : { delay: 350, tolerance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: editing ? 150 : 400, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const move = useCallback((from: WidgetKind, to: WidgetKind) => {
    setLayout((l) => {
      if (!l) return l;
      const a = l.findIndex((w) => w.kind === from);
      const b = l.findIndex((w) => w.kind === to);
      return a < 0 || b < 0 || a === b ? l : arrayMove(l, a, b);
    });
  }, []);

  const onDragStart = (e: DragStartEvent) => {
    setActiveId(e.active.id as WidgetKind);
    setEditing(true); // segurar um widget entra no modo de edição, como no iPhone
    navigator.vibrate?.(10);
  };
  const onDragOver = (e: DragOverEvent) => {
    if (e.over && e.over.id !== e.active.id) move(e.active.id as WidgetKind, e.over.id as WidgetKind);
  };
  const onDragEnd = (e: DragEndEvent) => {
    if (e.over) move(e.active.id as WidgetKind, e.over.id as WidgetKind);
    setActiveId(null);
  };

  const setSize = (kind: WidgetKind, size: WidgetSize) =>
    setLayout((l) => l && l.map((w) => (w.kind === kind ? { ...w, size } : w)));
  const remove = (kind: WidgetKind) => setLayout((l) => l && l.filter((w) => w.kind !== kind));
  const add = (kind: WidgetKind) => {
    setLayout((l) => [...(l ?? []), { kind, size: WIDGETS[kind].sizes.includes('m') ? 'm' : WIDGETS[kind].sizes[0]! }]);
    setAdding(false);
  };

  const showFilters = Boolean(data?.sales || data?.team);
  const active = activeId ? visible.find((w) => w.kind === activeId) : null;

  return (
    <>
      <PageTitle
        subtitle={subtitle}
        actions={
          !nothing &&
          (editing ? (
            <>
              <Button variant="ghost" onClick={() => setLayout(DEFAULT_LAYOUT)}>
                <RotateCcw className="size-4" /> Padrão
              </Button>
              <Button variant="ghost" onClick={() => setAdding(true)} disabled={hidden.length === 0}>
                <Plus className="size-4" /> Widget
              </Button>
              <Button onClick={() => setEditing(false)}>Concluído</Button>
            </>
          ) : (
            <Button variant="ghost" onClick={() => setEditing(true)}>
              <SlidersHorizontal className="size-4" /> Editar painel
            </Button>
          ))
        }
      >
        {greeting()}, {me.name.split(' ')[0]}
      </PageTitle>

      {nothing ? (
        <Empty icon={<House className="size-8" strokeWidth={1.5} />}>Você ainda não tem telas liberadas. Fale com a administradora.</Empty>
      ) : (
        <>
          {me.role === 'admin' && !editing && <SetupGuide />}
          {error && <Alert>{error}</Alert>}
          {showFilters && data && (
            <div className="mb-5 flex flex-wrap items-center gap-2">
              <div role="tablist" aria-label="Período" className="grid w-full grid-cols-4 rounded-xl bg-tinta/[0.06] p-1 sm:inline-flex sm:w-auto">
                {DASHBOARD_PERIODS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    role="tab"
                    aria-selected={period === p}
                    onClick={() => setPeriod(p)}
                    className={`rounded-[9px] px-1.5 py-1.5 text-[13px] font-medium whitespace-nowrap transition duration-200 ease-apple sm:px-3 ${
                      period === p ? 'bg-white text-tinta shadow-sm' : 'text-tinta/55 hover:text-tinta'
                    }`}
                  >
                    <span className="sm:hidden">{SHORT_PERIOD[p]}</span>
                    <span className="hidden sm:inline">{DASHBOARD_PERIOD_LABELS[p]}</span>
                  </button>
                ))}
              </div>
              {data.professionals.length > 1 && !me.agendaOnly && (
                <select
                  aria-label="Profissional"
                  value={professionalId ?? ''}
                  onChange={(e) => setProfessionalId(e.target.value)}
                  className="h-10 rounded-xl bg-tinta/[0.06] px-3 text-[13px] font-medium text-tinta outline-none focus:ring-4 focus:ring-rosa/15"
                >
                  <option value="">Todas as profissionais</option>
                  {data.professionals.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          {editing && (
            <p className="mb-4 text-[13px] text-tinta/50">
              Arraste para mudar de lugar, escolha o tamanho embaixo de cada widget e toque em − para tirar.
            </p>
          )}

          {!data || !layout ? (
            <div className="grid auto-rows-[172px] grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4" aria-busy>
              {[...Array(6)].map((_, i) => (
                <div key={i} className={`animate-pulse rounded-[26px] bg-tinta/[0.05] ${i % 3 === 0 ? 'col-span-2' : ''}`} />
              ))}
            </div>
          ) : visible.length === 0 ? (
            <Empty icon={<SlidersHorizontal className="size-8" strokeWidth={1.5} />}>
              Seu painel está vazio. Toque em “Editar painel” e adicione widgets.
            </Empty>
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={collision}
              measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
              onDragStart={onDragStart}
              onDragOver={onDragOver}
              onDragEnd={onDragEnd}
              onDragCancel={() => setActiveId(null)}
            >
              <SortableContext items={visible.map((w) => w.kind)} strategy={() => null}>
                <div className="grid auto-rows-[172px] grid-flow-row-dense grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4" data-testid="painel">
                  {visible.map((w, i) => (
                    <Tile
                      key={w.kind}
                      widget={w}
                      index={i}
                      editing={editing}
                      onSize={(s) => setSize(w.kind, s)}
                      onRemove={() => remove(w.kind)}
                    >
                      {WIDGET_VIEWS[w.kind]({ data, size: w.size, me })}
                    </Tile>
                  ))}
                </div>
              </SortableContext>
              <DragOverlay dropAnimation={{ duration: 220, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' }}>
                {active && (
                  <div className="h-full scale-[1.03] rounded-[26px] bg-white shadow-float ring-1 ring-linha/80">
                    <div className="pointer-events-none h-full">{WIDGET_VIEWS[active.kind]({ data, size: active.size, me })}</div>
                  </div>
                )}
              </DragOverlay>
            </DndContext>
          )}
        </>
      )}

      {adding && (
        <Modal title="Adicionar widget" onClose={() => setAdding(false)}>
          <ul className="list-card">
            {hidden.map((k) => {
              const Icon = WIDGET_ICONS[k];
              return (
                <li key={k}>
                  <button type="button" onClick={() => add(k)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-tinta/[0.03]">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-rosa-claro/50 to-offwhite text-bordo">
                      <Icon className="size-5" strokeWidth={1.8} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{WIDGETS[k].title}</span>
                      <span className="block truncate text-sm text-tinta/50">{WIDGETS[k].description}</span>
                    </span>
                    <Plus className="size-5 text-bordo" />
                  </button>
                </li>
              );
            })}
          </ul>
        </Modal>
      )}
    </>
  );
}

function Tile({
  widget,
  index,
  editing,
  onSize,
  onRemove,
  children,
}: {
  widget: Widget;
  index: number;
  editing: boolean;
  onSize: (s: WidgetSize) => void;
  onRemove: () => void;
  children: ReactNode;
}) {
  const { setNodeRef, attributes, listeners, isDragging } = useSortable({ id: widget.kind });
  // Fora do modo de edição o teclado fica com os links do widget (Enter não vira arrastar).
  const { onKeyDown: keyListener, ...pointerListeners } = listeners ?? {};
  const onKeyDown = keyListener as KeyboardEventHandler<HTMLDivElement> | undefined;
  const stop = {
    onMouseDown: (e: SyntheticEvent) => e.stopPropagation(),
    onTouchStart: (e: SyntheticEvent) => e.stopPropagation(),
  };
  const info = WIDGETS[widget.kind];
  return (
    <div
      ref={setNodeRef}
      data-widget={widget.kind}
      {...pointerListeners}
      {...(editing ? { ...attributes, onKeyDown } : {})}
      aria-label={editing ? `${info.title}, arraste para mover` : undefined}
      className={`relative ${SPAN[widget.size]} touch-manipulation select-none ${editing ? 'cursor-grab' : ''}`}
      style={{ animationDelay: `${(index % 4) * -0.11}s` }}
    >
      <div
        className={`h-full overflow-hidden rounded-[26px] bg-white shadow-card ring-1 ring-linha/80 transition-opacity duration-150 ${
          isDragging ? 'opacity-30' : ''
        } ${editing && !isDragging ? 'animate-[tremer_0.32s_ease-in-out_infinite_alternate]' : ''}`}
        style={editing ? { animationDelay: `${(index % 4) * -0.11}s` } : undefined}
      >
        <div className={`h-full ${editing ? 'pointer-events-none' : ''}`}>{children}</div>
      </div>
      {editing && !isDragging && (
        <>
          <button
            type="button"
            {...stop}
            onClick={onRemove}
            aria-label={`Tirar ${info.title}`}
            className="absolute -top-2 -left-2 z-10 flex size-6 items-center justify-center rounded-full bg-tinta/70 text-white shadow backdrop-blur hover:bg-tinta"
          >
            <Minus className="size-3.5" strokeWidth={3} />
          </button>
          {info.sizes.length > 1 && (
            <div
              className="absolute bottom-2 left-1/2 z-10 flex -translate-x-1/2 rounded-full bg-tinta/75 p-0.5 shadow backdrop-blur"
              role="group"
              aria-label={`Tamanho de ${info.title}`}
              {...stop}
            >
              {info.sizes.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => onSize(s)}
                  aria-pressed={widget.size === s}
                  title={WIDGET_SIZE_LABELS[s]}
                  className={`h-6 min-w-7 rounded-full px-2 text-[11px] font-semibold uppercase transition ${
                    widget.size === s ? 'bg-white text-tinta' : 'text-white/80 hover:text-white'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
