import { formatCents, timeInStage, type Deal, type Funnel } from '@browtique/shared';
import { ChevronDown, Columns3, Plus } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../../api';
import { STAGE_COLOR } from './stageUi';

/**
 * Pastinha do funil dentro da conversa (como no WaSeller): mostra em que aba a cliente está em CADA funil
 * e troca com um clique. Dá para colocar a mesma cliente em vários funis (uma etapa em cada).
 */
export function StageBar({ phone, name }: { phone: string; name: string }) {
  const [funnels, setFunnels] = useState<Funnel[] | null>(null);
  const [deals, setDeals] = useState<Deal[] | null>(null);
  // Qual menu está aberto: o de um funil (trocar etapa) ou "novo" (colocar em outro funil).
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const [f, d] = await Promise.all([api<Funnel[]>('/funnels'), api<Deal[]>(`/deals?phone=${encodeURIComponent(phone)}`)]);
      setFunnels(f);
      setDeals(d);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [phone]);
  useEffect(() => void load(), [load]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(null);
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  if (!funnels || !deals || funnels.length === 0) return null;
  // Funil principal primeiro.
  const ordered = [...funnels].sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  const inFunnels = ordered.filter((f) => deals.some((d) => d.funnelId === f.id));
  const outFunnels = ordered.filter((f) => !deals.some((d) => d.funnelId === f.id));

  async function moveTo(funnel: Funnel, stageId: string) {
    setOpen(null);
    setError(null);
    const deal = deals?.find((d) => d.funnelId === funnel.id);
    try {
      if (deal) await api(`/deals/${deal.id}/move`, { method: 'POST', body: { stageId } });
      else await api(`/funnels/${funnel.id}/deals`, { method: 'POST', body: { phone, name, stageId } });
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const menu = (funnel: Funnel, currentStageId: string | null, showTitle: boolean) => (
    <div key={funnel.id}>
      {showTitle && <p className="px-3 pt-1.5 pb-1 text-[11px] font-semibold tracking-wide text-tinta/45 uppercase">{funnel.name}</p>}
      {funnel.stages.map((s) => (
        <button
          key={s.id}
          type="button"
          role="menuitemradio"
          aria-checked={s.id === currentStageId}
          onClick={() => void moveTo(funnel, s.id)}
          className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm hover:bg-tinta/[0.05] ${s.id === currentStageId ? 'font-semibold' : ''}`}
        >
          <span className={`size-2.5 rounded-full ${STAGE_COLOR[s.color].dot}`} aria-hidden />
          {s.name}
        </button>
      ))}
    </div>
  );
  const box2 = 'absolute top-full left-0 z-30 mt-1 max-h-[60dvh] w-64 overflow-y-auto rounded-2xl bg-white p-1.5 shadow-float ring-1 ring-linha';

  return (
    <div ref={box} className="relative flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-linha/70 bg-white/95 px-3 py-1.5 text-[12.5px]">
      <Columns3 className="size-3.5 text-tinta/40" aria-hidden />
      <span className="text-tinta/50">Atendimento:</span>

      {inFunnels.map((f) => {
        const deal = deals.find((d) => d.funnelId === f.id)!;
        const stage = f.stages.find((s) => s.id === deal.stageId);
        return (
          <span key={f.id} className="relative inline-flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setOpen(open === f.id ? null : f.id)}
              aria-expanded={open === f.id}
              aria-label={f.isDefault ? 'Etapa no funil' : `Etapa no funil ${f.name}`}
              title={f.name}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 font-medium transition ${
                stage ? STAGE_COLOR[stage.color].soft : 'bg-tinta/[0.06] text-tinta/60'
              }`}
            >
              {inFunnels.length > 1 || !f.isDefault ? <span className="font-normal opacity-70">{f.name} ›</span> : null}
              {stage?.name ?? 'Sem etapa'}
              <span className="font-normal opacity-70">· {timeInStage(deal.stageEnteredAt)}</span>
              <ChevronDown className="size-3.5" />
            </button>
            {deal.valueCents !== null && <span className="text-tinta/55 tabular-nums">{formatCents(deal.valueCents)}</span>}
            {open === f.id && (
              <div role="menu" className={box2}>
                {menu(f, deal.stageId, false)}
              </div>
            )}
          </span>
        );
      })}

      {outFunnels.length > 0 && (
        <span className="relative">
          <button
            type="button"
            onClick={() => setOpen(open === 'novo' ? null : 'novo')}
            aria-expanded={open === 'novo'}
            aria-label={inFunnels.length ? 'Colocar em outro funil' : 'Etapa no funil'}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-tinta/[0.06] px-2.5 py-0.5 font-medium text-tinta/60 transition hover:text-tinta"
          >
            <Plus className="size-3.5" /> {inFunnels.length ? 'Outro funil' : 'Adicionar ao funil'}
            <ChevronDown className="size-3.5" />
          </button>
          {open === 'novo' && (
            <div role="menu" className={box2}>
              {outFunnels.map((f) => menu(f, null, outFunnels.length > 1 || inFunnels.length > 0))}
            </div>
          )}
        </span>
      )}

      <Link to="/funil" className="ml-auto shrink-0 text-tinta/45 hover:text-bordo">
        Abrir funil
      </Link>
      {error && <span className="w-full text-bordo">{error}</span>}
    </div>
  );
}
