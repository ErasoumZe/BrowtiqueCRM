import { useEffect, useRef, useState } from 'react';

/** Emojis mais usados no atendimento, por categoria (leve, sem biblioteca externa). */
const CATEGORIES: { label: string; icon: string; emojis: string }[] = [
  {
    label: 'Carinhas',
    icon: '😊',
    emojis:
      '😀 😃 😄 😁 😆 🥹 😅 😂 🤣 🥲 😊 😇 🙂 😉 😌 😍 🥰 😘 😗 😙 😚 😋 😛 😜 🤪 😝 🤗 🤭 🫢 🤫 🤔 🫡 🤐 🤨 😐 😑 😶 🫥 😏 😒 🙄 😬 😮‍💨 🤥 😔 😪 🤤 😴 😷 🤒 🥵 🥶 😵 🤯 🤠 🥳 🥸 😎 🤓 🧐 😕 🫤 😟 🙁 😮 😯 😲 😳 🥺 🥹 😦 😧 😨 😰 😥 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠 🤬 😈 💀 🤡',
  },
  {
    label: 'Gestos',
    icon: '👍',
    emojis:
      '👍 👎 👌 🤌 🤏 ✌️ 🤞 🫰 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ 👋 🤚 🖐️ ✋ 🖖 👏 🙌 🫶 👐 🤲 🙏 ✍️ 💅 🤳 💪 👀 👁️ 👄 🫦 💋',
  },
  {
    label: 'Corações',
    icon: '❤️',
    emojis: '❤️ 🩷 🧡 💛 💚 🩵 💙 💜 🤎 🖤 🩶 🤍 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝 💟 ♥️ 😻 💌',
  },
  {
    label: 'Beleza',
    icon: '💄',
    emojis: '💄 💋 💅 👁️ 👀 🪞 🪮 💆‍♀️ 💇‍♀️ 🧖‍♀️ 👸 👰‍♀️ 💍 💎 👑 🎀 🌸 🌷 🌹 🌺 🌼 🌻 💐 🫧 🧴 🧼 ✨ ⭐ 🌟 💫 🔥 🦋',
  },
  {
    label: 'Agenda',
    icon: '📅',
    emojis: '📅 🗓️ ⏰ ⏳ ⌛ 🕐 🕑 🕒 🕓 🕔 🕕 🕖 🕗 🕘 🕙 🕚 🕛 📍 🗺️ 🚗 🏠 🏢 📞 📱 💬 💭 📸 📷 🎁 🎉 🎊 🥂 🍾 ☕ 🍰',
  },
  {
    label: 'Pagamento',
    icon: '💳',
    emojis: '💳 💰 💵 💸 🪙 🧾 ✅ ☑️ ✔️ ❌ ⚠️ ❗ ❓ 💯 🆗 🆕 🔝 ➡️ ⬅️ ⬆️ ⬇️ 🔗 📌 📎 📝 📄',
  },
];

const RECENT_KEY = 'browtique:emojis-recentes';

function readRecent(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(value) ? value.filter((v) => typeof v === 'string').slice(0, 24) : [];
  } catch {
    return [];
  }
}

export function EmojiPicker({ onPick, onClose }: { onPick: (emoji: string) => void; onClose: () => void }) {
  const [recent, setRecent] = useState<string[]>(readRecent);
  const [tab, setTab] = useState(recent.length ? -1 : 0);
  const box = useRef<HTMLDivElement>(null);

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
    const next = [emoji, ...recent.filter((e) => e !== emoji)].slice(0, 24);
    setRecent(next);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    onPick(emoji);
  }

  const list = tab === -1 ? recent : CATEGORIES[tab]!.emojis.split(' ');

  return (
    <div
      ref={box}
      role="dialog"
      aria-label="Emojis"
      className="absolute bottom-full left-3 z-20 mb-2 w-[min(22rem,calc(100vw-2rem))] rounded-2xl bg-white p-2 shadow-float ring-1 ring-linha"
    >
      <div className="mb-1 flex gap-0.5 border-b border-linha/70 pb-1" role="tablist">
        {recent.length > 0 && (
          <button type="button" role="tab" aria-selected={tab === -1} aria-label="Recentes" onClick={() => setTab(-1)} className={tabCls(tab === -1)}>
            🕘
          </button>
        )}
        {CATEGORIES.map((c, i) => (
          <button key={c.label} type="button" role="tab" aria-selected={tab === i} aria-label={c.label} title={c.label} onClick={() => setTab(i)} className={tabCls(tab === i)}>
            {c.icon}
          </button>
        ))}
      </div>
      <div className="grid max-h-56 grid-cols-8 gap-0.5 overflow-y-auto">
        {list.map((emoji, i) => (
          <button
            key={`${emoji}-${i}`}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => pick(emoji)}
            aria-label={emoji}
            className="flex size-9 items-center justify-center rounded-lg text-[22px] transition hover:bg-rosa-claro/25"
          >
            {emoji}
          </button>
        ))}
      </div>
    </div>
  );
}

const tabCls = (active: boolean) =>
  `flex size-9 items-center justify-center rounded-lg text-lg transition ${active ? 'bg-rosa-claro/30' : 'opacity-60 hover:opacity-100'}`;
