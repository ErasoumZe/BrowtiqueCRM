import {
  EPHEMERAL_OPTIONS,
  formatPhone,
  isMuted,
  MESSAGE_TYPE_PLACEHOLDER,
  MUTE_OPTIONS,
  previewLabel,
  type ChatMessage,
  type ChatSearchHit,
  type Conversation,
  type Tag,
  type WhatsAppStatus,
} from '@browtique/shared';
import { STAGE_COLOR } from '../components/funnel/stageUi';
import { TAG_STYLE } from '../components/whatsapp/tagUi';

/** Aba do funil (pasta) com quantas conversas há nela. */
interface StageTab {
  id: string;
  name: string;
  color: string;
  funnelId: string;
  funnelName: string;
  count: number;
}
import {
  AlertTriangle,
  ArrowDown,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  FlaskConical,
  Loader2,
  MessageCircle,
  MessageSquareText,
  MoreVertical,
  Pin,
  Plus,
  Search,
  Smartphone,
  X,
  Bell,
  BellOff,
  Archive,
  ArchiveRestore,
  Ban,
  CalendarSearch,
  CheckSquare,
  Copy,
  Eraser,
  Forward as ForwardIcon,
  Star,
  Timer,
  Trash2,
  UserRound,
  Users,
} from 'lucide-react';
import { notifySupported, useNotifyPref } from '../components/whatsapp/notify';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { CHAT_PATTERN, CHAT_PATTERN_SIZE } from '../brand/chatPattern';
import { Alert, Button, Empty, ScrollRow, SearchField } from '../components/ui';
import { StageBar } from '../components/funnel/StageBar';
import { PendingCharges } from '../components/payments/PixUi';
import { ConversationBars } from '../components/whatsapp/ScheduleUi';
import { Composer } from '../components/whatsapp/Composer';
import { ContactPanel } from '../components/whatsapp/ContactPanel';
import { ForwardDialog, MessageInfoDialog } from '../components/whatsapp/MessageDialogs';
import { ConversationAvatar, displayName } from '../components/whatsapp/ConversationAvatar';
import { ConnectionDialog, NewConversationDialog, PROVIDER_LABEL, SimulatorDialog } from '../components/whatsapp/Dialogs';
import { useWhatsAppEvents } from '../components/whatsapp/events';
import { MessageBubble, type BubbleActions } from '../components/whatsapp/MessageBubble';
import { EditMessageDialog, LocationDialog, PollDialog } from '../components/whatsapp/ChatExtraDialogs';
import { MediaViewer } from '../components/whatsapp/MediaViewer';

type Filter = 'todas' | 'nao_lidas' | 'minhas' | 'sem_atendimento' | 'robo' | 'grupos' | 'arquivadas';
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'todas', label: 'Todas' },
  { value: 'nao_lidas', label: 'Não lidas' },
  { value: 'minhas', label: 'Minhas' },
  { value: 'sem_atendimento', label: 'Sem atendente' },
  { value: 'robo', label: 'Robô atendendo' },
  { value: 'grupos', label: 'Grupos' },
  { value: 'arquivadas', label: 'Arquivadas' },
];
const PAGE = 100;

/** "visto por último hoje às 14:05" / "ontem às 9:10" / "12/12 às 18:00". */
function lastSeenLabel(iso: string) {
  const time = new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
  if (dayKey(iso) === dayKey(new Date().toISOString())) return `visto por último hoje às ${time}`;
  if (dayKey(iso) === dayKey(new Date(Date.now() - 86_400_000).toISOString())) return `visto por último ontem às ${time}`;
  return `visto por último em ${new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit' }).format(new Date(iso))} às ${time}`;
}
type Features = WhatsAppStatus['features'] | undefined;

const TZ = 'America/Sao_Paulo';

const dayKey = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(iso));

function shortWhen(iso: string | null) {
  if (!iso) return '';
  if (dayKey(iso) === dayKey(new Date().toISOString())) {
    return new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
  }
  if (dayKey(iso) === dayKey(new Date(Date.now() - 86_400_000).toISOString())) return 'Ontem';
  return new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: '2-digit' }).format(new Date(iso));
}

function dayLabel(iso: string) {
  const key = dayKey(iso);
  if (key === dayKey(new Date().toISOString())) return 'Hoje';
  if (key === dayKey(new Date(Date.now() - 86_400_000).toISOString())) return 'Ontem';
  return new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso));
}

type Presence = { online: boolean; lastSeen: string | null };

/** "Digitando…" das clientes, por conversa; some sozinho se o aviso de parar não chegar. */
function useTyping() {
  const [typing, setTyping] = useState<Record<string, boolean>>({});
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const set = useCallback((conversationId: string, on: boolean) => {
    clearTimeout(timers.current[conversationId]);
    setTyping((t) => (t[conversationId] === on ? t : { ...t, [conversationId]: on }));
    if (on) timers.current[conversationId] = setTimeout(() => setTyping((t) => ({ ...t, [conversationId]: false })), 15_000);
  }, []);
  return [typing, set] as const;
}

