import { formatCents, fromMinutes, toMinutes, type Product } from '@browtique/shared';
import { Package, Plus, Scissors, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../api';
import type { Catalog } from '../../catalog';

export interface ExtraService {
  serviceId: string;
  durationMin: number | null;
}
export interface ProductLine {
  productId: string;
  quantity: number;
}

const DURATIONS = [15, 20, 30, 40, 45, 60, 75, 90, 120, 150, 180];
const label = (m: number) => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)}h${m % 60}` : `${m / 60}h`);
const select =
  'h-10 min-w-0 rounded-xl border border-linha bg-white px-2.5 text-[14px] outline-none focus:border-rosa focus:ring-4 focus:ring-rosa/15';

/**
 * Mais serviços na mesma visita: cada um entra logo depois do anterior, com a mesma profissional.
 * `startsAt` é quando o primeiro termina (para mostrar o horário de cada um).
 */
export function ExtraServices({
  catalog,
  professionalId,
  startsAt,
  value,
  onChange,
}: {
  catalog: Catalog;
  professionalId: string;
  startsAt: string | null;
  value: ExtraService[];
  onChange: (v: ExtraService[]) => void;
}) {
  const professional = catalog.professionals.find((p) => p.id === professionalId);
  const services = catalog.services.filter((s) => s.active && professional?.serviceIds.includes(s.id));
  const set = (i: number, patch: Partial<ExtraService>) => onChange(value.map((v, k) => (k === i ? { ...v, ...patch } : v)));
  let cursor = startsAt ? toMinutes(startsAt) : null;
  return (
    <div className="mb-4">
      {value.map((extra, i) => {
        const service = catalog.services.find((s) => s.id === extra.serviceId);
        const minutes = extra.durationMin ?? service?.durationMin ?? 0;
        const from = cursor;
        if (cursor !== null) cursor += minutes;
        return (
          <div key={i} className="mb-2 rounded-2xl bg-fundo p-3">
            <div className="mb-2 flex items-center justify-between text-sm">
              <span className="font-medium text-tinta/80">
                {i + 2}º serviço{from !== null && minutes ? ` · ${fromMinutes(from)}–${fromMinutes(from + minutes)}` : ''}
              </span>
              <button type="button" onClick={() => onChange(value.filter((_, k) => k !== i))} aria-label="Tirar serviço" className="rounded-full p-1 text-tinta/40 hover:bg-white hover:text-bordo">
                <X className="size-4" />
              </button>
            </div>
            <div className="flex gap-2">
              <select
                aria-label={`${i + 2}º serviço`}
                value={extra.serviceId}
                onChange={(e) => set(i, { serviceId: e.target.value, durationMin: null })}
                className={`${select} flex-1`}
              >
                <option value="">Escolha o serviço</option>
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Duração"
                value={minutes || ''}
                onChange={(e) => set(i, { durationMin: Number(e.target.value) })}
                className={`${select} w-28`}
                disabled={!extra.serviceId}
              >
                {[...new Set([service?.durationMin, ...DURATIONS].filter((m): m is number => Boolean(m)))]
                  .sort((a, b) => a - b)
                  .map((m) => (
                    <option key={m} value={m}>
                      {label(m)}
                      {m === service?.durationMin ? ' (padrão)' : ''}
                    </option>
                  ))}
              </select>
            </div>
          </div>
        );
      })}
      <button
        type="button"
        disabled={!professionalId || value.length >= 5}
        onClick={() => onChange([...value, { serviceId: '', durationMin: null }])}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-bordo hover:text-bordo-escuro disabled:opacity-40"
      >
        <Plus className="size-4" /> <Scissors className="size-3.5" /> Adicionar serviço
      </button>
    </div>
  );
}

/** Produtos que ela vai levar: ficam no horário; a venda (caixa e estoque) é registrada depois, no próprio horário. */
export function ProductsPicker({ value, onChange }: { value: ProductLine[]; onChange: (v: ProductLine[]) => void }) {
  const [products, setProducts] = useState<Product[] | null>(null);
  useEffect(() => {
    api<Product[]>('/products')
      .then((list) => setProducts(list.filter((p) => p.active)))
      .catch(() => setProducts([]));
  }, []);
  const none = products !== null && products.length === 0;
  const set = (i: number, patch: Partial<ProductLine>) => onChange(value.map((v, k) => (k === i ? { ...v, ...patch } : v)));
  const total = value.reduce((sum, l) => sum + (products?.find((p) => p.id === l.productId)?.priceCents ?? 0) * l.quantity, 0);
  return (
    <div className="mb-4">
      {value.map((line, i) => (
        <div key={i} className="mb-2 flex items-center gap-2 rounded-2xl bg-fundo p-2.5">
          <Package className="size-4 shrink-0 text-tinta/40" />
          <select aria-label="Produto" value={line.productId} onChange={(e) => set(i, { productId: e.target.value })} className={`${select} flex-1`}>
            <option value="">Escolha o produto</option>
            {(products ?? [])
              .filter((p) => p.id === line.productId || !value.some((v) => v.productId === p.id))
              .map((p) => (
                <option key={p.id} value={p.id} disabled={p.trackStock && p.stock <= 0}>
                  {p.name} · {formatCents(p.priceCents)}
                  {p.trackStock && p.stock <= 0 ? ' (sem estoque)' : ''}
                </option>
              ))}
          </select>
          <input
            type="number"
            min={1}
            max={99}
            aria-label="Quantidade"
            value={line.quantity}
            onChange={(e) => set(i, { quantity: Math.max(1, Math.min(99, Number(e.target.value) || 1)) })}
            className={`${select} w-16 text-center`}
          />
          <button type="button" onClick={() => onChange(value.filter((_, k) => k !== i))} aria-label="Tirar produto" className="rounded-full p-1 text-tinta/40 hover:bg-white hover:text-bordo">
            <X className="size-4" />
          </button>
        </div>
      ))}
      <div className="flex items-center justify-between">
        <button
          type="button"
          disabled={value.length >= 20 || none}
          title={none ? 'Cadastre os produtos na tela Produtos' : undefined}
          onClick={() => onChange([...value, { productId: '', quantity: 1 }])}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-bordo hover:text-bordo-escuro disabled:opacity-40"
        >
          <Plus className="size-4" /> <Package className="size-3.5" /> Adicionar produto
        </button>
        {none && <span className="text-xs text-tinta/45">Nenhum produto cadastrado (tela Produtos).</span>}
        {total > 0 && <span className="text-sm text-tinta/60">Produtos: {formatCents(total)}</span>}
      </div>
    </div>
  );
}
