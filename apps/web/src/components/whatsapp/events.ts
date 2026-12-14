import type { WhatsAppEvent } from '@browtique/shared';
import { useEffect, useRef } from 'react';

// Uma só conexão de tempo real para a tela inteira (o navegador limita conexões abertas).
const listeners = new Set<(e: WhatsAppEvent) => void>();
let source: EventSource | null = null;
let retry: ReturnType<typeof setTimeout> | null = null;
let wait = 2000;
let dropped = false;

const notify = (e: WhatsAppEvent) => {
  for (const l of listeners) l(e);
};

function open() {
  if (source || listeners.size === 0) return;
  const s = new EventSource('/api/whatsapp/events');
  source = s;
  s.onopen = () => {
    wait = 2000;
    // Voltou depois de cair (ex.: o sistema foi atualizado): busca o que chegou nesse meio tempo.
    if (dropped) notify({ type: 'resync' });
    dropped = false;
  };
  s.onmessage = (msg) => notify(JSON.parse(msg.data as string) as WhatsAppEvent);
  s.onerror = () => {
    dropped = true;
    // Se o servidor respondeu com erro (atualização, sem internet), o navegador desiste: reabrimos nós.
    if (s.readyState === EventSource.CLOSED) {
      source = null;
      if (!retry) {
        retry = setTimeout(() => {
          retry = null;
          open();
        }, wait);
        wait = Math.min(wait * 2, 30_000);
      }
    }
  };
}

function close() {
  source?.close();
  source = null;
  if (retry) clearTimeout(retry);
  retry = null;
}

// Voltou para a aba/app (o celular pausa a página em segundo plano): reconecta e atualiza.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || listeners.size === 0) return;
    if (!source || source.readyState === EventSource.CLOSED) {
      close();
      open();
    }
    notify({ type: 'resync' });
  });
}

function subscribe(fn: (e: WhatsAppEvent) => void) {
  listeners.add(fn);
  open();
  return () => {
    listeners.delete(fn);
    if (listeners.size === 0) close();
  };
}

/** Escuta o servidor em tempo real; se a conexão cair, reabre sozinha e avisa para buscar o que faltou. */
export function useWhatsAppEvents(onEvent: (e: WhatsAppEvent) => void) {
  const handler = useRef(onEvent);
  handler.current = onEvent;
  useEffect(() => subscribe((e) => handler.current(e)), []);
}
