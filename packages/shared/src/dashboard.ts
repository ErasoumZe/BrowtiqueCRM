import { z } from 'zod';
import type { Screen } from './screens';

/**
 * Painel inicial em widgets (estilo iPhone): cada pessoa escolhe quais aparecem,
 * o tamanho (pequeno, médio, grande) e a ordem, arrastando.
 */
export const WIDGET_SIZES = ['p', 'm', 'g'] as const;
export type WidgetSize = (typeof WIDGET_SIZES)[number];
export const WIDGET_SIZE_LABELS: Record<WidgetSize, string> = { p: 'Pequeno', m: 'Médio', g: 'Grande' };

export const WIDGET_KINDS = [
  'hoje',
  'vendas',
  'profissionais',
  'agenda',
  'leads',
  'galeria',
  'funil',
  'servicos',
  'aniversarios',
  'estoque',
  'atalhos',
] as const;
export type WidgetKind = (typeof WIDGET_KINDS)[number];

export interface WidgetInfo {
  title: string;
  description: string;
  sizes: WidgetSize[];
  /** Precisa de pelo menos uma destas telas liberadas. */
  screens: Screen[] | 'todas';
}

export const WIDGETS: Record<WidgetKind, WidgetInfo> = {
  hoje: { title: 'Hoje', description: 'Faturamento e atendimentos do dia', sizes: ['p', 'm'], screens: ['financeiro', 'agenda'] },
  vendas: { title: 'Vendas', description: 'Faturamento do período, dia a dia', sizes: ['m', 'g'], screens: ['financeiro'] },
  profissionais: { title: 'Desempenho da equipe', description: 'Faturamento, atendimentos e ocupação por profissional', sizes: ['m', 'g'], screens: ['financeiro', 'agenda'] },
  agenda: { title: 'Próximos agendamentos', description: 'Calendário e os próximos horários', sizes: ['p', 'm', 'g'], screens: ['agenda'] },
  leads: { title: 'Sem resposta', description: 'Clientes esperando resposta no WhatsApp', sizes: ['p', 'm'], screens: ['whatsapp'] },
  galeria: { title: 'Galeria', description: 'Fotos do studio e de antes e depois, trocando sozinhas', sizes: ['m', 'g'], screens: 'todas' },
  funil: { title: 'Funil', description: 'Quantas pessoas em cada etapa', sizes: ['p', 'm'], screens: ['funil'] },
  servicos: { title: 'Serviços mais vendidos', description: 'Ranking do período', sizes: ['m', 'g'], screens: ['financeiro'] },
  aniversarios: { title: 'Aniversários', description: 'Clientes fazendo aniversário nos próximos dias', sizes: ['p', 'm'], screens: ['clientes'] },
  estoque: { title: 'Estoque baixo', description: 'Produtos acabando', sizes: ['p', 'm'], screens: ['estoque'] },
  atalhos: { title: 'Atalhos', description: 'Acesso rápido às telas', sizes: ['m', 'g'], screens: 'todas' },
};

export const widgetSchema = z.object({ kind: z.enum(WIDGET_KINDS), size: z.enum(WIDGET_SIZES) });
export type Widget = z.infer<typeof widgetSchema>;
export const layoutSchema = z
  .array(widgetSchema)
  .max(WIDGET_KINDS.length)
  .refine((list) => new Set(list.map((w) => w.kind)).size === list.length, 'Cada widget aparece uma vez só.')
  .refine((list) => list.every((w) => WIDGETS[w.kind].sizes.includes(w.size)), 'Tamanho não disponível para este widget.');

/** Layout inicial (o que cada pessoa vê antes de personalizar). */
export const DEFAULT_LAYOUT: Widget[] = [
  { kind: 'hoje', size: 'p' },
  { kind: 'leads', size: 'p' },
  { kind: 'vendas', size: 'm' },
  { kind: 'agenda', size: 'g' },
  { kind: 'profissionais', size: 'm' },
  { kind: 'funil', size: 'p' },
  { kind: 'aniversarios', size: 'p' },
  { kind: 'galeria', size: 'm' },
  { kind: 'servicos', size: 'm' },
  { kind: 'estoque', size: 'p' },
  { kind: 'atalhos', size: 'm' },
];

export function canSeeWidget(kind: WidgetKind, screens: Screen[]): boolean {
  const need = WIDGETS[kind].screens;
  return need === 'todas' || need.some((s) => screens.includes(s));
}

export const DASHBOARD_PERIODS = ['semana', 'mes', '30d', 'ano'] as const;
export type DashboardPeriod = (typeof DASHBOARD_PERIODS)[number];
export const DASHBOARD_PERIOD_LABELS: Record<DashboardPeriod, string> = {
  semana: 'Esta semana',
  mes: 'Este mês',
  '30d': 'Últimos 30 dias',
  ano: 'Este ano',
};

export interface DashboardData {
  period: { key: DashboardPeriod; from: string; to: string; prevFrom: string; prevTo: string };
  professionalId: string | null;
  professionals: { id: string; name: string }[];
  /** Hoje (sempre o dia de hoje, independente do período). Dinheiro só com a tela Caixa. */
  today?: { revenueCents: number | null; appointments: number; done: number; next: { start: string; client: string; service: string } | null };
  sales?: {
    totalCents: number;
    prevTotalCents: number;
    count: number;
    ticketCents: number;
    /** Um ponto por dia (ou por mês, no período "ano"). */
    series: { label: string; date: string; cents: number }[];
    bucket: 'dia' | 'mes';
  };
  team?: { id: string; name: string; revenueCents: number | null; appointments: number; occupancyPct: number | null }[];
  services?: { name: string; count: number; revenueCents: number }[];
  agenda?: {
    /** Quantos horários por dia, no mês mostrado no calendário. */
    month: string;
    days: Record<string, number>;
    next: { id: string; date: string; start: string; client: string; service: string; professional: string; status: string }[];
  };
  leads?: { total: number; items: { conversationId: string; name: string; waitingSince: string; preview: string }[] };
  /** Fotos da galeria do studio (kind 'studio', clientId null, clientName = legenda ou álbum) e de antes e depois. */
  photos?: { id: string; url: string; clientId: string | null; clientName: string; kind: 'antes' | 'depois' | 'studio'; createdAt: string; /** A cliente autorizou o uso da imagem (só então dá para copiar). */ consent: boolean }[];
  funnel?: { name: string; stages: { name: string; color: string; count: number }[] };
  birthdays?: { id: string; name: string; date: string; age: number; inDays: number }[];
  lowStock?: { id: string; name: string; stock: number; minStock: number }[];
}

/** Variação em % entre dois valores (null quando não há base de comparação). */
export function deltaPct(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}
