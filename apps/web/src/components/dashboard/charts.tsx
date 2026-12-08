import { formatCents } from '@browtique/shared';
import { useState, type ReactNode } from 'react';

const compact = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 });
export const formatCompact = (cents: number) => compact.format(cents / 100).replace(/ /g, ' ');
export { formatCents };

/** Variação contra o período anterior: seta + %, em tinta (nunca só cor). */
export function Delta({ pct, label = 'vs. período anterior' }: { pct: number | null; label?: string }) {
  if (pct === null) return <span className="text-[12px] text-tinta/40">sem comparação</span>;
  const up = pct >= 0;
  return (
    <span className="inline-flex items-center gap-1 text-[12px] text-tinta/60">
      <span
        className={`inline-flex items-center rounded-full px-1.5 py-px font-semibold ${up ? 'bg-emerald-500/12 text-emerald-800' : 'bg-rose-500/12 text-rose-800'}`}
      >
        {up ? '▲' : '▼'} {Math.abs(pct)}%
      </span>
      <span className="truncate">{label}</span>
    </span>
  );
}

/**
 * Barras verticais finas (≤24px, topo arredondado de 4px) com grade discreta e dica ao passar o mouse.
 * Uma série só: o título do widget já diz o que é, sem legenda.
 */
export function BarChart({
  points,
  format = formatCents,
  ticks = 3,
}: {
  points: { label: string; value: number; key: string }[];
  format?: (v: number) => string;
  ticks?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...points.map((p) => p.value));
  const labelEvery = Math.max(1, Math.ceil(points.length / 6));
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="relative min-h-0 flex-1">
        {Array.from({ length: ticks }, (_, i) => {
          const y = (i / (ticks - 1)) * 100;
          return (
            <div key={i} className="absolute inset-x-0 border-t border-tinta/[0.07]" style={{ top: `${y}%` }}>
              {i === 0 && (
                <span className="absolute -top-2 right-0 bg-white pl-1 text-[10px] text-tinta/40 tabular-nums">{formatCompact(max)}</span>
              )}
            </div>
          );
        })}
        <div className="absolute inset-0 flex items-end gap-[2px]" onMouseLeave={() => setHover(null)}>
          {points.map((p, i) => (
            <div
              key={p.key}
              className="group relative flex h-full min-w-0 flex-1 items-end justify-center"
              onMouseEnter={() => setHover(i)}
              aria-label={`${p.label}: ${format(p.value)}`}
              role="img"
            >
              <div
                className={`w-full max-w-[24px] rounded-t-[4px] transition-colors duration-150 ${hover === i ? 'bg-bordo' : 'bg-rosa'}`}
                style={{ height: p.value ? `${Math.max(2, (p.value / max) * 100)}%` : '2px', opacity: p.value ? 1 : 0.25 }}
              />
              {hover === i && (
                <div
                  className="pointer-events-none absolute bottom-full z-20 mb-1 whitespace-nowrap rounded-lg bg-tinta px-2 py-1 text-[11px] text-white shadow-float"
                  style={{ left: '50%', transform: `translateX(${i < points.length / 4 ? '-15%' : i > (points.length * 3) / 4 ? '-85%' : '-50%'})` }}
                >
                  <span className="text-white/60">{p.label}</span> <span className="font-semibold tabular-nums">{format(p.value)}</span>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="mt-1.5 flex gap-[2px] text-[10px] text-tinta/40">
        {points.map((p, i) => (
          <span key={p.key} className="min-w-0 flex-1 overflow-visible text-center whitespace-nowrap">
            {i % labelEvery === 0 ? p.label : ''}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Barra horizontal fina para rankings. */
export function HBar({ value, max, className = 'bg-rosa' }: { value: number; max: number; className?: string }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-tinta/[0.06]">
      <div className={`h-full rounded-full ${className}`} style={{ width: `${max ? Math.max(2, (value / max) * 100) : 0}%` }} />
    </div>
  );
}

/** Anel de progresso (feito/total), estilo Atividade do iPhone. */
export function Ring({ value, total, size = 56, children }: { value: number; total: number; size?: number; children?: ReactNode }) {
  const r = (size - 8) / 2;
  const c = 2 * Math.PI * r;
  const pct = total ? Math.min(1, value / total) : 0;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={6} className="stroke-tinta/[0.07]" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={6}
          strokeLinecap="round"
          className="stroke-bordo transition-[stroke-dashoffset] duration-700 ease-apple"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">{children}</div>
    </div>
  );
}
