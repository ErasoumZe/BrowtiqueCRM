import type { ReactNode } from 'react';

/** Cartão de um bloco no quadro. */
export function Block({
  selected,
  onSelect,
  badge,
  chip,
  icon,
  title,
  text,
  invalid,
}: {
  selected: boolean;
  onSelect: () => void;
  badge?: string;
  chip: string;
  icon: ReactNode;
  title: string;
  text: string;
  invalid?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      aria-pressed={selected}
      className={`flow-block relative w-56 shrink-0 rounded-2xl bg-white p-3 text-left shadow-card transition hover:-translate-y-0.5 ${
        selected ? 'ring-2 ring-bordo' : invalid ? 'ring-2 ring-rose-300' : 'ring-1 ring-linha/80'
      }`}
    >
      <span className="mb-1.5 flex items-center gap-2">
        {badge && <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-bordo text-[12px] font-semibold text-white">{badge}</span>}
        <span className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${chip}`}>{icon}</span>
        <span className="min-w-0 truncate text-sm font-semibold">{title}</span>
      </span>
      <span className="line-clamp-2 block text-[12.5px] leading-snug text-tinta/60">{text}</span>
    </button>
  );
}