function ConversationList({
  conversations,
  selectedId,
  typing,
  avatars,
  onPin,
  onArchive,
}: {
  conversations: Conversation[];
  selectedId: string | undefined;
  typing: Record<string, boolean>;
  avatars: boolean;
  onPin: (c: Conversation) => void;
  onArchive: (c: Conversation) => void;
}) {
  if (conversations.length === 0) {
    return <p className="px-5 py-10 text-center text-sm text-tinta/45">Nenhuma conversa por aqui.</p>;
  }
  return (
    <ul>
      {conversations.map((c) => {
        const active = c.id === selectedId;
        return (
          <li key={c.id} className="group relative">
            <Link
              to={c.searchHit ? `/whatsapp/${c.id}?msg=${c.searchHit.messageId}` : `/whatsapp/${c.id}`}
              aria-current={active ? 'true' : undefined}
              className={`flex items-center gap-3 px-3 py-2.5 transition ${active ? 'bg-rosa-claro/25' : 'hover:bg-tinta/[0.035]'}`}
            >
              <span className="privado flex shrink-0"><ConversationAvatar conversation={c} enabled={avatars} className="size-12 text-[15px]" /></span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-2">
                  <span className={`privado flex min-w-0 flex-1 items-center gap-1 truncate text-[15.5px] ${c.unreadCount ? 'font-semibold' : ''}`}>
                    {c.isGroup && <Users className="size-3.5 shrink-0 text-tinta/45" aria-label="Grupo" />}
                    <span className="truncate">{displayName(c)}</span>
                  </span>
                  <span className={`shrink-0 text-xs ${c.unreadCount ? 'font-semibold text-bordo' : 'text-tinta/45'}`}>{shortWhen(c.lastMessageAt)}</span>
                </span>
                <span className="mt-0.5 flex items-center gap-1.5">
                  {typing[c.id] ? (
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-rosa">digitando…</span>
                  ) : c.searchHit ? (
                    <span className="privado min-w-0 flex-1 truncate text-sm text-tinta/70">🔎 {c.searchHit.body}</span>
                  ) : (
                    <span className={`privado min-w-0 flex-1 truncate text-sm ${c.unreadCount ? 'text-tinta/80' : 'text-tinta/50'}`}>
                      {previewLabel(c.lastMessagePreview) || 'Sem mensagens'}
                    </span>
                  )}
                  {isMuted(c) && <BellOff className="size-3.5 shrink-0 text-tinta/40" aria-label="Silenciada" />}
                  {c.blocked && <Ban className="size-3.5 shrink-0 text-tinta/40" aria-label="Bloqueado" />}
                  {c.attention && <AlertTriangle className="size-3.5 shrink-0 text-[#b07d12]" aria-label={c.attention.text} />}
                  {c.pinned && <Pin className="size-3.5 shrink-0 rotate-45 text-tinta/40" aria-label="Fixada" />}
                  {c.unreadCount > 0 && (
                    <span
                      className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-bordo px-1.5 text-[11px] font-semibold text-white tabular-nums"
                      aria-label={`${c.unreadCount} não lidas`}
                    >
                      {c.unreadCount}
                    </span>
                  )}
                </span>
                {c.tags.length > 0 && (
                  <span className="mt-1 flex flex-wrap gap-1">
                    {c.tags.map((t) => (
                      <span key={t.id} className={`rounded-md px-1.5 py-px text-[10px] font-semibold tracking-wide ${TAG_STYLE[t.color]}`}>
                        {t.name}
                      </span>
                    ))}
                  </span>
                )}
              </span>
            </Link>
            <span className="absolute top-2 right-2 hidden gap-1 group-hover:flex">
              <button
                type="button"
                onClick={() => onArchive(c)}
                aria-label={c.archived ? `Desarquivar ${displayName(c)}` : `Arquivar ${displayName(c)}`}
                title={c.archived ? 'Desarquivar' : 'Arquivar'}
                className="rounded-full bg-white p-1.5 text-tinta/50 shadow-sm ring-1 ring-linha hover:text-bordo"
              >
                {c.archived ? <ArchiveRestore className="size-3.5" /> : <Archive className="size-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => onPin(c)}
                aria-label={c.pinned ? `Desafixar ${displayName(c)}` : `Fixar ${displayName(c)}`}
                title={c.pinned ? 'Desafixar' : 'Fixar no topo'}
                className="rounded-full bg-white p-1.5 text-tinta/50 shadow-sm ring-1 ring-linha hover:text-bordo"
              >
                <Pin className={`size-3.5 ${c.pinned ? '' : 'rotate-45'}`} />
              </button>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Junta a página mais recente com as mensagens antigas já carregadas (sem repetir). */
function merge(older: ChatMessage[], latest: ChatMessage[]): ChatMessage[] {
  if (!latest.length) return older;
  const first = latest[0]!.createdAt;
  const ids = new Set(latest.map((m) => m.id));
  return [...older.filter((m) => !ids.has(m.id) && m.createdAt < first), ...latest];
}

function Thread({
  conversation,
  features,
  typing,
  presence,
  onChanged,
}: {
  conversation: Conversation;
  features: Features;
  typing: boolean;
  presence: Presence | undefined;
  onChanged: () => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const loadedRef = useRef<ChatMessage[]>([]);
  loadedRef.current = messages ?? [];
  const [hasMore, setHasMore] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [forwarding, setForwarding] = useState<ChatMessage[] | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [pollOpen, setPollOpen] = useState(false);
  const [locationOpen, setLocationOpen] = useState(false);
  // Visualizador de fotos e vídeos (id da mensagem que abriu).
  const [viewer, setViewer] = useState<string | null>(null);
  // Fixadas no topo (até 3, a mais recente primeiro) e qual delas a barra mostra.
  const [pinnedList, setPinnedList] = useState<ChatMessage[]>([]);
  const [pinIndex, setPinIndex] = useState(0);
  // Resultados da busca na conversa (no servidor: todas as mensagens), mais recentes primeiro.
  const [hits, setHits] = useState<ChatSearchHit[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  // Selecionar várias: ids marcados (null = fora do modo de seleção).
  const [selection, setSelection] = useState<Set<string> | null>(null);
  // Divisória "não lidas": quantas estavam sem ler quando a conversa abriu.
  const [unreadMark, setUnreadMark] = useState(conversation.unreadCount);
  const [params, setParams] = useSearchParams();
  const isAdminUser = useAuth().me?.role === 'admin';
  const [info, setInfo] = useState<ChatMessage | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [panel, setPanel] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [term, setTerm] = useState('');
  const [hit, setHit] = useState(0);
  const [flash, setFlash] = useState<string | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const [newBelow, setNewBelow] = useState(0);
  // Muda quando chega evento da conversa: recarrega as cobranças em aberto.
  const [chargesKey, setChargesKey] = useState(0);
  const { me } = useAuth();
  const navigateTo = useNavigate();
  const scroller = useRef<HTMLDivElement>(null);
  const keepFromBottom = useRef<number | null>(null);
  const id = conversation.id;
  const name = displayName(conversation);

  const scrollToBottom = (smooth = false) => {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    setNewBelow(0);
  };

  const loadPinned = useCallback(() => {
    void api<ChatMessage[]>(`/whatsapp/conversations/${id}/pinned`).then(
      (list) => {
        setPinnedList(list);
        setPinIndex((i) => (i < list.length ? i : 0));
      },
      () => {},
    );
  }, [id]);

  const load = useCallback(async () => {
    loadPinned();
    try {
      // Já subiu para as antigas: atualiza todas as que estão na tela (estrela, reação, fixar numa antiga).
      const oldest = loadedRef.current.length > 50 ? loadedRef.current[0] : undefined;
      const latest = await api<ChatMessage[]>(`/whatsapp/conversations/${id}/messages${oldest ? `?since=${oldest.id}` : ''}`);
      setMessages((prev) => {
        if (prev === null) setHasMore(latest.length >= 50);
        return merge(prev ?? [], latest);
      });
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [id, loadPinned]);

  useEffect(() => {
    setMessages(null);
    setPinnedList([]);
    setPinIndex(0);
    setViewer(null);
    setHits([]);
    setError(null);
    setReplyTo(null);
    setSelection(null);
    setMenuOpen(false);
    setUnreadMark(conversation.unreadCount);
    setSearchOpen(false);
    setTerm('');
    setHasMore(true);
    setAtBottom(true);
    void load();
    // Passa a receber o "digitando…" desta cliente.
    void api(`/whatsapp/conversations/${id}/watch`, { method: 'POST' }).catch(() => {});
  }, [load, id]);

  // Abrir a conversa marca como lida.
  useEffect(() => {
    if (conversation.unreadCount > 0) {
      void api(`/whatsapp/conversations/${id}/read`, { method: 'POST' }).then(onChanged, () => {});
    }
  }, [id, conversation.unreadCount, onChanged]);

  useWhatsAppEvents((e) => {
    if (e.type === 'resync') return void load();
    if (e.type === 'conversation' && e.conversationId === id) setChargesKey((k) => k + 1);
    if (e.type === 'message' && e.conversationId === id) {
      setChargesKey((k) => k + 1);
      if (!atBottom) setNewBelow((n) => n + 1);
      void load();
    }
  });

  async function loadOlder() {
    if (!messages?.length || loadingOlder || !hasMore) return;
    setLoadingOlder(true);
    const el = scroller.current;
    keepFromBottom.current = el ? el.scrollHeight - el.scrollTop : null;
    try {
      const older = await api<ChatMessage[]>(`/whatsapp/conversations/${id}/messages?before=${encodeURIComponent(messages[0]!.createdAt)}`);
      setHasMore(older.length >= 50);
      setMessages((prev) => [...older.filter((m) => !prev?.some((p) => p.id === m.id)), ...(prev ?? [])]);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoadingOlder(false);
    }
  }

  // Mantém a posição ao carregar mensagens antigas; desce sozinho quando chega mensagem e já estava no fim.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !messages) return;
    if (keepFromBottom.current !== null) {
      el.scrollTop = el.scrollHeight - keepFromBottom.current;
      keepFromBottom.current = null;
    } else if (atBottom) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages]); // eslint-disable-line react-hooks/exhaustive-deps

  function onScroll() {
    const el = scroller.current;
    if (!el) return;
    const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    setAtBottom(bottom);
    if (bottom) setNewBelow(0);
    if (el.scrollTop < 60) void loadOlder();
  }

  /**
   * Vai até a mensagem (citação, busca, fixada, mídia) e faz ela piscar.
   * Se ela é antiga e não está na tela, carrega de uma vez tudo desde ela.
   */
  async function jump(messageId: string) {
    const first = messages?.[0];
    if (!document.getElementById(`msg-${messageId}`) && first) {
      try {
        const older = await api<ChatMessage[]>(
          `/whatsapp/conversations/${id}/messages?since=${messageId}&before=${encodeURIComponent(first.createdAt)}`,
        );
        if (older.length) {
          setAtBottom(false);
          setMessages((prev) => [...older.filter((m) => !prev?.some((p) => p.id === m.id)), ...(prev ?? [])]);
          await new Promise((r) => setTimeout(r, 80));
        }
      } catch {
        /* segue com o que já tem */
      }
    }
    document.getElementById(`msg-${messageId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setFlash(messageId);
    setTimeout(() => setFlash(null), 1500);
  }

  // Veio da busca da lista (?msg=…): abre direto na mensagem encontrada.
  const target = params.get('msg');
  useEffect(() => {
    if (!target || !messages) return;
    void jump(target);
    params.delete('msg');
    setParams(params, { replace: true });
  }, [target, messages === null]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Ir para uma data: carrega as mais antigas até chegar no dia e vai até a primeira mensagem dele. */
  async function goToDate(date: string) {
    if (!date) return;
    let list = messages ?? [];
    for (let i = 0; i < 40 && hasMore && (!list.length || dayKey(list[0]!.createdAt) > date); i++) {
      const older = await api<ChatMessage[]>(`/whatsapp/conversations/${id}/messages?before=${encodeURIComponent(list[0]!.createdAt)}`);
      setHasMore(older.length >= 50);
      list = [...older.filter((m) => !list.some((p) => p.id === m.id)), ...list];
      setMessages(list);
      if (older.length < 50) break;
    }
    const first = list.find((m) => dayKey(m.createdAt) >= date);
    if (first) {
      await new Promise((r) => setTimeout(r, 80));
      void jump(first.id);
    } else setNotice('Nenhuma mensagem nessa data.');
  }

  // Onde fica a divisória "mensagens não lidas": antes da N-ésima recebida, contando do fim.
  const unreadStart = useMemo(() => {
    if (!messages || unreadMark <= 0) return null;
    let count = 0;
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i]!.direction === 'in') count++;
      if (count === unreadMark) return messages[i]!.id;
    }
    return messages[0]?.id ?? null;
  }, [messages, unreadMark]);

  // Busca no servidor (em todas as mensagens da conversa), com uma pausa curta enquanto digita.
  useEffect(() => {
    const q = term.trim();
    setHit(0);
    if (q.length < 2) {
      setHits([]);
      return;
    }
    const t = setTimeout(() => {
      void api<ChatSearchHit[]>(`/whatsapp/conversations/${id}/search?q=${encodeURIComponent(q)}`).then(
        (r) => {
          setHits(r);
          if (r[0]) void jump(r[0].id);
        },
        () => setHits([]),
      );
    }, 300);
    return () => clearTimeout(t);
  }, [term, id]); // eslint-disable-line react-hooks/exhaustive-deps
  function nextHit(dir: -1 | 1) {
    if (!hits.length) return;
    const n = (hit + dir + hits.length) % hits.length;
    setHit(n);
    void jump(hits[n]!.id);
  }

  const replace = (updated: ChatMessage) => setMessages((prev) => prev?.map((x) => (x.id === updated.id ? updated : x)) ?? prev);
  const actions: BubbleActions = {
    onReply: setReplyTo,
    onJump: (mid) => void jump(mid),
    onReact: async (m, emoji) => {
      try {
        replace(await api<ChatMessage>(`/whatsapp/messages/${m.id}/reaction`, { method: 'POST', body: { emoji } }));
      } catch (err) {
        setError(errorMessage(err));
      }
    },
    onDelete: async (m) => {
      if (!window.confirm('Apagar esta mensagem para todos? A cliente também deixa de ver.')) return;
      try {
        replace(await api<ChatMessage>(`/whatsapp/messages/${m.id}/delete`, { method: 'POST' }));
      } catch (err) {
        setError(errorMessage(err));
      }
    },
    onForward: (m) => setForwarding([m]),
    onEdit: (m) => setEditing(m),
    onDeleteForMe: async (m) => {
      if (!window.confirm('Apagar esta mensagem para você? Ela some do sistema; a cliente continua vendo.')) return;
      try {
        await api('/whatsapp/messages/delete-for-me', { method: 'POST', body: { messageIds: [m.id] } });
        setMessages((prev) => prev?.filter((x) => x.id !== m.id) ?? prev);
      } catch (err) {
        setError(errorMessage(err));
      }
    },
    onSelect: (m) =>
      setSelection((sel) => {
        const next = new Set(sel ?? []);
        if (next.has(m.id)) next.delete(m.id);
        else next.add(m.id);
        return next;
      }),
    onTranscribe: async (m) => {
      setNotice('Transcrevendo o áudio…');
      try {
        replace(await api<ChatMessage>(`/whatsapp/messages/${m.id}/transcribe`, { method: 'POST' }));
        setNotice(null);
      } catch (err) {
        setNotice(null);
        setError(errorMessage(err));
      }
    },
    onRetry: async (m) => {
      setError(null);
      replace({ ...m, status: 'pendente' });
      try {
        const sent = await api<ChatMessage>(`/whatsapp/messages/${m.id}/retry`, { method: 'POST' });
        replace(sent);
        if (sent.status === 'falhou') setError('Ainda não saiu. Confira se o WhatsApp está conectado (WhatsApp › Celular) e tente de novo.');
      } catch (err) {
        replace(m);
        setError(errorMessage(err));
      }
    },
    onDiscard: async (m) => {
      if (!window.confirm('Descartar esta mensagem? Ela não foi enviada; a cliente não recebeu.')) return;
      try {
        await api(`/whatsapp/messages/${m.id}/discard`, { method: 'POST' });
        setMessages((prev) => prev?.filter((x) => x.id !== m.id) ?? prev);
      } catch (err) {
        setError(errorMessage(err));
      }
    },
    onInfo: (m) => setInfo(m),
    onStar: async (m) => {
      try {
        replace(await api<ChatMessage>(`/whatsapp/messages/${m.id}/star`, { method: 'POST', body: { starred: !m.starred } }));
      } catch (err) {
        setError(errorMessage(err));
      }
    },
    onPin: async (m, seconds) => {
      try {
        replace(await api<ChatMessage>(`/whatsapp/messages/${m.id}/pin`, { method: 'POST', body: seconds ? { pinned: true, seconds } : { pinned: false } }));
        // Até 3 fixadas: a quarta tira a mais antiga. Recarrega para todas ficarem certas.
        void load();
      } catch (err) {
        setError(errorMessage(err));
      }
    },
    onOpenMedia: (m) => setViewer(m.id),
    onDownload: async (m) => {
      setNotice('Baixando o arquivo do WhatsApp…');
      try {
        replace(await api<ChatMessage>(`/whatsapp/messages/${m.id}/download`, { method: 'POST' }));
        setNotice(null);
      } catch (err) {
        setNotice(null);
        setError(errorMessage(err));
      }
    },
  };
  const pinned = pinnedList[pinIndex] ?? pinnedList[0] ?? null;
  const chosen = messages?.filter((m) => selection?.has(m.id)) ?? [];

  /** Ações de várias mensagens selecionadas. */
  async function bulk(kind: 'star' | 'delete' | 'copy') {
    if (!chosen.length) return;
    try {
      if (kind === 'copy') {
        await navigator.clipboard?.writeText(chosen.filter((m) => m.body).map((m) => m.body).join('\n'));
        setNotice(`${chosen.length} mensagem(ns) copiada(s).`);
      } else if (kind === 'star') {
        const starred = !chosen.every((m) => m.starred);
        for (const m of chosen) replace(await api<ChatMessage>(`/whatsapp/messages/${m.id}/star`, { method: 'POST', body: { starred } }));
      } else {
        if (!window.confirm(`Apagar ${chosen.length} mensagem(ns) para você? Elas somem do sistema; a cliente continua vendo.`)) return;
        await api('/whatsapp/messages/delete-for-me', { method: 'POST', body: { messageIds: chosen.map((m) => m.id) } });
        setMessages((prev) => prev?.filter((x) => !selection?.has(x.id)) ?? prev);
      }
      setSelection(null);
      setTimeout(() => setNotice(null), 2500);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  /** Opções da conversa (menu ⋮). */
  async function manage(path: string, body?: unknown, method: 'POST' | 'DELETE' = 'POST') {
    setMenuOpen(false);
    try {
      await api(`/whatsapp/conversations/${id}${path}`, { method, ...(body ? { body } : {}) });
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  function onSent(sent?: ChatMessage) {
    if (sent) setMessages((prev) => (prev && !prev.some((m) => m.id === sent.id) ? [...prev, sent] : prev));
    setAtBottom(true);
    requestAnimationFrame(() => scrollToBottom());
    onChanged();
  }

  const subtitle = typing
    ? 'digitando…'
    : conversation.isGroup
      ? 'Grupo'
      : presence?.online
        ? 'online'
        : [
            presence?.lastSeen ? lastSeenLabel(presence.lastSeen) : formatPhone(conversation.phone),
            conversation.client ? 'cliente' : 'ainda não é cliente',
            conversation.assignedTo ? `com ${conversation.assignedTo.name.split(' ')[0]}` : 'ninguém assumiu',
          ].join(' · ');
  const menuItem = 'flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-[14px] hover:bg-tinta/[0.05]';

  return (
    <div className="relative flex h-full min-h-0">
      <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col pb-[env(safe-area-inset-bottom)] lg:pb-0">
        <header className="flex h-[62px] shrink-0 items-center gap-2 border-b border-linha/70 bg-white px-3">
          <Link to="/whatsapp" className="-ml-1 rounded-full p-1 text-bordo lg:hidden" aria-label="Voltar para conversas">
            <ChevronLeft className="size-6" strokeWidth={2.2} />
          </Link>
          <button type="button" onClick={() => setPanel(true)} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-label="Dados do contato">
            <span className="privado flex shrink-0"><ConversationAvatar conversation={conversation} enabled={features?.avatar ?? false} className="size-10 text-[13px]" /></span>
            <span className="min-w-0">
              <span className="privado block truncate font-semibold">{name}</span>
              <span className={`flex items-center gap-1 truncate text-xs ${typing || presence?.online ? 'font-medium text-rosa' : 'text-tinta/50'}`}>
                {conversation.ephemeralSeconds ? <Timer className="size-3 shrink-0" aria-label="Mensagens temporárias ligadas" /> : null}
                <span className="truncate">{subtitle}</span>
              </span>
            </span>
          </button>
          <button
            type="button"
            aria-label="Buscar na conversa"
            onClick={() => setSearchOpen((v) => !v)}
            className={`rounded-full p-2 transition hover:bg-tinta/[0.06] ${searchOpen ? 'text-bordo' : 'text-tinta/60'}`}
          >
            <Search className="size-5" />
          </button>
          <span className="relative">
            <button
              type="button"
              aria-label="Mais opções"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
              className="rounded-full p-2 text-tinta/60 hover:bg-tinta/[0.06]"
            >
              <MoreVertical className="size-5" />
            </button>
            {menuOpen && (
              <div role="menu" className="absolute top-11 right-0 z-30 w-64 rounded-2xl bg-white p-1.5 text-tinta shadow-float ring-1 ring-linha">
                <button type="button" role="menuitem" className={menuItem} onClick={() => (setMenuOpen(false), setPanel(true))}>
                  <UserRound className="size-4 text-tinta/60" /> {conversation.isGroup ? 'Dados do grupo' : 'Dados do contato'}
                </button>
                <button type="button" role="menuitem" className={menuItem} onClick={() => (setMenuOpen(false), setSelection(new Set()))}>
                  <CheckSquare className="size-4 text-tinta/60" /> Selecionar mensagens
                </button>
                <button type="button" role="menuitem" className={menuItem} onClick={() => void manage('/archive', { archived: !conversation.archived })}>
                  {conversation.archived ? <ArchiveRestore className="size-4 text-tinta/60" /> : <Archive className="size-4 text-tinta/60" />}
                  {conversation.archived ? 'Desarquivar' : 'Arquivar'}
                </button>
                {isMuted(conversation) ? (
                  <button type="button" role="menuitem" className={menuItem} onClick={() => void manage('/mute', { hours: 0 })}>
                    <Bell className="size-4 text-tinta/60" /> Tirar o silêncio
                  </button>
                ) : (
                  <div className="px-3 py-1.5">
                    <p className="mb-1 flex items-center gap-3 text-[14px]">
                      <BellOff className="size-4 text-tinta/60" /> Silenciar por
                    </p>
                    <div className="flex gap-1 pl-7">
                      {MUTE_OPTIONS.map((o) => (
                        <button key={o.hours} type="button" onClick={() => void manage('/mute', { hours: o.hours })} className="rounded-full bg-tinta/[0.06] px-2 py-1 text-[12px] hover:bg-rosa-claro/40">
                          {o.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {features?.ephemeral && (
                  <div className="px-3 py-1.5">
                    <p className="mb-1 flex items-center gap-3 text-[14px]">
                      <Timer className="size-4 text-tinta/60" /> Mensagens temporárias
                    </p>
                    <div className="flex flex-wrap gap-1 pl-7">
                      {EPHEMERAL_OPTIONS.map((o) => (
                        <button
                          key={o.seconds}
                          type="button"
                          onClick={() => void manage('/ephemeral', { seconds: o.seconds })}
                          className={`rounded-full px-2 py-1 text-[12px] ${(conversation.ephemeralSeconds ?? 0) === o.seconds ? 'bg-bordo text-white' : 'bg-tinta/[0.06] hover:bg-rosa-claro/40'}`}
                        >
                          {o.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {features?.block && !conversation.isGroup && (
                  <button
                    type="button"
                    role="menuitem"
                    className={menuItem}
                    onClick={() =>
                      (conversation.blocked || window.confirm(`Bloquear ${name}? Ela não consegue mais mandar mensagem nem ligar para o studio.`)) &&
                      void manage('/block', { blocked: !conversation.blocked })
                    }
                  >
                    <Ban className="size-4 text-tinta/60" /> {conversation.blocked ? 'Desbloquear' : 'Bloquear'}
                  </button>
                )}
                {isAdminUser && (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      className={`${menuItem} text-bordo`}
                      onClick={() =>
                        window.confirm('Limpar a conversa? Todas as mensagens somem do sistema (o contato continua). Não dá para desfazer.') &&
                        void manage('/clear').then(() => setMessages([]))
                      }
                    >
                      <Eraser className="size-4" /> Limpar conversa
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className={`${menuItem} text-bordo`}
                      onClick={() =>
                        window.confirm(`Apagar a conversa com ${name}? Mensagens, notas e etiquetas somem do sistema (não apaga do celular). Não dá para desfazer.`) &&
                        void manage('', undefined, 'DELETE').then(() => navigateTo('/whatsapp'))
                      }
                    >
                      <Trash2 className="size-4" /> Apagar conversa
                    </button>
                  </>
                )}
              </div>
            )}
          </span>
        </header>

        {me?.screens.includes('funil') && !conversation.isGroup && <StageBar key={conversation.id} phone={conversation.phone} name={name} />}

        {/* Mensagem fixada no topo, como no WhatsApp: tocar leva até ela. */}
        {pinned && (
          <button
            type="button"
            aria-label={pinnedList.length > 1 ? `Mensagem fixada ${pinIndex + 1} de ${pinnedList.length}` : 'Mensagem fixada'}
            onClick={() => {
              // Como no WhatsApp: vai até a fixada e a barra passa para a próxima.
              void jump(pinned.id);
              if (pinnedList.length > 1) setPinIndex((i) => (i + 1) % pinnedList.length);
            }}
            className="flex shrink-0 items-center gap-2.5 border-b border-linha/70 bg-white px-4 py-2 text-left hover:bg-fundo/60"
          >
            {pinnedList.length > 1 && (
              <span className="flex h-7 flex-col justify-between" aria-hidden>
                {pinnedList.map((p, i) => (
                  <span key={p.id} className={`w-[3px] flex-1 rounded-full ${i === pinIndex ? 'bg-bordo' : 'bg-tinta/15'} ${i ? 'mt-0.5' : ''}`} />
                ))}
              </span>
            )}
            <Pin className="size-4 shrink-0 rotate-45 text-bordo" />
            <span className="min-w-0 flex-1 truncate text-[13.5px] text-tinta/75">
              {pinned.body || MESSAGE_TYPE_PLACEHOLDER[pinned.type] || 'Mensagem fixada'}
            </span>
          </button>
        )}
        {notice && (
          <p role="status" className="shrink-0 bg-rosa-claro/30 px-4 py-1.5 text-center text-[13px] text-tinta/80">
            {notice}
          </p>
        )}

        {searchOpen && (
          <div className="flex shrink-0 items-center gap-2 border-b border-linha/70 bg-white px-3 py-1.5">
            <Search className="size-4 text-tinta/40" />
            <input
              autoFocus
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && nextHit(e.shiftKey ? -1 : 1)}
              placeholder="Buscar nesta conversa"
              aria-label="Buscar nesta conversa"
              className="h-9 min-w-0 flex-1 bg-transparent text-[15px] outline-none"
            />
            {term.trim().length >= 2 && <span className="text-xs text-tinta/50 tabular-nums">{hits.length ? `${hit + 1} de ${hits.length}` : 'nada'}</span>}
            <label className="flex items-center gap-1 rounded-full px-1.5 text-tinta/60 hover:bg-tinta/[0.06]" title="Ir para uma data">
              <CalendarSearch className="size-4" />
              <input type="date" aria-label="Ir para a data" onChange={(e) => void goToDate(e.target.value)} className="w-[8.5rem] bg-transparent text-[13px] outline-none" />
            </label>
            <button type="button" aria-label="Resultado anterior" onClick={() => nextHit(1)} className="rounded-full p-1 text-tinta/60 hover:bg-tinta/[0.06]">
              <ChevronUp className="size-4" />
            </button>
            <button type="button" aria-label="Próximo resultado" onClick={() => nextHit(-1)} className="rounded-full p-1 text-tinta/60 hover:bg-tinta/[0.06]">
              <ChevronDown className="size-4" />
            </button>
            <button
              type="button"
              aria-label="Fechar busca"
              onClick={() => {
                setSearchOpen(false);
                setTerm('');
              }}
              className="rounded-full p-1 text-tinta/60 hover:bg-tinta/[0.06]"
            >
              <X className="size-4" />
            </button>
          </div>
        )}

        <div className="relative min-h-0 flex-1">
          <div
            ref={scroller}
            onScroll={onScroll}
            className="h-full overflow-y-auto bg-[#f3ebe1] px-3 py-3 sm:px-[6%]"
            style={{ backgroundImage: CHAT_PATTERN, backgroundSize: CHAT_PATTERN_SIZE }}
            aria-live="polite"
          >
            {loadingOlder && (
              <p className="flex justify-center py-2">
                <Loader2 className="size-5 animate-spin text-bordo/60" />
              </p>
            )}
            {messages === null && !error && <p className="py-10 text-center text-sm text-tinta/40">Carregando…</p>}
            {messages?.length === 0 && (
              <p className="mx-auto mt-6 max-w-xs rounded-xl bg-[#fdf3c7] px-4 py-2.5 text-center text-[13px] text-tinta/70 shadow-sm">
                Nenhuma mensagem ainda. Escreva a primeira.
              </p>
            )}
            {messages?.map((m, i) => {
              const prev = messages[i - 1];
              const newDay = !prev || dayKey(prev.createdAt) !== dayKey(m.createdAt);
              const first = newDay || prev?.direction !== m.direction;
              return (
                <div key={m.id}>
                  {m.id === unreadStart && (
                    <p className="my-3 text-center" role="separator">
                      <span className="rounded-full bg-white/95 px-3 py-1 text-[12px] font-semibold text-bordo shadow-sm">
                        {unreadMark} {unreadMark === 1 ? 'mensagem não lida' : 'mensagens não lidas'}
                      </span>
                    </p>
                  )}
                  {newDay && (
                    <p className="my-3 text-center">
                      <span className="rounded-lg bg-white/95 px-3 py-1.5 text-[12px] font-medium text-tinta/60 shadow-sm">{dayLabel(m.createdAt)}</span>
                    </p>
                  )}
                  <div className="mb-[3px]">
                    <MessageBubble
                      m={m}
                      first={first}
                      contactName={name}
                      features={features}
                      search={term.trim()}
                      flash={flash === m.id}
                      actions={actions}
                      selecting={selection !== null}
                      selected={selection?.has(m.id) ?? false}
                      group={conversation.isGroup}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {!atBottom && (
            <button
              type="button"
              aria-label="Ir para a última mensagem"
              onClick={() => scrollToBottom(true)}
              className="absolute right-4 bottom-4 flex size-11 items-center justify-center rounded-full bg-white text-tinta/60 shadow-float ring-1 ring-linha"
            >
              <ArrowDown className="size-5" />
              {newBelow > 0 && (
                <span className="absolute -top-1.5 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-bordo px-1 text-[11px] font-semibold text-white">
                  {newBelow}
                </span>
              )}
            </button>
          )}
        </div>

        <PendingCharges conversationId={id} compact refreshKey={chargesKey} onChanged={onChanged} />
        <ConversationBars conversation={conversation} refreshKey={chargesKey} onChanged={onChanged} />
        {error && <p className="bg-white px-4 pt-2 text-sm text-bordo">{error}</p>}
        {selection !== null ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-linha/70 bg-white px-3 py-2.5">
            <button type="button" aria-label="Cancelar seleção" onClick={() => setSelection(null)} className="rounded-full p-1.5 text-tinta/60 hover:bg-tinta/[0.06]">
              <X className="size-5" />
            </button>
            <span className="mr-auto text-sm font-medium">{chosen.length} selecionada{chosen.length === 1 ? '' : 's'}</span>
            <Button variant="ghost" disabled={!chosen.length} onClick={() => setForwarding(chosen)}>
              <ForwardIcon className="size-4" /> Encaminhar
            </Button>
            <Button variant="ghost" disabled={!chosen.length} onClick={() => void bulk('star')}>
              <Star className="size-4" /> Favoritar
            </Button>
            <Button variant="ghost" disabled={!chosen.length} onClick={() => void bulk('copy')}>
              <Copy className="size-4" /> Copiar
            </Button>
            <Button variant="ghost" disabled={!chosen.length} onClick={() => void bulk('delete')}>
              <Eraser className="size-4" /> Apagar para mim
            </Button>
          </div>
        ) : conversation.blocked ? (
          <div className="flex shrink-0 items-center justify-center gap-3 border-t border-linha/70 bg-white px-3 py-3 text-sm text-tinta/70">
            <Ban className="size-4" /> Contato bloqueado: ele não consegue mandar mensagem.
            <Button variant="ghost" onClick={() => void manage('/block', { blocked: false })}>
              Desbloquear
            </Button>
          </div>
        ) : (
          <Composer
            conversationId={id}
            onSent={onSent}
            replyTo={replyTo}
            onCancelReply={() => setReplyTo(null)}
            contactName={name}
            onPoll={features?.poll ? () => setPollOpen(true) : undefined}
            onLocation={features?.location ? () => setLocationOpen(true) : undefined}
          />
        )}
      </div>

      {/* Coluna das respostas rápidas (computador largo); fica vazia e some quando o painel está fechado. */}
      <div id="qr-dock" className="hidden w-[320px] shrink-0 flex-col border-l border-linha/70 xl:flex xl:empty:hidden 2xl:w-[340px]" />

      {editing && (
        <EditMessageDialog
          message={editing}
          onClose={() => setEditing(null)}
          onDone={(m) => {
            setEditing(null);
            replace(m);
          }}
        />
      )}
      {pollOpen && (
        <PollDialog
          conversationId={id}
          onClose={() => setPollOpen(false)}
          onSent={(m) => {
            setPollOpen(false);
            onSent(m);
          }}
        />
      )}
      {forwarding && (
        <ForwardDialog
          messages={forwarding}
          onClose={() => setForwarding(null)}
          onDone={(sent) => {
            setForwarding(null);
            setSelection(null);
            setNotice(`Encaminhada para ${sent} ${sent === 1 ? 'conversa' : 'conversas'}.`);
            setTimeout(() => setNotice(null), 3500);
            onChanged();
          }}
        />
      )}
      {info && <MessageInfoDialog message={info} contactName={name} onClose={() => setInfo(null)} />}
      {locationOpen && (
        <LocationDialog
          conversationId={id}
          onClose={() => setLocationOpen(false)}
          onSent={(m) => {
            setLocationOpen(false);
            onSent(m);
          }}
        />
      )}
      {viewer && <MediaViewer conversationId={id} startId={viewer} contactName={name} onClose={() => setViewer(null)} onJump={(mid) => void jump(mid)} />}

      {panel && (
        <ContactPanel
          conversation={conversation}
          messages={messages ?? []}
          avatars={features?.avatar ?? false}
          onClose={() => setPanel(false)}
          onChanged={onChanged}
          onOpenMedia={(mid) => setViewer(mid)}
          onJump={(mid) => {
            // Tela estreita: o painel cobre a conversa, então fecha antes de ir até a mensagem.
            if (!window.matchMedia('(min-width: 1536px)').matches) setPanel(false);
            void jump(mid);
          }}
        />
      )}
    </div>
  );
}

export function WhatsAppPage() {
  const { id } = useParams();
  const { me } = useAuth();
  const [notifyOn, setNotify] = useNotifyPref();
  const [conversations, setConversations] = useState<Conversation[] | null>(null);
  const [status, setStatus] = useState<WhatsAppStatus | null>(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('todas');
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'new' | 'sim' | 'connection' | null>(null);
  const [selected, setSelected] = useState<Conversation | null>(null);
  const [typing, setTyping] = useTyping();
  const [presence, setPresence] = useState<Record<string, Presence>>({});
  const [hasMoreConvs, setHasMoreConvs] = useState(false);
  const navigateTo = useNavigate();

  // Atalhos: Ctrl+K busca · Alt+↑/↓ conversa anterior/próxima · Alt+1…5 filtros.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        document.querySelector<HTMLInputElement>('input[aria-label="Buscar conversas"]')?.focus();
        return;
      }
      if (!e.altKey || !conversations?.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const i = conversations.findIndex((c) => c.id === id);
        const next = conversations[Math.min(conversations.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)))];
        if (next) navigateTo(`/whatsapp/${next.id}`);
      } else if (/^[1-5]$/.test(e.key)) {
        e.preventDefault();
        setFilter(FILTERS[Number(e.key) - 1]!.value);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [conversations, id, navigateTo]);

  // Abas do funil (pastas) e etiquetas em cima da lista, com contador (como no WaSeller).
  const [tab, setTab] = useState<{ kind: 'stageId' | 'tagId'; id: string } | null>(null);
  const [stageTabs, setStageTabs] = useState<StageTab[]>([]);
  const [tags, setTags] = useState<(Tag & { count: number })[]>([]);
  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({ q, filter });
      if (tab) params.set(tab.kind, tab.id);
      const first = await api<Conversation[]>(`/whatsapp/conversations?${params}`);
      setConversations(first);
      setHasMoreConvs(first.length >= PAGE);
      api<StageTab[]>('/whatsapp/stage-tabs').then(setStageTabs, () => {});
      api<(Tag & { count: number })[]>('/whatsapp/tags').then(setTags, () => {});
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [q, filter, tab]);

  // A conversa aberta é buscada à parte: pode não estar na lista filtrada.
  const loadSelected = useCallback(async () => {
    if (!id) return setSelected(null);
    try {
      setSelected(await api<Conversation>(`/whatsapp/conversations/${id}`));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [id]);

  const refresh = useCallback(() => {
    void load();
    void loadSelected();
  }, [load, loadSelected]);

  useEffect(() => {
    const t = setTimeout(() => void load(), q ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, q]);
  useEffect(() => {
    void loadSelected();
  }, [loadSelected]);
  const loadStatus = useCallback(() => {
    api<WhatsAppStatus>('/whatsapp/status').then(setStatus, () => {});
  }, []);
  useEffect(loadStatus, [loadStatus]);

  useWhatsAppEvents((e) => {
    if (e.type === 'connection') return loadStatus();
    if (e.type === 'presence') {
      if (e.online !== undefined || e.lastSeen !== undefined)
        setPresence((p) => ({ ...p, [e.conversationId]: { online: e.online ?? false, lastSeen: e.lastSeen ?? p[e.conversationId]?.lastSeen ?? null } }));
      return setTyping(e.conversationId, e.typing);
    }
    // Mensagem nova da conversa encerra o "digitando…".
    if (e.type === 'message') setTyping(e.conversationId, false);
    refresh();
  });

  async function toggleArchive(c: Conversation) {
    try {
      await api(`/whatsapp/conversations/${c.id}/archive`, { method: 'POST', body: { archived: !c.archived } });
      refresh();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  /** Mais de 100 conversas: busca a próxima página. */
  async function loadMore() {
    if (!conversations) return;
    try {
      const params = new URLSearchParams({ q, filter, offset: String(conversations.length) });
      if (tab) params.set(tab.kind, tab.id);
      const more = await api<Conversation[]>(`/whatsapp/conversations?${params}`);
      setConversations([...conversations, ...more.filter((c) => !conversations.some((x) => x.id === c.id))]);
      setHasMoreConvs(more.length >= PAGE);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function togglePin(c: Conversation) {
    try {
      await api(`/whatsapp/conversations/${c.id}/pin`, { method: 'POST', body: { pinned: !c.pinned } });
      refresh();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  // Celular com a conversa aberta em tela cheia: a página de trás não rola.
  useEffect(() => {
    if (!id || window.matchMedia('(min-width: 1024px)').matches) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [id]);

  const isAdmin = me?.role === 'admin';
  const usesQr = status?.provider === 'baileys';
  const unread = conversations?.reduce((sum, c) => sum + c.unreadCount, 0) ?? 0;

  const subtitle = conversations
    ? [status ? PROVIDER_LABEL[status.provider] : null, unread ? `${unread} não ${unread === 1 ? 'lida' : 'lidas'}` : 'Tudo respondido']
        .filter(Boolean)
        .join(' · ')
    : '';

  return (
    // No computador, a tela do WhatsApp ocupa a altura toda (como o WhatsApp Web).
    <section className="flex flex-col lg:h-[calc(100dvh-5.5rem)]">
      <div className={id ? 'hidden lg:block' : undefined}>
        <header className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="min-w-0">
            <h1 className="text-[26px] leading-tight font-semibold md:text-[28px]">WhatsApp</h1>
            {subtitle && <p className="text-[13px] text-tinta/55">{subtitle}</p>}
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto [&>*]:grow [&>*]:basis-auto [&>*]:justify-center [&>*]:whitespace-nowrap sm:[&>*]:grow-0">
            <>
              {notifySupported() && (
                <Button
                  variant="ghost"
                  aria-pressed={notifyOn}
                  title={notifyOn ? 'Avisos de mensagem nova ligados neste aparelho' : 'Ligar som e aviso de mensagem nova neste aparelho'}
                  onClick={() => void setNotify(!notifyOn)}
                >
                  {notifyOn ? <Bell className="size-4" strokeWidth={2} /> : <BellOff className="size-4" strokeWidth={2} />}
                  {notifyOn ? 'Avisos ligados' : 'Ligar avisos'}
                </Button>
              )}
              {usesQr && isAdmin && (
                <Button variant="ghost" onClick={() => setDialog('connection')}>
                  <Smartphone className="size-4" strokeWidth={2} />
                  Celular
                </Button>
              )}
              {status?.provider === 'simulador' && isAdmin && (
                <Button variant="ghost" onClick={() => setDialog('sim')}>
                  <FlaskConical className="size-4" strokeWidth={2} />
                  Simular recebida
                </Button>
              )}
              <Link
                to="/whatsapp/respostas"
                className="inline-flex h-10 items-center gap-2 rounded-full bg-tinta/[0.06] px-4 text-[14px] font-medium text-tinta transition hover:bg-tinta/[0.1]"
              >
                <MessageSquareText className="size-4" strokeWidth={2} />
                Respostas rápidas
              </Link>
              <Button onClick={() => setDialog('new')}>
                <Plus className="size-4" strokeWidth={2.4} />
                Nova conversa
              </Button>
            </>
          </div>
        </header>

        {status && !status.connected && (
          <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl bg-bordo/[0.07] px-4 py-3 text-sm text-bordo" role="alert">
            <span className="min-w-0 flex-1">WhatsApp desconectado. {status.detail}</span>
            {usesQr && isAdmin && (
              <Button size="md" className="w-full sm:w-auto" onClick={() => setDialog('connection')}>
                Conectar celular
              </Button>
            )}
          </div>
        )}
        {error && <Alert>{error}</Alert>}

        {/* Abas do CRM (etapas do funil) e etiquetas com contador, numa faixa em cima, como no WaSeller. */}
        {(stageTabs.length > 0 || tags.length > 0) && (
          <div className="mb-3">
              <ScrollRow label="Pastas do funil e etiquetas" className="py-0.5">
                {stageTabs.map((s) => {
                  const on = tab?.kind === "stageId" && tab.id === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      role="tab"
                      aria-selected={on}
                      title={`${s.funnelName} › ${s.name}`}
                      onClick={() => setTab(on ? null : { kind: "stageId", id: s.id })}
                      className={`flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] font-medium whitespace-nowrap ring-1 transition ${on ? "bg-bordo text-white ring-bordo" : "bg-white text-tinta/70 ring-linha hover:ring-rosa"}`}
                    >
                      <span className={`size-2 rounded-full ${STAGE_COLOR[s.color as keyof typeof STAGE_COLOR]?.dot ?? "bg-rosa"}`} aria-hidden />
                      {s.name}
                      <span className={`rounded-full px-1.5 text-[10px] tabular-nums ${on ? "bg-white/20" : "bg-tinta/[0.06]"}`}>{s.count}</span>
                    </button>
                  );
                })}
                {tags.map((t) => {
                  const on = tab?.kind === "tagId" && tab.id === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={on}
                      onClick={() => setTab(on ? null : { kind: "tagId", id: t.id })}
                      className={`shrink-0 rounded-md px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition ${on ? "bg-bordo text-white" : TAG_STYLE[t.color]}`}
                    >
                      {t.name} · {t.count}
                    </button>
                  );
                })}
              </ScrollRow>
          </div>
        )}
      </div>

      <div className="card flex min-h-[420px] overflow-hidden lg:min-h-0 lg:flex-1">
        <aside className={`flex w-full min-w-0 flex-col border-linha/70 lg:w-[340px] lg:shrink-0 lg:border-r xl:w-[380px] ${id ? 'hidden lg:flex' : 'flex'}`}>
          <div className="space-y-2.5 border-b border-linha/70 p-3 [&>div]:mb-0">
            <SearchField placeholder="Buscar nome, telefone ou mensagem (Ctrl+K)" title="Atalhos: Ctrl+K busca · Alt+↑/↓ muda de conversa · Alt+1…5 filtros" aria-label="Buscar conversas" value={q} onChange={(e) => setQ(e.target.value)} />
            {/* Filtros quebram linha em vez de cortar. */}
            <div role="tablist" aria-label="Filtro" className="flex flex-wrap gap-1.5">
              {FILTERS.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  role="tab"
                  aria-selected={filter === f.value}
                  onClick={() => setFilter(f.value)}
                  className={`rounded-full px-3 py-1.5 text-[13px] font-medium whitespace-nowrap transition duration-200 ease-apple ${
                    filter === f.value ? 'bg-bordo text-white shadow-sm' : 'bg-tinta/[0.06] text-tinta/65 hover:text-tinta'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
          <div className="min-h-0 flex-1 lg:overflow-y-auto">
            {conversations && (
              <ConversationList
                conversations={conversations}
                selectedId={id}
                typing={typing}
                avatars={status?.features.avatar ?? false}
                onPin={(c) => void togglePin(c)}
                onArchive={(c) => void toggleArchive(c)}
              />
            )}
            {hasMoreConvs && (
              <p className="p-3 text-center">
                <Button variant="ghost" onClick={() => void loadMore()}>
                  Carregar mais conversas
                </Button>
              </p>
            )}
          </div>
        </aside>

        {/* Celular: a conversa abre em tela cheia, como no WhatsApp. Computador: ao lado da lista. */}
        <div
          className={`min-w-0 flex-1 ${
            id
              ? 'fixed inset-0 z-40 flex flex-col bg-white pt-[env(safe-area-inset-top)] lg:static lg:z-auto lg:block lg:pt-0'
              : 'hidden lg:block'
          }`}
        >
          {selected ? (
            <Thread
              conversation={selected}
              features={status?.features}
              typing={typing[selected.id] ?? false}
              presence={presence[selected.id]}
              onChanged={refresh}
            />
          ) : (
            <div className="flex h-full items-center justify-center bg-[#f3ebe1] p-8" style={{ backgroundImage: CHAT_PATTERN, backgroundSize: CHAT_PATTERN_SIZE }}>
              <Empty icon={<MessageCircle className="size-8" strokeWidth={1.5} />}>Escolha uma conversa para responder.</Empty>
            </div>
          )}
        </div>
      </div>

      {dialog === 'new' && <NewConversationDialog onClose={() => setDialog(null)} />}
      {dialog === 'sim' && <SimulatorDialog onClose={() => setDialog(null)} />}
      {dialog === 'connection' && <ConnectionDialog onClose={() => setDialog(null)} />}
    </section>
  );
}
