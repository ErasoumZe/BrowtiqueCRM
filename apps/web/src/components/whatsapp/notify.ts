import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useWhatsAppEvents } from './events';

const KEY = 'browtique:avisos';

export const notifySupported = () => typeof window !== 'undefined' && 'Notification' in window;

/** Preferência de avisos deste aparelho (cada pessoa liga no seu navegador). */
export function useNotifyPref(): [boolean, (on: boolean) => Promise<void>] {
  const [on, setOn] = useState(() => localStorage.getItem(KEY) === 'on');
  async function set(next: boolean) {
    if (next && notifySupported() && Notification.permission !== 'granted') {
      await Notification.requestPermission();
    }
    localStorage.setItem(KEY, next ? 'on' : 'off');
    window.dispatchEvent(new Event('browtique:avisos'));
    setOn(next);
  }
  useEffect(() => {
    const sync = () => setOn(localStorage.getItem(KEY) === 'on');
    window.addEventListener('browtique:avisos', sync);
    return () => window.removeEventListener('browtique:avisos', sync);
  }, []);
  return [on, set];
}

/** "Plim" curtinho, gerado no navegador (sem arquivo de áudio). */
export function chime() {
  try {
    const ctx = new AudioContext();
    const now = ctx.currentTime;
    [880, 1320].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, now + i * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.15, now + i * 0.12 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.12 + 0.25);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + i * 0.12);
      osc.stop(now + i * 0.12 + 0.3);
    });
    setTimeout(() => void ctx.close(), 800);
  } catch {
    // Sem áudio liberado (o navegador exige um clique antes): fica só a notificação.
  }
}

/**
 * Avisa mensagem nova da cliente (som, contador no título da aba e notificação do navegador)
 * quando a pessoa não está olhando aquela conversa.
 */
export function useIncomingNotifications(enabled: boolean) {
  const navigate = useNavigate();
  const [on] = useNotifyPref();
  useEffect(() => {
    const reset = () => {
      if (!document.hidden) document.title = document.title.replace(/^\(\d+\) /, '');
    };
    document.addEventListener('visibilitychange', reset);
    return () => document.removeEventListener('visibilitychange', reset);
  }, []);
  useWhatsAppEvents((e) => {
    if (!enabled || !on || e.type !== 'message' || !e.incoming) return;
    const viewing = !document.hidden && window.location.pathname === `/whatsapp/${e.conversationId}`;
    if (viewing) return;
    chime();
    if (document.hidden) {
      const n = Number(/^\((\d+)\)/.exec(document.title)?.[1] ?? 0) + 1;
      document.title = `(${n}) ${document.title.replace(/^\(\d+\) /, '')}`;
    }
    if (notifySupported() && Notification.permission === 'granted' && (document.hidden || !window.location.pathname.startsWith('/whatsapp'))) {
      const n = new Notification(e.incoming.name, { body: e.incoming.preview, icon: '/icon-192.png', tag: e.conversationId });
      n.onclick = () => {
        window.focus();
        navigate(`/whatsapp/${e.conversationId}`);
        n.close();
      };
    }
  });
}
