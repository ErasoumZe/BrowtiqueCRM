import {
  addDays,
  formatCents,
  previewLabel,
  STAGE_COLORS,
  STAGE_KIND_LABELS,
  STAGE_KINDS,
  timeInStage,
  todaySp,
  type Deal,
  type DealBatchResult,
  type Funnel,
  type FunnelBoard,
  type FunnelReport,
  type FunnelStage,
  type StageColor,
  type StageKind,
} from '@browtique/shared';
import { ArrowLeft, ArrowRight, BarChart3, CheckSquare, Columns3, Copy, Download, Eraser, Eye, EyeOff, MoreHorizontal, Plus, Settings2, Trash2, UserRound } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type DragEvent, type FormEvent } from 'react';
import { api, errorMessage } from '../api';
import { DealDialog } from '../components/funnel/DealDialog';
import { STAGE_COLOR } from '../components/funnel/stageUi';
import { Modal, Select } from '../components/Modal';
import { Alert, Button, Empty, Field, Initials, PageTitle, SearchField, Segmented } from '../components/ui';
import { maskPhone } from '../masks';

/** Foto do WhatsApp quando houver conversa; senão as iniciais. */
function DealAvatar({ deal }: { deal: Deal }) {
  const [failed, setFailed] = useState(false);
  if (!deal.conversationId || failed) {
    // Sem nome (só o número): ícone de pessoa em vez de iniciais como "(3".
    if (/^[(+\d]/.test(deal.name)) {
      return (
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-tinta/[0.08] text-tinta/40" aria-hidden>
          <UserRound className="size-5" strokeWidth={1.6} />
        </span>
      );
    }
    return <Initials name={deal.name} className="size-9 text-[12px]" />;
  }
  return (
    <img
      src={`/api/whatsapp/conversations/${deal.conversationId}/avatar`}
      alt=""
      loading="lazy"
      onError={() => setFailed(true)}
      className="size-9 shrink-0 rounded-full bg-rosa-claro/30 object-cover"
    />
  );
}

function DealCard({
  deal,
  onOpen,
  onDragStart,
  selecting,
  selected,
}: {
  deal: Deal;
  onOpen: () => void;
  onDragStart: (e: DragEvent) => void;
  /** Modo de seleção: clicar marca/desmarca em vez de abrir. */
  selecting?: boolean;
  selected?: boolean;
}) {
  return (
    <button
      type="button"
      draggable={!selecting}
      onDragStart={onDragStart}
      onClick={onOpen}
      aria-pressed={selecting ? selected : undefined}
      className={`w-full cursor-grab rounded-2xl bg-white p-3 text-left shadow-[0_1px_2px_rgba(31,26,28,0.08)] ring-1 transition hover:shadow-md active:cursor-grabbing ${
        selected ? 'ring-2 ring-bordo' : 'ring-linha/70 hover:ring-rosa/40'
      } ${selecting ? 'cursor-pointer' : ''}`}
      aria-label={`Cartão de ${deal.name}`}
    >
      <span className="flex items-center gap-2.5">
        {selecting && (
          <span
            aria-hidden
            className={`flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] text-white ring-1 ${selected ? 'bg-bordo ring-bordo' : 'ring-tinta/25'}`}
          >
            {selected ? '✓' : ''}
          </span>
        )}
        <DealAvatar deal={deal} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14.5px] font-medium">{deal.name}</span>
          <span className="block truncate text-xs text-tinta/45">{deal.lastMessagePreview ? previewLabel(deal.lastMessagePreview) : deal.client ? 'Cliente' : 'Sem conversa'}</span>
        </span>
      </span>
      <span className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11.5px]">
        {deal.service && <span className="rounded-full bg-rosa-claro/30 px-2 py-0.5 font-medium text-bordo">{deal.service.name}</span>}
        {deal.valueCents !== null && <span className="rounded-full bg-tinta/[0.06] px-2 py-0.5 font-medium tabular-nums">{formatCents(deal.valueCents)}</span>}
        <span className="ml-auto flex items-center gap-1.5 text-tinta/45">
          {deal.assignedTo && (
            <span title={`Com ${deal.assignedTo.name}`}>
              <Initials name={deal.assignedTo.name} className="size-5 text-[9px]" />
            </span>
          )}
          <span title="Tempo nesta etapa">{timeInStage(deal.stageEnteredAt)}</span>
        </span>
      </span>
    </button>
  );
}

