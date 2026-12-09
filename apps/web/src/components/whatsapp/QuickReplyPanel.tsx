import { matchQuickReplies, type QuickReply } from '@browtique/shared';
import { ChevronDown, Eye, Send, X, Zap } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router';
import { api } from '../../api';
import { QR_COLOR_STYLE } from './quickReplyUi';

/**
 * Painel do raiozinho (como no WaSeller, mas sem fechar o WhatsApp): respostas por categoria,
 * ▶ manda direto e 👁 abre para editar/tirar partes antes de mandar.
 */
export function QuickReplyPanel({
  onClose,
  onSend,
  onEdit,
  busy,
}: {
  onClose: () => void;
  onSend: (r: QuickReply) => void;
  onEdit: (r: QuickReply) => void;
  busy: boolean;
}) {
  const [replies, setReplies] = useState<QuickReply[] | null>(null);
  const [q, setQ] = useState('');
  const [closed, setClosed] = useState<Set<string>>(new Set());
  useEffect(() => {
    api<QuickReply[]>('/whatsapp/quick-replies').then(setReplies, () => setReplies([]));
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const groups = useMemo(() => {
    const list = q.trim() ? matchQuickReplies(replies ?? [], q) : [...(replies ?? [])].sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
    const map = new Map<string, { name: string; color: keyof typeof QR_COLOR_STYLE; items: QuickReply[] }>();
    for (const r of list) {
      const key = r.category?.id ?? 'sem';
      if (!map.has(key)) map.set(key, { name: r.category?.name ?? 'Sem categoria', color: (r.category?.color ?? 'cinza') as keyof typeof QR_COLOR_STYLE, items: [] });
      map.get(key)!.items.push(r);
    }
    return [...map.entries()].sort((a, b) => (a[0] === 'sem' ? 1 : b[0] === 'sem' ? -1 : a[1].name.localeCompare(b[1].name, 'pt-BR')));
  }, [replies, q]);

  // Computador largo: fica fixo como uma coluna à direita da conversa (como no WaSeller). Menor: abre por cima.
  const dock = useDock();
  if (dock === undefined) return null;
  return createPortal(
    <aside
      aria-label="Respostas rápidas"
      className={
        dock
          ? 'flex h-full w-full flex-col bg-fundo/40'
          : 'glass fixed inset-y-0 right-0 z-40 flex w-full max-w-[360px] flex-col border-l border-linha shadow-float'
      }
    >
      <header className="flex items-center gap-2 border-b border-linha/70 p-3">
        <Zap className="size-5 text-bordo" />
        <h2 className="flex-1 text-[15px] font-semibold">Respostas rápidas</h2>
        <Link to="/whatsapp/respostas" className="text-xs font-medium text-bordo hover:underline">
          Editar
        </Link>
        <button type="button" aria-label="Fechar respostas rápidas" onClick={onClose} className="rounded-full p-1.5 text-tinta/55 hover:bg-tinta/[0.06]">
          <X className="size-4" />
        </button>
      </header>
      <div className="p-3 pb-1">
        <input
          autoFocus
          aria-label="Buscar resposta rápida"
          placeholder="Buscar resposta…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="h-10 w-full rounded-xl bg-tinta/[0.05] px-3 text-sm outline-none focus:bg-white focus:ring-4 focus:ring-rosa/15"
        />
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {replies && replies.length === 0 && <p className="py-8 text-center text-sm text-tinta/50">Nenhuma resposta rápida ainda.</p>}
        {groups.map(([key, g]) => {
          const open = Boolean(q.trim()) || !closed.has(key);
          return (
            <section key={key} className="overflow-hidden rounded-2xl bg-white ring-1 ring-linha/70">
              <button
                type="button"
                aria-expanded={open}
                onClick={() =>
                  setClosed((c) => {
                    const n = new Set(c);
                    if (n.has(key)) n.delete(key);
                    else n.add(key);
                    return n;
                  })
                }
                className="flex w-full items-center gap-2 px-3 py-2.5 text-left"
              >
                <span className={`size-2.5 shrink-0 rounded-full ${QR_COLOR_STYLE[g.color]?.dot ?? 'bg-tinta/30'}`} aria-hidden />
                <span className="flex-1 text-sm font-semibold">{g.name}</span>
                <span className="text-xs text-tinta/45">{g.items.length}</span>
                <ChevronDown className={`size-4 text-tinta/40 transition ${open ? 'rotate-180' : ''}`} />
              </button>
              {open && (
                <ul className="border-t border-linha/60">
                  {g.items.map((r) => (
                    <li key={r.id} className="flex items-center gap-1 px-3 py-1.5 hover:bg-tinta/[0.03]">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm">{r.title}</span>
                        <span className="block truncate text-[11px] text-tinta/45">
                          /{r.shortcut} · {r.steps.length} {r.steps.length === 1 ? 'mensagem' : 'mensagens'}
                        </span>
                      </span>
                      <button
                        type="button"
                        aria-label={`Ver e editar antes: ${r.title}`}
                        title="Ver e editar antes de mandar"
                        onClick={() => onEdit(r)}
                        className="rounded-lg p-1.5 text-tinta/55 hover:bg-white hover:text-bordo"
                      >
                        <Eye className="size-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Mandar agora: ${r.title}`}
                        title="Mandar agora"
                        disabled={busy}
                        onClick={() => onSend(r)}
                        className="rounded-lg p-1.5 text-bordo hover:bg-white disabled:opacity-40"
                      >
                        <Send className="size-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </aside>,
    dock ?? document.body,
  );
}

const WIDE = '(min-width: 1280px)';

/** Lugar fixo do painel ao lado da conversa (só em telas largas). */
function useDock(): HTMLElement | null | undefined {
  // undefined = ainda procurando o lugar (não desenha nada para não piscar por cima da tela).
  const [el, setEl] = useState<HTMLElement | null | undefined>(undefined);
  useEffect(() => {
    const mq = window.matchMedia(WIDE);
    const find = () => setEl(mq.matches ? document.getElementById('qr-dock') : null);
    find();
    mq.addEventListener('change', find);
    return () => mq.removeEventListener('change', find);
  }, []);
  return el;
}

/** Em tela larga o painel fica aberto entre uma conversa e outra (lembra a escolha). */
export const QR_DOCK_KEY = 'browtique:respostas-abertas';
export const dockOpenByDefault = () => window.matchMedia(WIDE).matches && localStorage.getItem(QR_DOCK_KEY) !== '0';
