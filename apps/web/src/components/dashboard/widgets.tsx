import { addDays, deltaPct, todaySp, WIDGETS, type DashboardData, type Me, type WidgetKind, type WidgetSize } from '@browtique/shared';
import {
  Cake,
  CalendarDays,
  Camera,
  Columns3,
  House,
  MessageCircleWarning,
  Package,
  Sparkles,
  Sun,
  TrendingUp,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { formatShortDate } from '../../catalog';
import { buildMenu } from '../../menu';
import { MENU_ICONS } from '../Layout';
import { STAGE_COLOR } from '../funnel/stageUi';

const stageColor = (c: string) => STAGE_COLOR[c as keyof typeof STAGE_COLOR] ?? STAGE_COLOR.cinza;
import { BarChart, Delta, formatCents, formatCompact, HBar, Ring } from './charts';

const ICONS: Record<WidgetKind, LucideIcon> = {
  hoje: Sun,
  vendas: TrendingUp,
  profissionais: Users,
  agenda: CalendarDays,
  leads: MessageCircleWarning,
  galeria: Camera,
  funil: Columns3,
  servicos: Sparkles,
  aniversarios: Cake,
  estoque: Package,
  atalhos: House,
};

const LINKS: Partial<Record<WidgetKind, string>> = {
  vendas: '/caixa',
  agenda: '/agenda',
  leads: '/whatsapp',
  funil: '/funil',
  servicos: '/caixa',
  aniversarios: '/clientes',
  estoque: '/estoque',
  profissionais: '/caixa',
};

export interface WidgetProps {
  data: DashboardData;
  size: WidgetSize;
  me: Me;
}

function Shell({ kind, children, tone = 'claro' }: { kind: WidgetKind; children: ReactNode; tone?: 'claro' | 'alerta' }) {
  const Icon = ICONS[kind];
  const to = LINKS[kind];
  const title = (
    <span className="flex min-w-0 items-center gap-1.5">
      <Icon className={`size-[15px] shrink-0 ${tone === 'alerta' ? 'text-rose-700' : 'text-bordo'}`} strokeWidth={2} aria-hidden />
      <span className="truncate text-[13px] font-semibold tracking-tight text-tinta/80">{WIDGETS[kind].title}</span>
    </span>
  );
  return (
    <div className="flex h-full min-h-0 flex-col p-4">
      <div className="mb-2 flex shrink-0 items-center justify-between gap-2">
        {title}
        {to && (
          <Link to={to} className="shrink-0 text-[12px] font-medium text-bordo/80 hover:text-bordo">
            Ver
          </Link>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </div>
  );
}

function Quiet({ children }: { children: ReactNode }) {
  return <p className="m-auto text-center text-[13px] leading-snug text-tinta/45">{children}</p>;
}

const firstName = (name: string) => name.split(' ')[0] ?? name;

function dayLabel(date: string) {
  const today = todaySp();
  if (date === today) return 'Hoje';
  if (date === addDays(today, 1)) return 'Amanhã';
  return formatShortDate(date);
}

export function waitingFor(iso: string, now = Date.now()) {
  const min = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? '1 dia' : `${d} dias`;
}

// ---------------------------------------------------------------- Hoje
function Hoje({ data, size }: WidgetProps) {
  const t = data.today;
  if (!t) return <Shell kind="hoje"><Quiet>Sem dados</Quiet></Shell>;
  return (
    <Shell kind="hoje">
      <div className={`flex min-h-0 flex-1 ${size === 'p' ? 'flex-col justify-between' : 'items-center gap-5'}`}>
        <div className="flex items-center gap-3">
          <Ring value={t.done} total={t.appointments} size={size === 'p' ? 48 : 64}>
            <span className="text-[12px] font-semibold tabular-nums">
              {t.done}/{t.appointments}
            </span>
          </Ring>
          <div className="min-w-0">
            {t.revenueCents !== null ? (
              <>
                <p className="truncate text-[22px] leading-none font-semibold tracking-tight tabular-nums">{formatCompact(t.revenueCents)}</p>
                <p className="mt-1 text-[11px] text-tinta/50">recebido hoje</p>
              </>
            ) : (
              <>
                <p className="text-[22px] leading-none font-semibold tabular-nums">{t.appointments}</p>
                <p className="mt-1 text-[11px] text-tinta/50">horários hoje</p>
              </>
            )}
          </div>
        </div>
        <div className="min-w-0 text-[12px] leading-snug">
          {t.next ? (
            <>
              <span className="text-tinta/50">Próximo · </span>
              <span className="font-semibold tabular-nums">{t.next.start}</span>{' '}
              <span className="text-tinta/80">{t.next.client}</span>
              {size !== 'p' && <span className="block truncate text-tinta/50">{t.next.service}</span>}
            </>
          ) : (
            <span className="text-tinta/45">Nada mais por hoje</span>
          )}
        </div>
      </div>
    </Shell>
  );
}

// ---------------------------------------------------------------- Vendas
function Vendas({ data, size }: WidgetProps) {
  const s = data.sales;
  if (!s) return <Shell kind="vendas"><Quiet>Sem dados</Quiet></Shell>;
  const points = s.series.map((p) => ({ key: p.date, label: p.label, value: p.cents }));
  return (
    <Shell kind="vendas">
      <div className="flex shrink-0 flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <div>
          <p className="text-[26px] leading-none font-semibold tracking-tight tabular-nums">{formatCents(s.totalCents)}</p>
          <div className="mt-1.5">
            <Delta pct={deltaPct(s.totalCents, s.prevTotalCents)} />
          </div>
        </div>
        <div className={`flex gap-4 text-right ${size === 'm' ? 'max-sm:hidden' : ''}`}>
          <Stat label="Pagamentos" value={String(s.count)} />
          <Stat label="Ticket médio" value={formatCents(s.ticketCents)} />
        </div>
      </div>
      <div className="mt-3 min-h-0 flex-1">
        {s.totalCents === 0 ? <Quiet>Nenhuma venda no período ainda</Quiet> : <BarChart points={points} />}
      </div>
    </Shell>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[11px] text-tinta/50">{label}</p>
      <p className="text-[15px] font-semibold tabular-nums">{value}</p>
    </div>
  );
}

// ---------------------------------------------------------------- Equipe
function Profissionais({ data, size }: WidgetProps) {
  const team = data.team ?? [];
  if (team.length === 0) return <Shell kind="profissionais"><Quiet>Nenhuma profissional cadastrada</Quiet></Shell>;
  const money = team[0]!.revenueCents !== null;
  const max = Math.max(...team.map((t) => (money ? t.revenueCents! : t.appointments)));
  const rows = team.slice(0, size === 'g' ? 8 : 3);
  return (
    <Shell kind="profissionais">
      <ul className={`min-h-0 flex-1 overflow-y-auto ${size === 'g' ? 'space-y-3.5' : 'space-y-2'}`}>
        {rows.map((t) => (
          <li key={t.id} className="text-[12px]">
            <div className="mb-1 flex items-baseline justify-between gap-2">
              <span className="truncate font-medium text-tinta/85">{t.name}</span>
              <span className="shrink-0 tabular-nums text-tinta/60">
                {money && <span className="font-semibold text-tinta">{formatCents(t.revenueCents!)} · </span>}
                {t.appointments} atend.
                {t.occupancyPct !== null && <> · {t.occupancyPct}% ocup.</>}
              </span>
            </div>
            <HBar value={money ? t.revenueCents! : t.appointments} max={max} />
          </li>
        ))}
      </ul>
      {size === 'g' && <p className="mt-2 shrink-0 text-[11px] text-tinta/40">Ocupação = horas agendadas ÷ horas de expediente no período.</p>}
    </Shell>
  );
}

// ---------------------------------------------------------------- Agenda
const WEEK = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const monthName = new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' });

function MiniCalendar({ month, days }: { month: string; days: Record<string, number> }) {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const total = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const today = todaySp();
  const max = Math.max(1, ...Object.values(days));
  const cells: (number | null)[] = [...Array<null>(first).fill(null), ...Array.from({ length: total }, (_, i) => i + 1)];
  return (
    <div className="shrink-0 select-none">
      <p className="mb-1 text-[12px] font-semibold capitalize text-rose-700">{monthName.format(new Date(Date.UTC(y, m - 1, 1)))}</p>
      <div className="grid grid-cols-7 gap-y-0.5 text-center text-[10px]">
        {WEEK.map((d, i) => (
          <span key={i} className="font-medium text-tinta/35">
            {d}
          </span>
        ))}
        {cells.map((d, i) => {
          if (d === null) return <span key={i} />;
          const date = `${month}-${String(d).padStart(2, '0')}`;
          const n = days[date] ?? 0;
          const isToday = date === today;
          return (
            <span key={i} className="flex flex-col items-center" title={n ? `${n} horário${n > 1 ? 's' : ''}` : undefined}>
              <span
                className={`flex size-[19px] items-center justify-center rounded-full tabular-nums ${
                  isToday ? 'bg-bordo font-semibold text-white' : date < today ? 'text-tinta/35' : 'text-tinta/80'
                }`}
              >
                {d}
              </span>
              <span className="mt-px size-[4px] rounded-full bg-rosa" style={{ opacity: n ? 0.35 + (n / max) * 0.65 : 0 }} />
            </span>
          );
        })}
      </div>
    </div>
  );
}

function Agenda({ data, size }: WidgetProps) {
  const a = data.agenda;
  if (!a) return <Shell kind="agenda"><Quiet>Sem dados</Quiet></Shell>;
  const list = a.next.slice(0, size === 'p' ? 3 : size === 'm' ? 4 : 8);
  const items = (
    <ul className="min-h-0 flex-1 space-y-1.5 overflow-hidden">
      {list.length === 0 && <Quiet>Nenhum horário marcado</Quiet>}
      {list.map((n) => (
        <li key={n.id} className="flex gap-2 rounded-xl bg-offwhite/70 px-2.5 py-1.5">
          <span className="w-[3px] shrink-0 rounded-full bg-rosa" aria-hidden />
          <span className="min-w-0 flex-1 text-[12px] leading-tight">
            <span className="block truncate font-medium">{size === 'p' ? firstName(n.client) : n.client}</span>
            <span className="block truncate text-tinta/50">
              {dayLabel(n.date)} · {n.start}
              {size !== 'p' && <> · {n.service}</>}
              {size === 'g' && <> · {n.professional}</>}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
  if (size === 'p') return <Shell kind="agenda">{items}</Shell>;
  return (
    <Shell kind="agenda">
      <div className="flex min-h-0 flex-1 gap-4">
        <div className={size === 'm' ? 'w-[46%] max-sm:hidden' : 'w-1/2'}>
          <MiniCalendar month={a.month} days={a.days} />
        </div>
        {items}
      </div>
    </Shell>
  );
}

// ---------------------------------------------------------------- Leads sem resposta
function Leads({ data, size }: WidgetProps) {
  const l = data.leads;
  if (!l) return <Shell kind="leads"><Quiet>Sem dados</Quiet></Shell>;
  if (l.total === 0)
    return (
      <Shell kind="leads">
        <Quiet>
          <span className="mb-1 block text-2xl">✓</span>Ninguém esperando resposta
        </Quiet>
      </Shell>
    );
  const first = l.items[0]!;
  return (
    <Shell kind="leads" tone="alerta">
      {size === 'p' ? (
        <Link to={`/whatsapp/${first.conversationId}`} className="flex min-h-0 flex-1 flex-col justify-between">
          <div>
            <p className="text-[34px] leading-none font-semibold tabular-nums text-rose-800">{l.total}</p>
            <p className="mt-1 text-[12px] text-tinta/55">{l.total === 1 ? 'cliente esperando' : 'clientes esperando'}</p>
          </div>
          <p className="truncate text-[12px]">
            <span className="font-medium">{firstName(first.name)}</span> <span className="text-tinta/50">há {waitingFor(first.waitingSince)}</span>
          </p>
        </Link>
      ) : (
        <ul className="min-h-0 flex-1 space-y-1 overflow-hidden">
          {l.items.slice(0, 3).map((i) => (
            <li key={i.conversationId}>
              <Link to={`/whatsapp/${i.conversationId}`} className="flex items-center gap-2 rounded-xl px-1.5 py-1 hover:bg-tinta/[0.04]">
                <span className="size-2 shrink-0 rounded-full bg-rose-600" aria-hidden />
                <span className="min-w-0 flex-1 text-[12px] leading-tight">
                  <span className="block truncate font-medium">{i.name}</span>
                  <span className="block truncate text-tinta/50">{i.preview || 'Mídia'}</span>
                </span>
                <span className="shrink-0 text-[11px] font-medium tabular-nums text-rose-800">há {waitingFor(i.waitingSince)}</span>
              </Link>
            </li>
          ))}
          {l.total > 3 && <li className="px-1.5 text-[11px] text-tinta/45">e mais {l.total - 3}</li>}
        </ul>
      )}
    </Shell>
  );
}

// ---------------------------------------------------------------- Galeria
function Galeria({ data, size }: WidgetProps) {
  const photos = data.photos ?? [];
  if (photos.length === 0) return <Shell kind="galeria"><Quiet>As fotos de antes e depois aparecem aqui</Quiet></Shell>;
  const shown = photos.slice(0, size === 'g' ? 9 : 4);
  return (
    <Shell kind="galeria">
      <div className={`grid min-h-0 flex-1 gap-1.5 ${size === 'g' ? 'grid-cols-3 grid-rows-3' : 'grid-cols-4'}`}>
        {shown.map((p) => (
          <Link
            key={p.id}
            to={`/ficha-clinica/${p.clientId}`}
            className="group relative min-h-0 overflow-hidden rounded-xl bg-offwhite"
            title={`${p.clientName} · ${p.kind}`}
          >
            <img src={p.url} alt={`${p.clientName}, ${p.kind}`} loading="lazy" className="size-full object-cover transition duration-500 ease-apple group-hover:scale-105" />
            <span className="absolute bottom-1 left-1 rounded-full bg-black/45 px-1.5 text-[9px] font-medium text-white backdrop-blur">
              {p.kind}
            </span>
          </Link>
        ))}
      </div>
    </Shell>
  );
}

// ---------------------------------------------------------------- Funil
function Funil({ data, size }: WidgetProps) {
  const f = data.funnel;
  if (!f) return <Shell kind="funil"><Quiet>Sem funil</Quiet></Shell>;
  const total = f.stages.reduce((s, x) => s + x.count, 0);
  return (
    <Shell kind="funil">
      <p className="shrink-0 text-[26px] leading-none font-semibold tabular-nums">
        {total} <span className="text-[12px] font-normal text-tinta/50">em andamento</span>
      </p>
      <div className="mt-2.5 flex h-2.5 shrink-0 gap-[2px] overflow-hidden rounded-full bg-tinta/[0.06]">
        {total > 0 &&
          f.stages.filter((s) => s.count > 0).map((s) => (
            <span key={s.name} className={stageColor(s.color).bar} style={{ flexGrow: s.count }} title={`${s.name}: ${s.count}`} />
          ))}
      </div>
      <ul className={`mt-2.5 min-h-0 flex-1 overflow-hidden text-[12px] ${size === 'm' ? 'grid grid-cols-2 content-start gap-x-4 gap-y-1' : 'space-y-0.5'}`}>
        {f.stages.slice(0, size === 'm' ? 8 : 3).map((s) => (
          <li key={s.name} className="flex items-center gap-1.5">
            <span className={`size-2 shrink-0 rounded-full ${stageColor(s.color).dot}`} aria-hidden />
            <span className="min-w-0 flex-1 truncate text-tinta/70">{s.name}</span>
            <span className="font-semibold tabular-nums">{s.count}</span>
          </li>
        ))}
      </ul>
    </Shell>
  );
}

// ---------------------------------------------------------------- Serviços
function Servicos({ data, size }: WidgetProps) {
  const list = (data.services ?? []).slice(0, size === 'g' ? 6 : 3);
  if (list.length === 0) return <Shell kind="servicos"><Quiet>Nenhum serviço pago no período</Quiet></Shell>;
  const max = list[0]!.revenueCents;
  return (
    <Shell kind="servicos">
      <ol className={`min-h-0 flex-1 overflow-hidden ${size === 'g' ? 'space-y-3' : 'space-y-2'}`}>
        {list.map((s, i) => (
          <li key={s.name} className="text-[12px]">
            <div className="mb-1 flex items-baseline justify-between gap-2">
              <span className="truncate">
                <span className="mr-1.5 text-tinta/35 tabular-nums">{i + 1}</span>
                <span className="font-medium text-tinta/85">{s.name}</span>
              </span>
              <span className="shrink-0 tabular-nums text-tinta/60">
                <span className="font-semibold text-tinta">{formatCents(s.revenueCents)}</span> · {s.count}×
              </span>
            </div>
            <HBar value={s.revenueCents} max={max} />
          </li>
        ))}
      </ol>
    </Shell>
  );
}

// ---------------------------------------------------------------- Aniversários
function Aniversarios({ data, size }: WidgetProps) {
  const list = (data.birthdays ?? []).slice(0, size === 'p' ? 3 : 4);
  if (list.length === 0) return <Shell kind="aniversarios"><Quiet>Nenhum aniversário nos próximos 7 dias</Quiet></Shell>;
  return (
    <Shell kind="aniversarios">
      <ul className="min-h-0 flex-1 space-y-1 overflow-hidden">
        {list.map((b) => (
          <li key={b.id}>
            <Link to={`/clientes/${b.id}`} className="flex items-center gap-2 rounded-lg py-0.5 text-[12px] hover:bg-tinta/[0.04]">
              <span className="min-w-0 flex-1 truncate font-medium">{size === 'p' ? firstName(b.name) : b.name}</span>
              <span className={`shrink-0 tabular-nums ${b.inDays === 0 ? 'font-semibold text-bordo' : 'text-tinta/50'}`}>
                {b.inDays === 0 ? 'hoje 🎉' : b.inDays === 1 ? 'amanhã' : `em ${b.inDays} dias`}
                {size !== 'p' && <> · {b.age} anos</>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Shell>
  );
}

// ---------------------------------------------------------------- Estoque
function Estoque({ data, size }: WidgetProps) {
  const list = (data.lowStock ?? []).slice(0, size === 'p' ? 3 : 4);
  if (list.length === 0) return <Shell kind="estoque"><Quiet>Estoque em dia</Quiet></Shell>;
  return (
    <Shell kind="estoque">
      <ul className="min-h-0 flex-1 space-y-1.5 overflow-hidden">
        {list.map((p) => (
          <li key={p.id} className="flex items-center gap-2 text-[12px]">
            <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
            <span className={`shrink-0 rounded-full px-2 py-px font-semibold tabular-nums ${p.stock <= 0 ? 'bg-rose-500/12 text-rose-800' : 'bg-amber-500/15 text-amber-900'}`}>
              {p.stock} / {p.minStock}
            </span>
          </li>
        ))}
      </ul>
      {size !== 'p' && <p className="mt-1 shrink-0 text-[11px] text-tinta/40">Quantidade atual / mínima</p>}
    </Shell>
  );
}

// ---------------------------------------------------------------- Atalhos
function Atalhos({ me, size }: WidgetProps) {
  const items = buildMenu(me).filter((m) => m.to !== '/');
  if (items.length === 0) return <Shell kind="atalhos"><Quiet>Nenhuma tela liberada</Quiet></Shell>;
  return (
    <Shell kind="atalhos">
      <ul className={`grid min-h-0 flex-1 content-start gap-x-2 gap-y-3 ${size === 'g' ? 'grid-cols-4' : 'grid-cols-4 sm:grid-cols-5'}`}>
        {items.slice(0, size === 'g' ? 12 : 5).map((item) => {
          const Icon = MENU_ICONS[item.to] ?? House;
          return (
            <li key={item.to}>
              <Link to={item.to} className="group flex flex-col items-center gap-1 text-center">
                <span className="flex size-11 items-center justify-center rounded-[13px] bg-gradient-to-br from-rosa-claro/60 to-offwhite text-bordo shadow-sm transition duration-200 ease-apple group-hover:-translate-y-0.5">
                  <Icon className="size-5" strokeWidth={1.8} />
                </span>
                <span className="w-full truncate text-[10.5px] text-tinta/70">{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </Shell>
  );
}

export const WIDGET_VIEWS: Record<WidgetKind, (p: WidgetProps) => ReactNode> = {
  hoje: Hoje,
  vendas: Vendas,
  profissionais: Profissionais,
  agenda: Agenda,
  leads: Leads,
  galeria: Galeria,
  funil: Funil,
  servicos: Servicos,
  aniversarios: Aniversarios,
  estoque: Estoque,
  atalhos: Atalhos,
};

export { ICONS as WIDGET_ICONS };