function StageDialog({
  funnel,
  stage,
  onClose,
  onSaved,
}: {
  funnel: Funnel;
  stage?: FunnelStage;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(stage?.name ?? '');
  const [color, setColor] = useState<StageColor>(stage?.color ?? 'rosa');
  const [kind, setKind] = useState<StageKind>(stage?.kind ?? 'normal');
  const [moveTo, setMoveTo] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const body = { name, color, kind, hidden: stage?.hidden ?? false };
      if (stage) await api(`/funnel-stages/${stage.id}`, { method: 'PUT', body });
      else await api(`/funnels/${funnel.id}/stages`, { method: 'POST', body });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    }
  }
  async function remove() {
    if (!stage) return;
    setError(null);
    try {
      await api(`/funnel-stages/${stage.id}${moveTo ? `?moveTo=${moveTo}` : ''}`, { method: 'DELETE' });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Modal title={stage ? 'Editar etapa' : 'Nova etapa'} onClose={onClose}>
      <form onSubmit={save}>
        {error && <Alert>{error}</Alert>}
        <Field label="Nome da etapa" required value={name} onChange={(e) => setName(e.target.value)} />
        <p className="mb-1.5 text-[13px] font-medium text-tinta/70">Cor</p>
        <div className="mb-4 flex gap-2" role="radiogroup" aria-label="Cor">
          {STAGE_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={color === c}
              aria-label={STAGE_COLOR[c].label}
              onClick={() => setColor(c)}
              className={`size-8 rounded-full ${STAGE_COLOR[c].dot} ring-offset-2 transition ${color === c ? 'ring-2 ring-tinta/60' : ''}`}
            />
          ))}
        </div>
        <Select label="O que esta etapa significa" value={kind} onChange={(e) => setKind(e.target.value as StageKind)}>
          {STAGE_KINDS.map((k) => (
            <option key={k} value={k}>
              {STAGE_KIND_LABELS[k]}
            </option>
          ))}
        </Select>
        <Button type="submit" size="lg" className="w-full">
          Salvar etapa
        </Button>
      </form>
      {stage && (
        <div className="mt-6 border-t border-linha pt-4">
          <Select label="Ao excluir, mover os cartões para" value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
            <option value="">— (só se a etapa estiver vazia)</option>
            {funnel.stages
              .filter((s) => s.id !== stage.id)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </Select>
          <Button type="button" variant="quiet" className="w-full" onClick={() => void remove()}>
            <Trash2 className="size-4" /> Excluir etapa
          </Button>
        </div>
      )}
    </Modal>
  );
}

function NewDealDialog({ funnel, stageId, onClose, onSaved }: { funnel: Funnel; stageId?: string; onClose: () => void; onSaved: () => void }) {
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [stage, setStage] = useState(stageId ?? funnel.stages[0]?.id ?? '');
  const [error, setError] = useState<string | null>(null);
  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api(`/funnels/${funnel.id}/deals`, { method: 'POST', body: { phone, name, stageId: stage } });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    }
  }
  return (
    <Modal title="Novo cartão" onClose={onClose}>
      <form onSubmit={save}>
        {error && <Alert>{error}</Alert>}
        <Field label="Telefone" inputMode="tel" required placeholder="(32) 99999-9999" value={phone} onChange={(e) => setPhone(maskPhone(e.target.value))} />
        <Field label="Nome" placeholder="Se já for cliente, o nome vem da ficha" value={name} onChange={(e) => setName(e.target.value)} />
        <Select label="Etapa" value={stage} onChange={(e) => setStage(e.target.value)}>
          {funnel.stages.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
        <Button type="submit" size="lg" className="w-full">
          Adicionar ao funil
        </Button>
      </form>
    </Modal>
  );
}

