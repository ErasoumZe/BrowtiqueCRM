import { Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

interface EmojiData {
  unicode: string;
  label: string;
  tags?: string[];
  group?: number;
  order?: number;
}

/** Seleção do studio (fica primeiro, como atalho). */
const BELEZA =
  '💄 💋 💅 👁️ 👀 🪞 🪮 💆‍♀️ 💇‍♀️ 🧖‍♀️ 👸 💍 💎 👑 🎀 🌸 🌷 🌹 🌺 💐 🫧 🧴 🧼 ✨ ⭐ 🌟 💫 🔥 🦋 💖 💕 🥰 😍 🤩 😘 🙏 👏 🙌 🫶 💯 ✅ 📅 ⏰ 📍 💳 🎁 🎉'.split(' ');

// Grupos da base Unicode (emojibase) → abas como as do WhatsApp.
const TABS: { label: string; icon: string; groups: number[] }[] = [
  { label: 'Beleza', icon: '💄', groups: [] },
  { label: 'Carinhas e pessoas', icon: '😊', groups: [0, 1] },
  { label: 'Animais e natureza', icon: '🌷', groups: [3] },
  { label: 'Comidas e bebidas', icon: '🍰', groups: [4] },
  { label: 'Viagens e lugares', icon: '🚗', groups: [5] },
  { label: 'Atividades', icon: '⚽', groups: [6] },
  { label: 'Objetos', icon: '💡', groups: [7] },
  { label: 'Símbolos', icon: '💟', groups: [8] },
  { label: 'Bandeiras', icon: '🏳️', groups: [9] },
];

const RECENT_KEY = 'browtique:emojis-recentes';
const plain = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

function readRecent(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(value) ? value.filter((v) => typeof v === 'string').slice(0, 32) : [];
  } catch {
    return [];
  }
}

// A base (≈570 KB) só é baixada quando alguém abre os emojis pela primeira vez.
let cache: Promise<EmojiData[]> | null = null;
const loadEmojis = () =>
  (cache ??= import('emojibase-data/pt/compact.json').then((m) =>
    (m.default as EmojiData[]).filter((e) => e.group !== undefined && e.group !== 2).sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
  ));

export function EmojiPicker({
  onPick,
  onClose,
  stickers,
  startOnStickers = false,
  className = 'absolute bottom-full left-3 mb-2',
}: {
  onPick: (emoji: string) => void;
  onClose: () => void;
  /** Conteúdo da aba de figurinhas (como no WhatsApp: Emojis | Figurinhas). */
  stickers?: ReactNode;
  startOnStickers?: boolean;
  /** Posição na tela (padrão: em cima do campo de digitar). */
  className?: string;
}) {
  const [stickersTab, setStickersTab] = useState(startOnStickers);
  const [all, setAll] = useState<EmojiData[] | null>(null);
  const [recent, setRecent] = useState<string[]>(readRecent);
  const [tab, setTab] = useState(recent.length ? -1 : 0);
  const [q, setQ] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void loadEmojis().then(setAll);
    search.current?.focus();
  }, []);

  // Fecha ao clicar fora ou apertar Esc.
  useEffect(() => {
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && onClose();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  function pick(emoji: string) {
    const next = [emoji, ...recent.filter((e) => e !== emoji)].slice(0, 32);
    setRecent(next);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    onPick(emoji);
  }

  const list = useMemo(() => {
    const term = plain(q.trim());
    if (term) {
      if (!all) return [];
      return all
        .filter((e) => plain(e.label).includes(term) || e.tags?.some((t) => plain(t).startsWith(term)))
        .slice(0, 160)
        .map((e) => ({ unicode: e.unicode, label: e.label }));
    }
    if (tab === -1) return recent.map((u) => ({ unicode: u, label: u }));
    const current = TABS[tab]!;
    if (current.groups.length === 0) return BELEZA.map((u) => ({ unicode: u, label: u }));
    return (all ?? []).filter((e) => current.groups.includes(e.group!)).map((e) => ({ unicode: e.unicode, label: e.label }));
  }, [all, q, tab, recent]);

  return (
    <div
      ref={box}
      role="dialog"
      aria-label="Emojis"
      className={`${className} z-40 w-[min(25rem,calc(100vw-2rem))] rounded-2xl bg-white p-2 shadow-float ring-1 ring-linha`}
    >
      <div className="mb-1 flex gap-0.5 overflow-x-auto border-b border-linha/70 pb-1" role="tablist">
        {recent.length > 0 && (
          <button type="button" role="tab" aria-selected={tab === -1 && !q} aria-label="Recentes" title="Recentes" onClick={() => (setTab(-1), setQ(''))} className={tabCls(tab === -1 && !q)}>
            🕘
          </button>
        )}
        {TABS.map((c, i) => (
          <button key={c.label} type="button" role="tab" aria-selected={tab === i && !q} aria-label={c.label} title={c.label} onClick={() => (setTab(i), setQ(''))} className={tabCls(tab === i && !q)}>
            {c.icon}
          </button>
        ))}
      </div>
      {stickersTab ? (
        <>
          <p className="mb-1 px-1 text-[11px] font-medium text-tinta/45">Figurinhas</p>
          {stickers}
        </>
      ) : (
        <>
      <label className="mb-1.5 flex h-9 items-center gap-2 rounded-full bg-tinta/[0.05] px-3">
        <Search className="size-4 text-tinta/40" />
        <input
          ref={search}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Pesquisar emoji (ex.: coração, sobrancelha, festa)"
          aria-label="Pesquisar emoji"
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-tinta/40"
        />
      </label>
      <p className="mb-1 px-1 text-[11px] font-medium text-tinta/45">{q ? 'Resultados' : tab === -1 ? 'Recentes' : TABS[tab]!.label}</p>
      <div className="grid max-h-60 grid-cols-8 gap-0.5 overflow-y-auto">
        {!all && tab !== -1 && tab !== 0 && <p className="col-span-8 py-6 text-center text-sm text-tinta/40">Carregando…</p>}
        {q && all && list.length === 0 && <p className="col-span-8 py-6 text-center text-sm text-tinta/40">Nenhum emoji com esse nome.</p>}
        {list.map((e, i) => (
          <button
            key={`${e.unicode}-${i}`}
            type="button"
            onMouseDown={(ev) => ev.preventDefault()}
            onClick={() => pick(e.unicode)}
            aria-label={e.label}
            title={e.label}
            className="flex size-10 items-center justify-center rounded-lg text-[24px] transition hover:bg-rosa-claro/25"
          >
            {e.unicode}
          </button>
        ))}
      </div>
        </>
      )}
      {stickers && (
        <div className="mt-1.5 flex justify-center gap-1 border-t border-linha/70 pt-1.5" role="tablist" aria-label="Tipo">
          <button type="button" role="tab" aria-selected={!stickersTab} onClick={() => setStickersTab(false)} className={bottomCls(!stickersTab)}>
            Emojis
          </button>
          <button type="button" role="tab" aria-selected={stickersTab} onClick={() => setStickersTab(true)} className={bottomCls(stickersTab)}>
            Figurinhas
          </button>
        </div>
      )}
    </div>
  );
}

const tabCls = (active: boolean) =>
  `flex size-9 shrink-0 items-center justify-center rounded-lg text-lg transition ${active ? 'bg-rosa-claro/30' : 'opacity-60 hover:opacity-100'}`;

const bottomCls = (active: boolean) =>
  `rounded-full px-4 py-1 text-[13px] font-medium transition ${active ? 'bg-bordo text-white' : 'text-tinta/55 hover:bg-tinta/[0.05]'}`;
