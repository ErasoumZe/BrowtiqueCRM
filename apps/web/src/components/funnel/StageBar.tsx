import { formatCents, timeInStage, type Deal, type Funnel } from '@browtique/shared';
import { ChevronDown, Columns3, Plus } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../../api';
import { STAGE_COLOR } from './stageUi';

/** Etapa do funil dentro da conversa: mostra onde a cliente está e troca com um clique. */
export function StageBar({ phone, name }: { phone: string; name: string }) {
  const [funnels, setFunnels] = useState<Funnel[] | null>(null);
  const [deals, setDeals] = useState<Deal[] | null>(null);
  const [open, setOpen] = useState(false);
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
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  if (!funnels || !deals) return null;
  const main = funnels.find((f) => f.isDefault) ?? funnels[0];
  if (!main) return null;
  const deal = deals.find((d) => d.funnelId === main.id) ?? null;
  const stage = deal ? main.stages.find((s) => s.id === deal.stageId) : null;

  async function moveTo(stageId: string) {
    setOpen(false);
    setError(null);
    try {
      if (deal) await api(`/deals/${deal.id}/move`, { method: 'POST', body: { stageId } });
      else await api(`/funnels/${main!.id}/deals`, { method: 'POST', body: { phone, name, stageId } });
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div ref={box} className="relative flex shrink-0 items-center gap-2 border-b border-linha/70 bg-white/95 px-3 py-1.5 text-[12.5px]">
      <Columns3 className="size-3.5 text-tinta/40" aria-hidden />
      <span className="text-tinta/50">{main.name}:</span>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="Etapa no funil"
        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 font-medium transition ${
          stage ? STAGE_COLOR[stage.color].soft : 'bg-tinta/[0.06] text-tinta/60'
        }`}
      >
        {stage ? (
          <>
            {stage.name}
            <span className="font-normal opacity-70">· {timeInStage(deal!.stageEnteredAt)}</span>
          </>
        ) : (
          <>
            <Plus className="size-3.5" /> Adicionar ao funil
          </>
        )}
        <ChevronDown className="size-3.5" />
      </button>
      {deal?.valueCents !== null && deal?.valueCents !== undefined && (
        <span className="text-tinta/55 tabular-nums">{formatCents(deal.valueCents)}</span>
      )}
      {deal?.service && <span className="truncate text-tinta/55">{deal.service.name}</span>}
      <Link to="/funil" className="ml-auto shrink-0 text-tinta/45 hover:text-bordo">
        Abrir funil
      </Link>
      {error && <span className="text-bordo">{error}</span>}

      {open && (
        <div role="menu" className="absolute top-full left-3 z-30 mt-1 w-60 rounded-2xl bg-white p-1.5 shadow-float ring-1 ring-linha">
          {main.stages.map((s) => (
            <button
              key={s.id}
              type="button"
              role="menuitemradio"
              aria-checked={s.id === deal?.stageId}
              onClick={() => void moveTo(s.id)}
              className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm hover:bg-tinta/[0.05] ${
                s.id === deal?.stageId ? 'font-semibold' : ''
              }`}
            >
              <span className={`size-2.5 rounded-full ${STAGE_COLOR[s.color].dot}`} aria-hidden />
              {s.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