function FunnelsDialog({ funnels, onClose, onChanged }: { funnels: Funnel[]; onClose: () => void; onChanged: (id?: string) => void }) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  async function add(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const f = await api<Funnel>('/funnels', { method: 'POST', body: { name } });
      setName('');
      onChanged(f.id);
    } catch (err) {
      setError(errorMessage(err));
    }
  }
  async function rename(f: Funnel) {
    const novo = window.prompt('Novo nome do funil', f.name);
    if (!novo?.trim()) return;
    await api(`/funnels/${f.id}`, { method: 'PUT', body: { name: novo } }).catch((err) => setError(errorMessage(err)));
    onChanged();
  }
  async function remove(f: Funnel) {
    if (!window.confirm(`Excluir o funil "${f.name}" e todos os cartões dele?`)) return;
    await api(`/funnels/${f.id}`, { method: 'DELETE' }).catch((err) => setError(errorMessage(err)));
    onChanged();
  }
  return (
    <Modal title="Funis" onClose={onClose}>
      {error && <Alert>{error}</Alert>}
      <ul className="mb-5 list-card">
        {funnels.map((f) => (
          <li key={f.id} className="flex items-center gap-2 px-4 py-3">
            <span className="flex-1">
              {f.name}
              {f.isDefault && <span className="ml-2 text-xs text-tinta/45">padrão · conversas novas entram aqui</span>}
            </span>
            <Button variant="quiet" onClick={() => void rename(f)}>
              Renomear
            </Button>
            {!f.isDefault && (
              <button type="button" aria-label={`Excluir ${f.name}`} onClick={() => void remove(f)} className="rounded-full p-1.5 text-bordo hover:bg-bordo/[0.06]">
                <Trash2 className="size-4" />
              </button>
            )}
          </li>
        ))}
      </ul>
      <form onSubmit={add}>
        <Field label="Novo funil" required placeholder="Ex.: Micropigmentação" value={name} onChange={(e) => setName(e.target.value)} />
        <Button type="submit" size="lg" className="w-full">
          Criar funil
        </Button>
      </form>
    </Modal>
  );
}

