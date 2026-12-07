import {
  deliverySeconds,
  formatPhone,
  type ChatMessage,
  type Conversation,
  type WhatsAppConnection,
  type WhatsAppEvent,
  type WhatsAppStatus,
} from '@browtique/shared';
import {
  AlertCircle,
  Check,
  CheckCheck,
  ChevronLeft,
  Clock,
  FlaskConical,
  Loader2,
  MessageCircle,
  Plus,
  SendHorizontal,
  Smartphone,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { Modal } from '../components/Modal';
import { Alert, Button, Empty, Field, Initials, PageTitle, SearchField, Segmented } from '../components/ui';
import { maskPhone } from '../masks';

type Filter = 'todas' | 'nao_lidas' | 'minhas';

const TZ = 'America/Sao_Paulo';
const dayKey = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(iso));
const hourOf = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

function shortWhen(iso: string | null) {
  if (!iso) return '';
  if (dayKey(iso) === dayKey(new Date().toISOString())) return hourOf(iso);
  return new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit' }).format(new Date(iso));
}

function dayLabel(iso: string) {
  const today = dayKey(new Date().toISOString());
  const yesterday = dayKey(new Date(Date.now() - 86_400_000).toISOString());
  const key = dayKey(iso);
  if (key === today) return 'Hoje';
  if (key === yesterday) return 'Ontem';
  return new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: 'numeric', month: 'long' }).format(new Date(iso));
}

const displayName = (c: Conversation) => c.client?.name ?? c.contactName ?? formatPhone(c.phone);

/** Escuta o servidor em tempo real; o navegador reconecta sozinho se a conexão cair. */
function useWhatsAppEvents(onEvent: (e: WhatsAppEvent) => void) {
  const handler = useRef(onEvent);
  handler.current = onEvent;
  useEffect(() => {
    const source = new EventSource('/api/whatsapp/events');
    source.onmessage = (msg) => handler.current(JSON.parse(msg.data as string) as WhatsAppEvent);
    return () => source.close();
  }, []);
}

function StatusIcon({ status }: { status: ChatMessage['status'] }) {
  const cls = 'size-[14px]';
  if (status === 'pendente') return <Clock className={cls} aria-label="Enviando" />;
  if (status === 'enviada') return <Check className={cls} aria-label="Enviada" />;
  if (status === 'entregue') return <CheckCheck className={cls} aria-label="Entregue" />;
  if (status === 'lida') return <CheckCheck className={`${cls} text-rosa-claro`} aria-label="Lida" />;
  return <AlertCircle className={cls} aria-label="Falhou" />;
}

