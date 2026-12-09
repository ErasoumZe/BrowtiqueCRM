import { useState } from 'react';

/**
 * Preferências deste aparelho: tema escuro e modo privacidade (borra nomes, fotos e mensagens,
 * como no WaSeller; passar o mouse ou tocar mostra). Ficam salvas no navegador.
 */
export type Pref = 'escuro' | 'privacidade';
const KEY = (p: Pref) => `browtique:${p}`;

export function applyPrefs() {
  for (const p of ['escuro', 'privacidade'] as const) {
    document.documentElement.classList.toggle(p, localStorage.getItem(KEY(p)) === '1');
  }
}

export function usePref(p: Pref): [boolean, () => void] {
  const [on, setOn] = useState(() => localStorage.getItem(KEY(p)) === '1');
  const toggle = () => {
    const next = !on;
    localStorage.setItem(KEY(p), next ? '1' : '0');
    document.documentElement.classList.toggle(p, next);
    setOn(next);
  };
  return [on, toggle];
}
