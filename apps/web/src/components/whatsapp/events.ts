import type { WhatsAppEvent } from '@browtique/shared';
import { useEffect, useRef } from 'react';

// Uma só conexão de tempo real para a tela inteira (o navegador limita conexões abertas).
const listeners = new Set<(e: WhatsAppEvent) => void>();
let source: EventSource | null = null;

function subscribe(fn: (e: WhatsAppEvent) => void) {
  listeners.add(fn);
  if (!source) {
    source = new EventSource('/api/whatsapp/events');
    source.onmessage = (msg) => {
      const event = JSON.parse(msg.data as string) as WhatsAppEvent;
      for (const l of listeners) l(event);
    };
  }
  return () => {
    listeners.delete(fn);
    if (listeners.size === 0) {
      source?.close();
      source = null;
    }
  };
}

/** Escuta o servidor em tempo real; o navegador reconecta sozinho se a conexão cair. */
export function useWhatsAppEvents(onEvent: (e: WhatsAppEvent) => void) {
  const handler = useRef(onEvent);
  handler.current = onEvent;
  useEffect(() => subscribe((e) => handler.current(e)), []);
}