function ConversationList({
  conversations,
  selectedId,
}: {
  conversations: Conversation[];
  selectedId: string | undefined;
}) {
  if (conversations.length === 0) {
    return <p className="px-5 py-10 text-center text-sm text-tinta/45">Nenhuma conversa por aqui.</p>;
  }
  return (
    <ul className="divide-y divide-linha/70">
      {conversations.map((c) => {
        const active = c.id === selectedId;
        return (
          <li key={c.id}>
            <Link
              to={`/whatsapp/${c.id}`}
              aria-current={active ? 'true' : undefined}
              className={`flex items-center gap-3 px-4 py-3 transition ${active ? 'bg-rosa-claro/25' : 'hover:bg-tinta/[0.03]'}`}
            >
              <Initials name={displayName(c)} className="size-11 text-[14px]" />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-2">
                  <span className={`min-w-0 flex-1 truncate ${c.unreadCount ? 'font-semibold' : 'font-medium'}`}>{displayName(c)}</span>
                  <span className={`shrink-0 text-xs ${c.unreadCount ? 'font-medium text-bordo' : 'text-tinta/40'}`}>
                    {shortWhen(c.lastMessageAt)}
                  </span>
                </span>
                <span className="mt-0.5 flex items-center gap-2">
                  <span className={`min-w-0 flex-1 truncate text-sm ${c.unreadCount ? 'text-tinta/80' : 'text-tinta/50'}`}>
                    {c.lastMessagePreview || 'Sem mensagens'}
                  </span>
                  {c.status === 'encerrada' && <span className="shrink-0 text-[11px] text-tinta/40">encerrada</span>}
                  {c.unreadCount > 0 && (
                    <span
                      className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-bordo px-1.5 text-[11px] font-semibold text-white tabular-nums"
                      aria-label={`${c.unreadCount} não lidas`}
                    >
                      {c.unreadCount}
                    </span>
                  )}
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function Bubble({ m }: { m: ChatMessage }) {
  const out = m.direction === 'out';
  return (
    <div className={`flex ${out ? 'justify-end' : 'justify-start'}`}>
      <div
        className={`max-w-[80%] rounded-[20px] px-3.5 py-2 shadow-sm ${
          out ? 'rounded-br-md bg-bordo text-white' : 'rounded-bl-md bg-white text-tinta ring-1 ring-linha/70'
        } ${m.status === 'falhou' ? 'opacity-80 ring-2 ring-bordo/40' : ''}`}
      >
        <p className="whitespace-pre-wrap break-words text-[15px] leading-snug">{m.body}</p>
        <p className={`mt-1 flex items-center justify-end gap-1 text-[11px] ${out ? 'text-white/65' : 'text-tinta/40'}`}>
          {out && m.viaPhone && <Smartphone className="size-3" aria-label="Enviada pelo celular" />}
          {out && m.sentBy && <span>{m.sentBy.name.split(' ')[0]} ·</span>}
          {hourOf(m.createdAt)}
          {out && <StatusIcon status={m.status} />}
          {out && m.sentBy && deliverySeconds(m) && (
            <span title="Tempo até chegar no celular da cliente">· {deliverySeconds(m)}</span>
          )}
        </p>
        {m.status === 'falhou' && <p className="mt-0.5 text-right text-[11px] font-medium">Não enviada</p>}
      </div>
    </div>
  );
}

function Thread({ conversation, onChanged }: { conversation: Conversation; onChanged: () => void }) {
  const { me } = useAuth();
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const id = conversation.id;

  const load = useCallback(async () => {
    try {
      setMessages(await api<ChatMessage[]>(`/whatsapp/conversations/${id}/messages`));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [id]);

  useEffect(() => {
    setMessages(null);
    setText('');
    setError(null);
    void load();
  }, [load]);

  // Abrir a conversa marca como lida.
  useEffect(() => {
    if (conversation.unreadCount > 0) {
      void api(`/whatsapp/conversations/${id}/read`, { method: 'POST' }).then(onChanged, () => {});
    }
  }, [id, conversation.unreadCount, onChanged]);

  useWhatsAppEvents((e) => {
    if (e.type === 'message' && e.conversationId === id) void load();
  });

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [messages]);

  async function send(e?: FormEvent) {
    e?.preventDefault();
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    setError(null);
    try {
      const sent = await api<ChatMessage>(`/whatsapp/conversations/${id}/messages`, { method: 'POST', body: { text: body } });
      setText('');
      setMessages((prev) => (prev && !prev.some((m) => m.id === sent.id) ? [...prev, sent] : prev));
      if (sent.status === 'falhou') setError('O WhatsApp não aceitou a mensagem. Confira a conexão e tente de novo.');
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  }

  async function act(path: string, body: unknown) {
    try {
      await api(`/whatsapp/conversations/${id}/${path}`, { method: 'POST', body });
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const mine = conversation.assignedTo?.id === me?.id;
  const closed = conversation.status === 'encerrada';

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-3 border-b border-linha/70 px-4 py-3">
        <Link to="/whatsapp" className="-ml-2 rounded-full p-1 text-bordo md:hidden" aria-label="Voltar para conversas">
          <ChevronLeft className="size-6" strokeWidth={2.2} />
        </Link>
        <Initials name={displayName(conversation)} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-semibold">
            {conversation.client ? (
              <Link to={`/clientes/${conversation.client.id}`} className="hover:text-bordo hover:underline">
                {conversation.client.name}
              </Link>
            ) : (
              displayName(conversation)
            )}
          </h2>
          <p className="truncate text-xs text-tinta/50">
            {formatPhone(conversation.phone)}
            {conversation.client ? ' · cliente' : conversation.contactName ? ' · ainda não é cliente' : ''}
            {conversation.assignedTo ? ` · com ${conversation.assignedTo.name.split(' ')[0]}` : ' · ninguém assumiu'}
          </p>
        </div>
        <div className="flex shrink-0 gap-1.5">
          {!mine && me && (
            <Button variant="ghost" onClick={() => void act('assign', { userId: me.id })}>
              Assumir
            </Button>
          )}
          <Button variant="quiet" onClick={() => void act('status', { status: closed ? 'aberta' : 'encerrada' })}>
            {closed ? 'Reabrir' : 'Encerrar'}
          </Button>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto bg-fundo/60 px-3 py-4 sm:px-5" aria-live="polite">
        {messages === null && !error && <p className="py-10 text-center text-sm text-tinta/40">Carregando…</p>}
        {messages?.length === 0 && (
          <p className="py-10 text-center text-sm text-tinta/45">Nenhuma mensagem ainda. Escreva a primeira.</p>
        )}
        <div className="space-y-1.5">
          {messages?.map((m, i) => {
            const prev = messages[i - 1];
            const newDay = !prev || dayKey(prev.createdAt) !== dayKey(m.createdAt);
            return (
              <div key={m.id}>
                {newDay && (
                  <p className="my-3 text-center">
                    <span className="rounded-full bg-white/80 px-3 py-1 text-[11px] font-medium text-tinta/55 shadow-sm">
                      {dayLabel(m.createdAt)}
                    </span>
                  </p>
                )}
                <Bubble m={m} />
              </div>
            );
          })}
        </div>
        <div ref={bottom} />
      </div>

      <form onSubmit={send} className="border-t border-linha/70 bg-white/80 p-3">
        {error && <Alert>{error}</Alert>}
        <div className="flex items-end gap-2">
          <label htmlFor="wa-composer" className="sr-only">
            Mensagem
          </label>
          <textarea
            id="wa-composer"
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            maxLength={4000}
            placeholder="Escreva uma mensagem"
            className="max-h-40 min-h-11 flex-1 resize-none rounded-[22px] bg-tinta/[0.05] px-4 py-2.5 text-[15px] outline-none transition [field-sizing:content] placeholder:text-tinta/40 focus:bg-white focus:ring-4 focus:ring-rosa/15"
          />
          <button
            type="submit"
            disabled={busy || !text.trim()}
            aria-label="Enviar"
            className="flex size-11 shrink-0 items-center justify-center rounded-full bg-bordo text-white shadow-sm transition hover:bg-bordo-escuro disabled:opacity-35"
          >
            <SendHorizontal className="size-5" strokeWidth={2} />
          </button>
        </div>
      </form>
    </div>
  );
}

function NewConversationDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const c = await api<Conversation>('/whatsapp/conversations', { method: 'POST', body: { phone } });
      onClose();
      void navigate(`/whatsapp/${c.id}`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Nova conversa" onClose={onClose}>
      <form onSubmit={submit}>
        {error && <Alert>{error}</Alert>}
        <Field
          label="Telefone"
          inputMode="tel"
          required
          placeholder="(32) 99999-9999"
          value={phone}
          onChange={(e) => setPhone(maskPhone(e.target.value))}
        />
        <Button type="submit" size="lg" className="w-full" disabled={busy}>
          Abrir conversa
        </Button>
      </form>
    </Modal>
  );
}

function SimulatorDialog({ onClose }: { onClose: () => void }) {
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/whatsapp/simulator/incoming', { method: 'POST', body: { phone, name: name || undefined, text } });
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Simular mensagem recebida" onClose={onClose}>
      <form onSubmit={submit}>
        <Alert tone="info">Só para testar: a mensagem aparece como se uma cliente tivesse escrito.</Alert>
        {error && <Alert>{error}</Alert>}
        <Field label="Telefone" inputMode="tel" required value={phone} onChange={(e) => setPhone(maskPhone(e.target.value))} />
        <Field label="Nome no WhatsApp (opcional)" value={name} onChange={(e) => setName(e.target.value)} />
        <Field label="Mensagem" required value={text} onChange={(e) => setText(e.target.value)} />
        <Button type="submit" size="lg" className="w-full" disabled={busy}>
          Receber mensagem
        </Button>
      </form>
    </Modal>
  );
}

const PROVIDER_LABEL: Record<WhatsAppStatus['provider'], string> = {
  simulador: 'Modo de teste',
  baileys: 'Conexão direta',
  evolution: 'Evolution API',
  meta: 'API oficial',
};

/** Conectar o celular pelo QR Code (só administradora). */
function ConnectionDialog({ onClose }: { onClose: () => void }) {
  const [info, setInfo] = useState<WhatsAppConnection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);

  const load = useCallback(() => {
    api<WhatsAppConnection>('/whatsapp/connection').then(setInfo, (err) => setError(errorMessage(err)));
  }, []);
  useEffect(load, [load]);
  useWhatsAppEvents((e) => {
    if (e.type === 'connection') load();
  });

  async function run(path: 'start' | 'logout') {
    setBusy(true);
    setError(null);
    try {
      setInfo(await api<WhatsAppConnection>(`/whatsapp/connection/${path}`, { method: 'POST' }));
      setConfirmLogout(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Celular do WhatsApp" onClose={onClose}>
      {error && <Alert>{error}</Alert>}
      {!info && !error && <p className="py-8 text-center text-sm text-tinta/45">Carregando…</p>}

      {info?.state === 'desconectado' && (
        <div>
          <p className="mb-4 text-[15px] text-tinta/75">{info.detail}</p>
          <Alert tone="info">
            Conexão não oficial: use um chip de teste. O WhatsApp pode bloquear o número que usar este tipo de conexão.
          </Alert>
          <Button size="lg" className="w-full" disabled={busy} onClick={() => void run('start')}>
            Gerar QR Code
          </Button>
        </div>
      )}

      {info?.state === 'conectando' && (
        <p className="flex items-center justify-center gap-2 py-10 text-tinta/60">
          <Loader2 className="size-5 animate-spin text-bordo" /> {info.detail}
        </p>
      )}

      {info?.state === 'aguardando_qr' && info.qr && (
        <div className="text-center">
          <img src={info.qr} alt="QR Code para conectar o WhatsApp" className="mx-auto size-64 rounded-2xl bg-white p-2 ring-1 ring-linha" />
          <ol className="mx-auto mt-5 max-w-xs space-y-1.5 text-left text-sm text-tinta/70">
            <li>1. Abra o WhatsApp no celular do chip de teste</li>
            <li>2. Toque em ⋮ ou Configurações › Aparelhos conectados</li>
            <li>3. Toque em Conectar aparelho e aponte para este código</li>
          </ol>
          <p className="mt-4 text-xs text-tinta/45">O código muda sozinho a cada poucos segundos.</p>
        </div>
      )}

      {info?.state === 'conectado' && (
        <div>
          <div className="mb-5 flex items-center gap-3 rounded-2xl bg-fundo px-4 py-4">
            <span className="flex size-10 items-center justify-center rounded-full bg-bordo text-white">
              <Check className="size-5" strokeWidth={2.4} />
            </span>
            <span>
              <span className="block font-medium">Conectado</span>
              <span className="block text-sm text-tinta/55">{info.phone ? formatPhone(info.phone) : 'Número conectado'}</span>
            </span>
          </div>
          {confirmLogout ? (
            <div className="space-y-2">
              <p className="text-sm text-tinta/70">O sistema para de receber e enviar mensagens até conectar de novo.</p>
              <Button size="lg" className="w-full" disabled={busy} onClick={() => void run('logout')}>
                Sim, desconectar
              </Button>
              <Button variant="ghost" size="lg" className="w-full" onClick={() => setConfirmLogout(false)}>
                Cancelar
              </Button>
            </div>
          ) : (
            <Button variant="quiet" className="w-full" onClick={() => setConfirmLogout(true)}>
              Desconectar celular
            </Button>
          )}
        </div>
      )}
    </Modal>
  );
}

export function WhatsAppPage() {
  const { id } = useParams();
  const { me } = useAuth();
  const [conversations, setConversations] = useState<Conversation[] | null>(null);
  const [status, setStatus] = useState<WhatsAppStatus | null>(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('todas');
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'new' | 'sim' | 'connection' | null>(null);
  const [selected, setSelected] = useState<Conversation | null>(null);

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({ q, filter });
      setConversations(await api<Conversation[]>(`/whatsapp/conversations?${params}`));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [q, filter]);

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

  useWhatsAppEvents((e) => (e.type === 'connection' ? loadStatus() : refresh()));
  const isAdmin = me?.role === 'admin';
  const usesQr = status?.provider === 'baileys';

  const unread = conversations?.reduce((sum, c) => sum + c.unreadCount, 0) ?? 0;

  return (
    <section>
      {/* No celular, com a conversa aberta, o chat ocupa a tela toda. */}
      <div className={id ? 'hidden md:block' : undefined}>
      <PageTitle
        subtitle={
          conversations
            ? [status ? PROVIDER_LABEL[status.provider] : null, unread ? `${unread} não ${unread === 1 ? 'lida' : 'lidas'}` : 'Tudo respondido']
                .filter(Boolean)
                .join(' · ')
            : undefined
        }
        actions={
          <>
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
            <Button onClick={() => setDialog('new')}>
              <Plus className="size-4" strokeWidth={2.4} />
              Nova conversa
            </Button>
          </>
        }
      >
        WhatsApp
      </PageTitle>

      {status && !status.connected && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl bg-bordo/[0.07] px-4 py-3 text-sm text-bordo" role="alert">
          <span className="min-w-0 flex-1">WhatsApp desconectado. {status.detail}</span>
          {usesQr && isAdmin && (
            <Button size="md" onClick={() => setDialog('connection')}>
              Conectar celular
            </Button>
          )}
        </div>
      )}
      {error && <Alert>{error}</Alert>}
      </div>

      <div
        className={`card flex overflow-hidden md:h-[calc(100dvh-13.5rem)] md:min-h-[460px] ${
          id ? 'h-[calc(100dvh-10rem)] min-h-[360px]' : 'h-[calc(100dvh-17rem)] min-h-[360px]'
        }`}
      >
        <aside
          className={`flex w-full min-w-0 flex-col border-linha/70 md:w-[340px] md:shrink-0 md:border-r ${id ? 'hidden md:flex' : 'flex'}`}
        >
          <div className="space-y-3 border-b border-linha/70 p-3 [&>div]:mb-0">
            <SearchField placeholder="Buscar nome ou telefone" aria-label="Buscar conversas" value={q} onChange={(e) => setQ(e.target.value)} />
            <Segmented
              label="Filtro"
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'todas', label: 'Todas' },
                { value: 'nao_lidas', label: 'Não lidas' },
                { value: 'minhas', label: 'Minhas' },
              ]}
            />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {conversations && <ConversationList conversations={conversations} selectedId={id} />}
          </div>
        </aside>

        <div className={`min-w-0 flex-1 ${id ? 'block' : 'hidden md:block'}`}>
          {selected ? (
            <Thread conversation={selected} onChanged={refresh} />
          ) : (
            <div className="flex h-full items-center justify-center p-8">
              <Empty icon={<MessageCircle className="size-8" strokeWidth={1.5} />}>
                Escolha uma conversa para responder.
              </Empty>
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
