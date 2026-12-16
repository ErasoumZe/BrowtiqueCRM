import {
  NOTIFICATION_INFO,
  NOTIFICATION_LEVELS,
  type AppNotification,
  type NotificationLevel,
  type NotificationList,
  type NotificationPref,
} from '@browtique/shared';
import { Bell, Settings2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { api, errorMessage } from '../api';
import { Modal } from './Modal';
import { Alert, Button, Switch } from './ui';
import { chime, notifySupported, useNotifyPref } from './whatsapp/notify';

const POLL_MS = 30_000;
const LEVEL_DOT: Record<NotificationLevel, string> = { urgente: 'bg-red-600', rotina: 'bg-amber-500', info: 'bg-emerald-600' };
const LEVEL_LABEL: Record<NotificationLevel, string> = { urgente: '🔴 Urgentes', rotina: '🟡 Rotina', info: '🟢 Informativos' };

function ago(iso: string): string {
  const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? 'ontem' : `há ${d} dias`;
}

/** Busca os avisos de tempos em tempos; avisos urgentes novos tocam o "plim" e aparecem no navegador. */
function useNotifications() {
  const [data, setData] = useState<NotificationList | null>(null);
  const [soundOn] = useNotifyPref();
  const seen = useRef<Set<string> | null>(null);
  const navigate = useNavigate();

  const load = useCallback(async () => {
    try {
      const list = await api<NotificationList>('/notifications');
      // Primeira busca só marca o que já existia; daí em diante, urgente novo e não lido avisa.
      if (seen.current) {
        const fresh = list.items.filter((n) => !n.readAt && !seen.current!.has(n.id) && n.level === 'urgente');
        if (fresh.length && soundOn) {
          chime();
          if (notifySupported() && Notification.permission === 'granted') {
            for (const n of fresh.slice(0, 3)) {
              const pop = new Notification(n.title, { body: n.body, icon: '/icon-192.png', tag: n.id });
              pop.onclick = () => {
                window.focus();
                if (n.link) navigate(n.link);
                pop.close();
              };
            }
          }
        }
      }
      seen.current = new Set(list.items.map((n) => n.id));
      setData(list);
    } catch {
      // Sem conexão: tenta de novo na próxima volta.
    }
  }, [soundOn, navigate]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), POLL_MS);
    const onFocus = () => void load();
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [load]);

  return { data, setData, reload: load };
}

/** Sino dos avisos: contador de não lidos e, ao tocar, a lista com atalho para cada assunto. */
export function NotificationBell({ className = '' }: { className?: string }) {
  const { data, setData, reload } = useNotifications();
  const [open, setOpen] = useState(false);
  const [prefs, setPrefs] = useState(false);
  const navigate = useNavigate();
  const unread = data?.unread ?? 0;

  async function openItem(n: AppNotification) {
    if (!n.readAt) setData(await api<NotificationList>(`/notifications/${n.id}/read`, { method: 'POST' }));
    setOpen(false);
    if (n.link) navigate(n.link);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          void reload();
        }}
        aria-label={unread ? `Avisos: ${unread} não lidos` : 'Avisos'}
        title="Avisos"
        className={`relative rounded-full p-2 text-tinta/55 transition hover:bg-tinta/[0.06] hover:text-bordo ${className}`}
      >
        <Bell className="size-[18px]" strokeWidth={1.8} />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-bordo px-1 text-[10px] font-semibold text-white tabular-nums">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open && (
        <Modal title="Avisos" onClose={() => setOpen(false)}>
          <div className="-mt-1 mb-3 flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={!unread}
              onClick={async () => setData(await api<NotificationList>('/notifications/read-all', { method: 'POST' }))}
              className="text-sm font-medium text-bordo disabled:text-tinta/35"
            >
              Marcar tudo como lido
            </button>
            <button type="button" onClick={() => setPrefs(true)} className="inline-flex items-center gap-1 text-sm font-medium text-tinta/65 hover:text-bordo">
              <Settings2 className="size-4" /> Preferências
            </button>
          </div>
          {!data?.items.length ? (
            <p className="py-8 text-center text-sm text-tinta/50">Nenhum aviso por enquanto.</p>
          ) : (
            <ul className="list-card max-h-[60dvh] overflow-y-auto" aria-label="Lista de avisos">
              {data.items.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => void openItem(n)}
                    className={`flex w-full gap-3 px-4 py-3 text-left transition hover:bg-fundo ${n.readAt ? 'opacity-60' : ''}`}
                  >
                    <span className={`mt-1.5 size-2.5 shrink-0 rounded-full ${LEVEL_DOT[n.level]}`} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className={`truncate ${n.readAt ? '' : 'font-semibold'}`}>{n.title}</span>
                        <span className="shrink-0 text-xs text-tinta/45">{ago(n.createdAt)}</span>
                      </span>
                      {n.body && <span className="mt-0.5 block text-sm text-tinta/65">{n.body}</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {prefs && <PrefsDialog onClose={() => setPrefs(false)} />}
        </Modal>
      )}
    </>
  );
}

function PrefsDialog({ onClose }: { onClose: () => void }) {
  const [prefs, setPrefs] = useState<NotificationPref[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [soundOn, setSoundOn] = useNotifyPref();

  useEffect(() => {
    api<NotificationPref[]>('/notifications/prefs')
      .then(setPrefs)
      .catch((err) => setError(errorMessage(err)));
  }, []);

  async function toggle(kind: NotificationPref['kind'], enabled: boolean) {
    try {
      setPrefs(await api<NotificationPref[]>('/notifications/prefs', { method: 'PUT', body: [{ kind, enabled }] }));
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Modal title="Preferências de avisos" onClose={onClose}>
      {error && <Alert>{error}</Alert>}
      <div className="mb-4 flex items-center justify-between gap-3 rounded-xl bg-fundo px-4 py-3">
        <span className="text-sm">
          <b className="font-medium">Som e aviso do navegador</b>
          <span className="block text-tinta/55">Nos avisos urgentes, toca o "plim" e aparece o aviso do navegador (vale para este aparelho).</span>
        </span>
        <Switch checked={soundOn} label="Som e aviso do navegador" onChange={() => void setSoundOn(!soundOn)} />
      </div>
      {prefs &&
        NOTIFICATION_LEVELS.map((level) => (
          <div key={level} className="mb-4">
            <p className="mb-1.5 text-sm font-semibold">{LEVEL_LABEL[level]}</p>
            <ul className="list-card">
              {prefs
                .filter((p) => NOTIFICATION_INFO[p.kind].level === level)
                .map((p) => (
                  <li key={p.kind} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <span className="min-w-0 text-sm">
                      <span className="block font-medium">{NOTIFICATION_INFO[p.kind].label}</span>
                      <span className="block text-tinta/55">{NOTIFICATION_INFO[p.kind].description}</span>
                    </span>
                    <Switch checked={p.enabled} label={NOTIFICATION_INFO[p.kind].label} onChange={() => void toggle(p.kind, !p.enabled)} />
                  </li>
                ))}
            </ul>
          </div>
        ))}
      <Button variant="ghost" className="w-full" onClick={onClose}>
        Fechar
      </Button>
    </Modal>
  );
}