/** Barra que aparece com cartões selecionados: mover, copiar (para qualquer funil) ou excluir de uma vez. */
function BatchBar({ funnel, ids, onDone }: { funnel: Funnel; ids: string[]; onDone: (msg: string) => void }) {
  const [funnels, setFunnels] = useState<Funnel[]>([]);
  const [target, setTarget] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<Funnel[]>('/funnels').then(setFunnels, () => {});
  }, []);
  const targetFunnel = funnels.find((f) => f.stages.some((s) => s.id === target));
  async function run(action: 'mover' | 'copiar' | 'excluir') {
    if (action === 'excluir' && !window.confirm(`Excluir ${ids.length} ${ids.length === 1 ? 'cartão' : 'cartões'}? As conversas e as fichas continuam.`)) return;
    setError(null);
    try {
      const r = await api<DealBatchResult>('/deals/batch', { method: 'POST', body: action === 'excluir' ? { action, ids } : { action, ids, stageId: target } });
      const verb = { mover: 'movidos', copiar: 'copiados', excluir: 'excluídos' }[action];
      onDone(`${r.done} ${verb}${r.skipped ? ` · ${r.skipped} já estavam lá` : ''}.`);
    } catch (err) {
      setError(errorMessage(err));
    }
  }
  return (
    <div className="glass fixed inset-x-3 bottom-20 z-30 mx-auto max-w-3xl rounded-2xl p-3 shadow-float ring-1 ring-linha md:bottom-6">
      {error && <Alert>{error}</Alert>}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">
          {ids.length} {ids.length === 1 ? 'selecionado' : 'selecionados'}
        </span>
        <select
          aria-label="Etapa de destino"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          className="h-10 min-w-0 flex-1 rounded-xl border border-linha bg-white px-3 text-sm outline-none focus:border-rosa"
        >
          <option value="">Escolha a etapa de destino…</option>
          {funnels.map((f) => (
            <optgroup key={f.id} label={f.id === funnel.id ? `${f.name} (este funil)` : f.name}>
              {f.stages.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <Button disabled={!target || targetFunnel?.id !== funnel.id} title="Mover dentro deste funil" onClick={() => void run('mover')}>
          Mover
        </Button>
        <Button variant="ghost" disabled={!target} title="Coloca também na etapa escolhida, sem tirar daqui" onClick={() => void run('copiar')}>
          <Copy className="size-4" /> Copiar
        </Button>
        <Button variant="quiet" onClick={() => void run('excluir')}>
          <Trash2 className="size-4" /> Excluir
        </Button>
      </div>
    </div>
  );
}

function ClearStageDialog({ funnel, stage, count, onClose, onDone }: { funnel: Funnel; stage: FunnelStage; count: number; onClose: () => void; onDone: () => void }) {
  const [moveTo, setMoveTo] = useState('');
  const [error, setError] = useState<string | null>(null);
  async function run() {
    if (!moveTo && !window.confirm(`Excluir os ${count} cartões da etapa "${stage.name}"? As conversas e as fichas continuam.`)) return;
    try {
      await api(`/funnel-stages/${stage.id}/clear`, { method: 'POST', body: { moveTo: moveTo || null } });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    }
  }
  return (
    <Modal title={`Limpar "${stage.name}"`} onClose={onClose}>
      {error && <Alert>{error}</Alert>}
      <p className="mb-4 text-sm text-tinta/65">
        {count} {count === 1 ? 'cartão' : 'cartões'} nesta etapa.
      </p>
      <Select label="O que fazer com eles" value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
        <option value="">Excluir do funil</option>
        {funnel.stages
          .filter((s) => s.id !== stage.id)
          .map((s) => (
            <option key={s.id} value={s.id}>
              Mover para {s.name}
            </option>
          ))}
      </Select>
      <Button className="w-full" onClick={() => void run()}>
        {moveTo ? 'Mover todos' : 'Excluir todos'}
      </Button>
    </Modal>
  );
}

const STAGE_FILL: Record<StageColor, string> = {
  bordo: '#590725',
  rosa: '#bb6572',
  'rosa-claro': '#d7afb0',
  dourado: '#b08d57',
  verde: '#4f8a6b',
  azul: '#5b7fa6',
  cinza: 'rgba(31,26,28,0.35)',
};

/** Funil desenhado (pirâmide): largura de cada faixa = quantos passaram pela etapa. */
function FunnelShape({ funnel, stages }: { funnel: Funnel; stages: FunnelReport['stages'] }) {
  const max = Math.max(1, ...stages.map((s) => s.reached));
  const rowH = 34;
  const width = 560;
  const widthOf = (n: number) => Math.max(0.08, n / max) * width;
  return (
    <figure className="card mb-6 p-4">
      <svg viewBox={`0 0 ${width} ${stages.length * (rowH + 4)}`} className="mx-auto block w-full max-w-xl" role="img" aria-label="Funil por etapa">
        {stages.map((s, i) => {
          const w = widthOf(s.reached);
          const next = stages[i + 1];
          const w2 = next ? widthOf(next.reached) : w * 0.85;
          const y = i * (rowH + 4);
          const x1 = (width - w) / 2;
          const x2 = (width - w2) / 2;
          const stage = funnel.stages.find((x) => x.id === s.stageId);
          return (
            <g key={s.stageId}>
              <title>{`${s.name}: ${s.reached}${s.conversionPct !== null ? ` (${s.conversionPct}% da etapa anterior)` : ''}`}</title>
              <path
                d={`M${x1},${y} L${x1 + w},${y} L${x2 + w2},${y + rowH} L${x2},${y + rowH} Z`}
                fill={STAGE_FILL[stage?.color ?? 'rosa']}
                opacity={0.9}
              />
              <text
                x={width / 2}
                y={y + rowH / 2 + 4}
                textAnchor="middle"
                stroke="white"
                strokeWidth={3}
                style={{ paintOrder: 'stroke' }}
                className="fill-tinta text-[12px] font-medium"
              >
                {s.name} · {s.reached}
              </text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

function Board({ data, onChanged }: { data: FunnelBoard; onChanged: () => void }) {
  const { funnel } = data;
  const [deals, setDeals] = useState(data.deals);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [open, setOpen] = useState<Deal | null>(null);
  const [stageDialog, setStageDialog] = useState<FunnelStage | 'new' | null>(null);
  const [newDeal, setNewDeal] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [clearing, setClearing] = useState<FunnelStage | null>(null);
  useEffect(() => setDeals(data.deals), [data.deals]);
  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const stopSelecting = () => {
    setSelecting(false);
    setSelected(new Set());
  };
  async function setHidden(stage: FunnelStage, hidden: boolean) {
    await api(`/funnel-stages/${stage.id}`, { method: 'PUT', body: { name: stage.name, color: stage.color, kind: stage.kind, hidden } }).catch((err) =>
      setError(errorMessage(err)),
    );
    onChanged();
  }

  const byStage = useMemo(() => {
    const map = new Map<string, Deal[]>(funnel.stages.map((s) => [s.id, []]));
    for (const d of deals) map.get(d.stageId)?.push(d);
    return map;
  }, [deals, funnel.stages]);

  async function drop(stageId: string) {
    const id = dragging;
    setDragging(null);
    setOver(null);
    const deal = deals.find((d) => d.id === id);
    if (!deal || deal.stageId === stageId) return;
    // Move na hora na tela; se o servidor recusar, volta.
    setDeals((list) => list.map((d) => (d.id === id ? { ...d, stageId, stageEnteredAt: new Date().toISOString() } : d)));
    try {
      await api(`/deals/${id}/move`, { method: 'POST', body: { stageId } });
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
      setDeals(data.deals);
    }
  }

  async function shift(stage: FunnelStage, dir: -1 | 1) {
    const ids = funnel.stages.map((s) => s.id);
    const i = ids.indexOf(stage.id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    await api(`/funnels/${funnel.id}/stages/order`, { method: 'PUT', body: { ids } }).catch((err) => setError(errorMessage(err)));
    onChanged();
  }

  const done = () => {
    setOpen(null);
    setStageDialog(null);
    setNewDeal(null);
    onChanged();
  };

  return (
    <>
      {error && <Alert>{error}</Alert>}
      {notice && <Alert tone="info">{notice}</Alert>}
      <div className="mb-3 flex items-center justify-end gap-2">
        <Button variant={selecting ? 'primary' : 'ghost'} onClick={() => (selecting ? stopSelecting() : setSelecting(true))}>
          <CheckSquare className="size-4" /> {selecting ? 'Concluir seleção' : 'Selecionar vários'}
        </Button>
      </div>
      <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-4 md:mx-0 md:px-0" aria-label="Quadro do funil">
        {funnel.stages.map((s, i) => {
          const list = byStage.get(s.id) ?? [];
          const total = list.reduce((n, d) => n + (d.valueCents ?? 0), 0);
          if (s.hidden && !expanded.has(s.id))
            return (
              <button
                key={s.id}
                type="button"
                title={`${s.name} (oculta) — clique para ver`}
                aria-label={`Etapa oculta ${s.name}, ${list.length} cartões`}
                onClick={() => setExpanded((e) => new Set(e).add(s.id))}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => void drop(s.id)}
                className="flex w-11 shrink-0 flex-col items-center gap-2 rounded-[22px] bg-tinta/[0.035] py-3 text-tinta/55 hover:bg-tinta/[0.06]"
              >
                <span className={`size-2.5 rounded-full ${STAGE_COLOR[s.color].dot}`} aria-hidden />
                <span className="text-xs font-semibold tabular-nums">{list.length}</span>
                <span className="text-[12px] font-medium [writing-mode:vertical-rl]">{s.name}</span>
              </button>
            );
          return (
            <section
              key={s.id}
              aria-label={`Etapa ${s.name}`}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(s.id);
              }}
              onDragLeave={() => setOver((o) => (o === s.id ? null : o))}
              onDrop={() => void drop(s.id)}
              className={`flex max-h-[calc(100dvh-17rem)] w-[82vw] shrink-0 snap-start flex-col rounded-[22px] bg-tinta/[0.035] transition sm:w-72 ${
                over === s.id ? 'bg-rosa-claro/30 ring-2 ring-rosa/40' : ''
              }`}
            >
              <header className="flex items-center gap-2 px-3.5 pt-3 pb-2">
                <span className={`size-2.5 shrink-0 rounded-full ${STAGE_COLOR[s.color].dot}`} aria-hidden />
                <h2 className="min-w-0 flex-1 truncate text-[14px] font-semibold">{s.name}</h2>
                <span className="rounded-full bg-white px-2 py-0.5 text-xs font-medium text-tinta/60 tabular-nums">{list.length}</span>
                <details className="relative">
                  <summary aria-label={`Opções da etapa ${s.name}`} className="flex size-7 cursor-pointer list-none items-center justify-center rounded-full text-tinta/50 hover:bg-white">
                    <MoreHorizontal className="size-4" />
                  </summary>
                  <div className="absolute right-0 z-20 mt-1 w-48 rounded-2xl bg-white p-1.5 shadow-float ring-1 ring-linha">
                    <button type="button" onClick={() => setStageDialog(s)} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm hover:bg-tinta/[0.05]">
                      <Settings2 className="size-4 text-tinta/55" /> Editar etapa
                    </button>
                    <button type="button" disabled={i === 0} onClick={() => void shift(s, -1)} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm hover:bg-tinta/[0.05] disabled:opacity-35">
                      <ArrowLeft className="size-4 text-tinta/55" /> Mover para a esquerda
                    </button>
                    <button
                      type="button"
                      disabled={i === funnel.stages.length - 1}
                      onClick={() => void shift(s, 1)}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm hover:bg-tinta/[0.05] disabled:opacity-35"
                    >
                      <ArrowRight className="size-4 text-tinta/55" /> Mover para a direita
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (s.hidden) {
                          setExpanded((e) => {
                            const n = new Set(e);
                            n.delete(s.id);
                            return n;
                          });
                          void setHidden(s, false);
                        } else void setHidden(s, true);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm hover:bg-tinta/[0.05]"
                    >
                      {s.hidden ? <Eye className="size-4 text-tinta/55" /> : <EyeOff className="size-4 text-tinta/55" />}
                      {s.hidden ? 'Mostrar etapa' : 'Ocultar etapa'}
                    </button>
                    <button
                      type="button"
                      disabled={list.length === 0}
                      onClick={() => setClearing(s)}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm text-rose-800 hover:bg-tinta/[0.05] disabled:opacity-35"
                    >
                      <Eraser className="size-4" /> Limpar etapa
                    </button>
                  </div>
                </details>
              </header>
              {total > 0 && <p className="-mt-1 px-3.5 pb-2 text-xs text-tinta/50 tabular-nums">{formatCents(total)}</p>}
              <div className="min-h-16 flex-1 space-y-2 overflow-y-auto px-2.5 pb-2">
                {list.map((d) => (
                  <DealCard
                    key={d.id}
                    deal={d}
                    selecting={selecting}
                    selected={selected.has(d.id)}
                    onOpen={() => (selecting ? toggle(d.id) : setOpen(d))}
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = 'move';
                      setDragging(d.id);
                    }}
                  />
                ))}
              </div>
              <button
                type="button"
                onClick={() => setNewDeal(s.id)}
                className="m-2 mt-0 flex items-center justify-center gap-1.5 rounded-xl py-2 text-sm font-medium text-tinta/50 transition hover:bg-white hover:text-bordo"
              >
                <Plus className="size-4" /> Adicionar
              </button>
            </section>
          );
        })}
        <button
          type="button"
          onClick={() => setStageDialog('new')}
          className="flex w-48 shrink-0 items-center justify-center gap-2 self-start rounded-[22px] border-2 border-dashed border-linha py-6 text-sm font-medium text-tinta/50 hover:border-rosa hover:text-bordo"
        >
          <Plus className="size-4" /> Nova etapa
        </button>
      </div>

      {selecting && selected.size > 0 && (
        <BatchBar
          funnel={funnel}
          ids={[...selected]}
          onDone={(msg) => {
            stopSelecting();
            setNotice(msg);
            onChanged();
          }}
        />
      )}
      {clearing && <ClearStageDialog funnel={funnel} stage={clearing} count={(byStage.get(clearing.id) ?? []).length} onClose={() => setClearing(null)} onDone={() => { setClearing(null); onChanged(); }} />}
      {open && <DealDialog deal={open} funnel={funnel} onClose={() => setOpen(null)} onSaved={done} />}
      {stageDialog && (
        <StageDialog funnel={funnel} stage={stageDialog === 'new' ? undefined : stageDialog} onClose={() => setStageDialog(null)} onSaved={done} />
      )}
      {newDeal && <NewDealDialog funnel={funnel} stageId={newDeal} onClose={() => setNewDeal(null)} onSaved={done} />}
    </>
  );
}

function hoursLabel(h: number | null) {
  if (h === null) return '—';
  if (h < 1) return `${Math.round(h * 60)} min`;
  if (h < 48) return `${h.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h`;
  return `${(h / 24).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} dias`;
}

function Report({ funnel }: { funnel: Funnel }) {
  const [days, setDays] = useState<'7' | '30' | '90'>('30');
  const [report, setReport] = useState<FunnelReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const to = todaySp();
    const from = addDays(to, -(Number(days) - 1));
    api<FunnelReport>(`/funnels/${funnel.id}/report?from=${from}&to=${to}`).then(setReport, (err) => setError(errorMessage(err)));
  }, [funnel.id, days]);

  if (error) return <Alert>{error}</Alert>;
  if (!report) return <p className="py-10 text-center text-sm text-tinta/45">Carregando…</p>;
  const max = Math.max(1, ...report.stages.map((s) => s.reached));
  const conv = report.entered ? Math.round((report.won / report.entered) * 100) : null;

  return (
    <div>
      <div className="mb-5">
        <Segmented
          label="Período"
          value={days}
          onChange={setDays}
          options={[
            { value: '7', label: '7 dias' },
            { value: '30', label: '30 dias' },
            { value: '90', label: '90 dias' },
          ]}
        />
      </div>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ['Entraram no funil', String(report.entered)],
          ['Atendidas', String(report.won)],
          ['Conversão geral', conv === null ? '—' : `${conv}%`],
          ['Valor em "Atendida"', formatCents(report.wonValueCents)],
        ].map(([label, value]) => (
          <div key={label} className="card p-4">
            <p className="text-xs text-tinta/50">{label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
          </div>
        ))}
      </div>

      {report.stages.some((s) => s.reached > 0) && <FunnelShape funnel={funnel} stages={report.stages} />}
      <div className="card overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-tinta/[0.03] text-left text-xs text-tinta/55">
            <tr>
              <th className="px-4 py-2.5 font-medium">Etapa</th>
              <th className="px-4 py-2.5 font-medium">Passaram no período</th>
              <th className="hidden px-4 py-2.5 text-right font-medium sm:table-cell">Conversão</th>
              <th className="hidden px-4 py-2.5 text-right font-medium md:table-cell">Tempo médio</th>
              <th className="px-4 py-2.5 text-right font-medium">Agora</th>
              <th className="hidden px-4 py-2.5 text-right font-medium sm:table-cell">Valor</th>
            </tr>
          </thead>
          <tbody>
            {report.stages.map((s) => {
              const stage = funnel.stages.find((x) => x.id === s.stageId);
              return (
                <tr key={s.stageId} className="border-t border-linha/70">
                  <td className="px-4 py-3 font-medium">{s.name}</td>
                  <td className="w-[38%] px-4 py-3">
                    <span className="flex items-center gap-2">
                      <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-tinta/[0.06]">
                        <span
                          className={`block h-full rounded-full ${stage ? STAGE_COLOR[stage.color].bar : 'bg-rosa'}`}
                          style={{ width: `${(s.reached / max) * 100}%` }}
                        />
                      </span>
                      <span className="w-8 text-right tabular-nums">{s.reached}</span>
                    </span>
                  </td>
                  <td className="hidden px-4 py-3 text-right tabular-nums sm:table-cell">{s.conversionPct === null ? '—' : `${s.conversionPct}%`}</td>
                  <td className="hidden px-4 py-3 text-right tabular-nums md:table-cell">{hoursLabel(s.avgHours)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{s.current}</td>
                  <td className="hidden px-4 py-3 text-right tabular-nums sm:table-cell">{s.valueCents ? formatCents(s.valueCents) : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-tinta/45">
        "Passaram no período" conta quem entrou em cada etapa nas datas escolhidas; a conversão compara com a etapa anterior.
      </p>
    </div>
  );
}

export function FunnelPage() {
  const [funnels, setFunnels] = useState<Funnel[] | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [data, setData] = useState<FunnelBoard | null>(null);
  const [view, setView] = useState<'quadro' | 'relatorio'>('quadro');
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'funis' | 'novo' | null>(null);

  const loadFunnels = useCallback(async (select?: string) => {
    try {
      const list = await api<Funnel[]>('/funnels');
      setFunnels(list);
      setCurrent((c) => select ?? (c && list.some((f) => f.id === c) ? c : (list[0]?.id ?? null)));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);
  useEffect(() => void loadFunnels(), [loadFunnels]);

  const loadBoard = useCallback(async () => {
    if (!current) return;
    try {
      setData(await api<FunnelBoard>(`/funnels/${current}/board?q=${encodeURIComponent(q)}`));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [current, q]);
  useEffect(() => {
    const t = setTimeout(() => void loadBoard(), q ? 250 : 0);
    return () => clearTimeout(t);
  }, [loadBoard, q]);

  const funnel = funnels?.find((f) => f.id === current) ?? null;
  const changed = () => {
    void loadFunnels();
    void loadBoard();
  };

  return (
    <section className="max-w-none">
      <PageTitle
        subtitle={data ? `${data.deals.length} ${data.deals.length === 1 ? 'cartão' : 'cartões'} neste funil` : undefined}
        actions={
          <>
            <Button variant="ghost" onClick={() => setDialog('funis')}>
              <Settings2 className="size-4" /> Funis
            </Button>
            {funnel && (
              <a
                href={`/api/export/funnels/${funnel.id}.csv`}
                download
                className="inline-flex h-10 items-center gap-2 rounded-full bg-tinta/[0.06] px-4 text-sm font-medium transition hover:bg-tinta/[0.1]"
              >
                <Download className="size-4" /> Exportar
              </a>
            )}
            <Button disabled={!funnel} onClick={() => setDialog('novo')}>
              <Plus className="size-4" strokeWidth={2.4} /> Novo cartão
            </Button>
          </>
        }
      >
        Funil
      </PageTitle>
      {error && <Alert>{error}</Alert>}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        {funnels && funnels.length > 1 && (
          <div className="flex gap-1.5 overflow-x-auto" role="tablist" aria-label="Funis">
            {funnels.map((f) => (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={f.id === current}
                onClick={() => setCurrent(f.id)}
                className={`shrink-0 rounded-full px-4 py-1.5 text-sm font-medium transition ${
                  f.id === current ? 'bg-bordo text-white' : 'bg-tinta/[0.06] text-tinta/70 hover:bg-tinta/[0.1]'
                }`}
              >
                {f.name}
              </button>
            ))}
          </div>
        )}
        <Segmented
          label="Visão"
          value={view}
          onChange={setView}
          options={[
            { value: 'quadro', label: 'Quadro' },
            { value: 'relatorio', label: 'Relatório' },
          ]}
        />
        {view === 'quadro' && (
          <div className="min-w-[14rem] flex-1 [&>div]:mb-0">
            <SearchField placeholder="Buscar nome ou telefone" aria-label="Buscar no funil" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        )}
      </div>

      {funnel && data && view === 'quadro' && (
        <>
          {data.deals.length === 0 && !q && (
            <div className="mb-4">
              <Empty icon={<Columns3 className="size-8" strokeWidth={1.5} />}>
                Quem mandar mensagem no WhatsApp entra sozinho em "Novo contato". Marcar horário leva para "Agendada" e lançar o
                pagamento leva para "Atendida". Também dá para adicionar à mão.
              </Empty>
            </div>
          )}
          <Board data={data} onChanged={changed} />
        </>
      )}
      {funnel && view === 'relatorio' && <Report funnel={funnel} />}
      {!funnel && funnels && <Empty icon={<BarChart3 className="size-8" strokeWidth={1.5} />}>Nenhum funil.</Empty>}

      {dialog === 'funis' && funnels && (
        <FunnelsDialog
          funnels={funnels}
          onClose={() => setDialog(null)}
          onChanged={(id) => {
            void loadFunnels(id);
            if (id) setDialog(null);
          }}
        />
      )}
      {dialog === 'novo' && funnel && (
        <NewDealDialog
          funnel={funnel}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            void loadBoard();
          }}
        />
      )}
    </section>
  );
}
