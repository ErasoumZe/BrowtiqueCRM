import {
  formatPhone,
  MESSAGE_TYPE_PLACEHOLDER,
  TAG_COLORS,
  type AttachmentKind,
  type ChatAttachment,
  type ChatMessage,
  type Client,
  type Conversation,
  type Tag,
  type TagColor,
} from '@browtique/shared';
import { TAG_STYLE } from './tagUi';
import { Archive, ArchiveRestore, ArrowLeft, ChevronRight, Download, FileText, Link2, MailWarning, MessageSquareText, Pin, PinOff, Send, Sparkles, Star, UserPlus, UserRound, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../../api';
import { useAuth } from '../../auth';
import { ClientForm } from '../ClientForm';
import { Modal, Select } from '../Modal';
import { Alert, Button, Field } from '../ui';
import { useAiAvailable } from './ai';
import { NotesSection } from './NotesSection';
import { ConversationAvatar, displayName } from './ConversationAvatar';

/** Dados do contato, como o painel lateral do WhatsApp, com os atalhos do CRM. */
export function ContactPanel({
  conversation,
  messages,
  avatars,
  onClose,
  onChanged,
  onOpenMedia,
  onJump,
}: {
  conversation: Conversation;
  messages: ChatMessage[];
  avatars: boolean;
  onClose: () => void;
  onChanged: () => void;
  /** Abre a foto/vídeo no visualizador. */
  onOpenMedia?: (messageId: string) => void;
  /** Vai até a mensagem na conversa. */
  onJump?: (messageId: string) => void;
}) {
  const { me } = useAuth();
  const [registering, setRegistering] = useState(false);
  const [transferring, setTransferring] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = conversation.id;
  const aiOn = useAiAvailable();
  const [summary, setSummary] = useState<string | null>(null);
  const [summarizing, setSummarizing] = useState(false);
  async function summarize() {
    setSummarizing(true);
    setError(null);
    try {
      setSummary((await api<{ text: string }>(`/ai/conversations/${id}/summary`, { method: 'POST' })).text);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSummarizing(false);
    }
  }
  // Fotos e vídeos de toda a conversa (não só das mensagens carregadas na tela).
  const [media, setMedia] = useState<ChatAttachment[] | null>(null);
  const [tab, setTab] = useState<AttachmentKind | null>(null);
  useEffect(() => {
    void api<ChatAttachment[]>(`/whatsapp/conversations/${conversation.id}/attachments?kind=midia`).then(setMedia, () => setMedia([]));
  }, [conversation.id, messages.length]);
  const photos = (media ?? []).slice(0, 9);
  const starred = messages.filter((m) => m.starred && !m.deleted).reverse();

  async function act(path: string, body: unknown) {
    setError(null);
    try {
      await api(`/whatsapp/conversations/${id}/${path}`, { method: 'POST', body });
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const row = 'flex w-full items-center gap-3.5 px-5 py-3 text-left text-[14.5px] transition hover:bg-tinta/[0.03]';
  const closed = conversation.status === 'encerrada';
  const mine = conversation.assignedTo?.id === me?.id;

  if (tab) {
    return (
      <aside
        className="absolute inset-y-0 right-0 z-20 flex h-full w-full min-w-0 flex-col border-linha/70 bg-fundo shadow-float md:w-[340px] md:border-l 2xl:static 2xl:shrink-0 2xl:shadow-none"
        aria-label="Mídia, links e documentos"
      >
        <header className="flex h-[62px] items-center gap-4 border-b border-linha/70 bg-white px-4">
          <button type="button" aria-label="Voltar para os dados do contato" onClick={() => setTab(null)} className="rounded-full p-1.5 text-tinta/60 hover:bg-tinta/[0.06]">
            <ArrowLeft className="size-5" />
          </button>
          <h2 className="font-medium">Mídia, links e documentos</h2>
        </header>
        <AttachmentTabs conversationId={conversation.id} tab={tab} onTab={setTab} onOpenMedia={onOpenMedia} onJump={onJump} />
      </aside>
    );
  }

  return (
    <aside
      className="absolute inset-y-0 right-0 z-20 flex h-full w-full min-w-0 flex-col border-linha/70 bg-fundo shadow-float md:w-[340px] md:border-l 2xl:static 2xl:shrink-0 2xl:shadow-none"
      aria-label="Dados do contato"
    >
      <header className="flex h-[62px] items-center gap-4 border-b border-linha/70 bg-white px-4">
        <button type="button" aria-label="Fechar dados do contato" onClick={onClose} className="rounded-full p-1.5 text-tinta/60 hover:bg-tinta/[0.06]">
          <X className="size-5" />
        </button>
        <h2 className="font-medium">Dados do contato</h2>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {error && (
          <div className="px-4 pt-4">
            <Alert>{error}</Alert>
          </div>
        )}
        <section className="flex flex-col items-center bg-white px-5 pt-7 pb-5 text-center">
          <ConversationAvatar conversation={conversation} enabled={avatars} className="size-28 text-[34px]" />
          <h3 className="mt-4 text-xl font-semibold">{displayName(conversation)}</h3>
          <p className="mt-0.5 text-tinta/55">{formatPhone(conversation.phone)}</p>
          {conversation.contactName && conversation.client && conversation.contactName !== conversation.client.name && (
            <p className="mt-1 text-sm text-tinta/45">No WhatsApp: ~{conversation.contactName}</p>
          )}
        </section>

        {!conversation.isGroup && (
        <section className="mt-2 bg-white py-1">
          {conversation.client ? (
            <Link to={`/clientes/${conversation.client.id}`} className={row}>
              <UserRound className="size-5 text-bordo" strokeWidth={1.8} />
              <span className="flex-1">Abrir ficha da cliente</span>
              <ChevronRight className="size-4 text-tinta/30" />
            </Link>
          ) : (
            <button type="button" className={row} onClick={() => setRegistering(true)}>
              <UserPlus className="size-5 text-bordo" strokeWidth={1.8} />
              <span className="flex-1">
                Cadastrar como cliente
                <span className="block text-xs text-tinta/45">Ainda não está no cadastro do studio</span>
              </span>
            </button>
          )}
        </section>
        )}

        <TagsSection conversation={conversation} onChanged={onChanged} />

        {aiOn && (
          <section className="mt-2 bg-white px-5 py-4">
            <div className="flex items-center justify-between gap-3">
              <h4 className="text-sm text-tinta/55">Resumo da conversa (IA)</h4>
              <button
                type="button"
                disabled={summarizing}
                onClick={() => void summarize()}
                className="inline-flex items-center gap-1.5 rounded-full bg-rosa-claro/30 px-3 py-1 text-[13px] font-medium text-bordo hover:bg-rosa-claro/50 disabled:animate-pulse"
              >
                <Sparkles className="size-3.5" /> {summary ? 'Refazer' : 'Resumir'}
              </button>
            </div>
            {summary && <p className="mt-3 text-sm leading-relaxed whitespace-pre-line text-tinta/80">{summary}</p>}
          </section>
        )}

        <NotesSection conversationId={conversation.id} />

        <section className="mt-2 bg-white px-5 py-4">
          <button type="button" onClick={() => setTab('midia')} className="mb-3 flex w-full items-center justify-between text-sm text-tinta/55 hover:text-tinta">
            <span>Mídia, links e documentos</span>
            <span className="flex items-center gap-1">
              {media && media.length > 0 && <span className="tabular-nums">{media.length >= 200 ? '200+' : media.length}</span>}
              <ChevronRight className="size-4" />
            </span>
          </button>
          {photos.length > 0 ? (
            <MediaGrid items={photos} onOpen={onOpenMedia} />
          ) : (
            media && <p className="text-[13px] text-tinta/45">Nenhuma foto ou vídeo ainda. Veja os documentos e links tocando acima.</p>
          )}
        </section>

        {starred.length > 0 && (
          <section className="mt-2 bg-white px-5 py-4">
            <h4 className="mb-2 flex items-center gap-1.5 text-sm text-tinta/55">
              <Star className="size-3.5 fill-current" /> Mensagens favoritas
            </h4>
            <ul className="space-y-1.5">
              {starred.map((m) => (
                <li key={m.id} className="rounded-xl bg-fundo px-3 py-2 text-[13.5px]">
                  <span className="line-clamp-3 whitespace-pre-wrap">{m.body || MESSAGE_TYPE_PLACEHOLDER[m.type]}</span>
                  <span className="mt-0.5 block text-[11px] text-tinta/45">
                    {m.direction === 'out' ? 'Você' : 'Cliente'} ·{' '}
                    {new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }).format(new Date(m.createdAt))}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="mt-2 bg-white py-1">
          <p className="px-5 pt-3 pb-1 text-sm text-tinta/55">
            Atendimento {conversation.assignedTo ? `com ${conversation.assignedTo.name.split(' ')[0]}` : 'sem responsável'}
          </p>
          {!mine && me && (
            <button type="button" className={row} onClick={() => void act('assign', { userId: me.id })}>
              <UserRound className="size-5 text-tinta/60" strokeWidth={1.8} /> Assumir atendimento
            </button>
          )}
          {mine && (
            <button type="button" className={row} onClick={() => void act('assign', { userId: null })}>
              <UserRound className="size-5 text-tinta/60" strokeWidth={1.8} /> Liberar para a equipe
            </button>
          )}
          <button type="button" className={row} onClick={() => void act('pin', { pinned: !conversation.pinned })}>
            {conversation.pinned ? <PinOff className="size-5 text-tinta/60" strokeWidth={1.8} /> : <Pin className="size-5 text-tinta/60" strokeWidth={1.8} />}
            {conversation.pinned ? 'Desafixar conversa' : 'Fixar conversa no topo'}
          </button>
          <button type="button" className={row} onClick={() => void act('unread', {}).then(onClose)}>
            <MailWarning className="size-5 text-tinta/60" strokeWidth={1.8} /> Marcar como não lida
          </button>
          <button type="button" className={row} onClick={() => setTransferring(true)}>
            <Send className="size-5 text-tinta/60" strokeWidth={1.8} /> Transferir para outra atendente
          </button>
          <button
            type="button"
            className={`${row} text-bordo`}
            onClick={() => void (closed ? act('status', { status: 'aberta' }) : act('close', {}))}
          >
            {closed ? <ArchiveRestore className="size-5" strokeWidth={1.8} /> : <Archive className="size-5" strokeWidth={1.8} />}
            {closed ? 'Reabrir atendimento' : 'Encerrar atendimento'}
          </button>
        </section>
      </div>

      {transferring && (
        <TransferDialog
          conversationId={id}
          currentId={conversation.assignedTo?.id ?? null}
          onClose={() => setTransferring(false)}
          onDone={() => {
            setTransferring(false);
            onChanged();
          }}
        />
      )}

      {registering && (
        <Modal title="Cadastrar cliente" onClose={() => setRegistering(false)}>
          <ClientForm
            initial={{ name: conversation.contactName ?? '', phone: conversation.phone, birthDate: null, cpf: null } as Client}
            submitLabel="Cadastrar"
            onCancel={() => setRegistering(false)}
            onSubmit={async (values) => {
              await api<Client>('/clients', { method: 'POST', body: values });
              setRegistering(false);
              onChanged();
            }}
          />
        </Modal>
      )}
    </aside>
  );
}

/** Passa a conversa para outra atendente, com recado (aparece como aviso para ela). */
function TransferDialog({ conversationId, currentId, onClose, onDone }: { conversationId: string; currentId: string | null; onClose: () => void; onDone: () => void }) {
  const [agents, setAgents] = useState<{ id: string; name: string }[]>([]);
  const [userId, setUserId] = useState('');
  const [note, setNote] = useState('');
  const [urgent, setUrgent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ id: string; name: string }[]>('/desk/agents').then((a) => setAgents(a.filter((x) => x.id !== currentId)), () => {});
  }, [currentId]);
  async function submit() {
    try {
      await api(`/whatsapp/conversations/${conversationId}/transfer`, { method: 'POST', body: { userId, note, urgent } });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    }
  }
  return (
    <Modal title="Transferir atendimento" onClose={onClose}>
      {error && <Alert>{error}</Alert>}
      <Select label="Para quem" value={userId} onChange={(e) => setUserId(e.target.value)}>
        <option value="">Escolha</option>
        {agents.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </Select>
      <Field label="Recado (opcional)" placeholder="ex.: quer orçamento de brow lamination" value={note} onChange={(e) => setNote(e.target.value)} />
      <label className="mb-5 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} className="size-4 accent-bordo" /> Urgente
      </label>
      <Button className="w-full" disabled={!userId} onClick={() => void submit()}>
        Transferir
      </Button>
    </Modal>
  );
}

/** Etiquetas de interesse da conversa: tocar liga/desliga; dá para criar uma nova na hora. */
function TagsSection({ conversation, onChanged }: { conversation: Conversation; onChanged: () => void }) {
  const [all, setAll] = useState<Tag[]>([]);
  const [name, setName] = useState('');
  const [color, setColor] = useState<TagColor>('rosa');
  const [error, setError] = useState<string | null>(null);
  const load = () => api<Tag[]>('/whatsapp/tags').then(setAll, () => {});
  useEffect(() => {
    void load();
  }, []);
  const mine = new Set(conversation.tags.map((t) => t.id));
  async function save(ids: string[]) {
    setError(null);
    try {
      await api(`/whatsapp/conversations/${conversation.id}/tags`, { method: 'PUT', body: { tagIds: ids } });
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    }
  }
  async function create() {
    setError(null);
    try {
      const t = await api<Tag>('/whatsapp/tags', { method: 'POST', body: { name, color } });
      setName('');
      await load();
      await save([...mine, t.id]);
    } catch (err) {
      setError(errorMessage(err));
    }
  }
  return (
    <section className="mt-2 bg-white px-5 py-4">
      <h4 className="mb-2 text-sm text-tinta/55">Etiquetas (interesse)</h4>
      {error && <Alert>{error}</Alert>}
      <div className="mb-3 flex flex-wrap gap-1.5">
        {all.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={mine.has(t.id)}
            onClick={() => void save(mine.has(t.id) ? [...mine].filter((x) => x !== t.id) : [...mine, t.id])}
            className={`rounded-md px-2 py-1 text-[11px] font-semibold tracking-wide transition ${
              mine.has(t.id) ? `${TAG_STYLE[t.color]} ring-2 ring-bordo/50` : 'bg-tinta/[0.04] text-tinta/45 hover:text-tinta/70'
            }`}
          >
            {mine.has(t.id) ? '✓ ' : ''}
            {t.name}
          </button>
        ))}
        {all.length === 0 && <span className="text-xs text-tinta/45">Nenhuma etiqueta ainda.</span>}
      </div>
      <div className="flex items-center gap-1.5">
        <input
          aria-label="Nova etiqueta"
          placeholder="Nova etiqueta (ex.: Tráfego pago)"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="h-9 min-w-0 flex-1 rounded-lg border border-linha bg-white px-2.5 text-sm outline-none focus:border-rosa"
        />
        <select
          aria-label="Cor da etiqueta"
          value={color}
          onChange={(e) => setColor(e.target.value as TagColor)}
          className="h-9 rounded-lg border border-linha bg-white px-1.5 text-xs"
        >
          {TAG_COLORS.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={name.trim().length < 2}
          onClick={() => void create()}
          className="h-9 rounded-lg bg-bordo px-3 text-xs font-medium text-white disabled:opacity-40"
        >
          Criar
        </button>
      </div>
    </section>
  );
}

const shortDate = (iso: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short' }).format(new Date(iso));

function MediaGrid({ items, onOpen }: { items: ChatAttachment[]; onOpen?: (messageId: string) => void }) {
  return (
    <div className="grid grid-cols-3 gap-1.5">
      {items.map((m) => (
        <button key={m.id} type="button" onClick={() => onOpen?.(m.id)} aria-label={m.type === 'video' ? 'Abrir vídeo' : 'Abrir foto'} className="relative block">
          {m.type === 'imagem' ? (
            <img src={m.media!.url} alt={m.body || 'Foto da conversa'} className="privado aspect-square w-full rounded-lg object-cover" loading="lazy" />
          ) : (
            <>
              <video src={m.media!.url} className="aspect-square w-full rounded-lg object-cover" preload="metadata" muted />
              <span className="absolute bottom-1 left-1 rounded bg-tinta/60 px-1 text-[10px] text-white">▶</span>
            </>
          )}
        </button>
      ))}
    </div>
  );
}

/** Abas como no WhatsApp: Mídia (fotos e vídeos), Documentos e Links da conversa inteira. */
function AttachmentTabs({
  conversationId,
  tab,
  onTab,
  onOpenMedia,
  onJump,
}: {
  conversationId: string;
  tab: AttachmentKind;
  onTab: (t: AttachmentKind) => void;
  onOpenMedia?: (messageId: string) => void;
  onJump?: (messageId: string) => void;
}) {
  const [items, setItems] = useState<ChatAttachment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setItems(null);
    setError(null);
    api<ChatAttachment[]>(`/whatsapp/conversations/${conversationId}/attachments?kind=${tab}`).then(setItems, (err) => setError(errorMessage(err)));
  }, [conversationId, tab]);
  const tabs: [AttachmentKind, string][] = [
    ['midia', 'Mídia'],
    ['docs', 'Documentos'],
    ['links', 'Links'],
  ];
  const links = (items ?? []).flatMap((m) => (m.body.match(/https?:\/\/[^\s<>"]+/g) ?? []).map((url) => ({ url: url.replace(/[).,!?]+$/, ''), m })));
  return (
    <>
      <div role="tablist" className="flex border-b border-linha/70 bg-white">
        {tabs.map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => onTab(k)}
            className={`flex-1 border-b-2 py-2.5 text-[14px] font-medium ${tab === k ? 'border-bordo text-bordo' : 'border-transparent text-tinta/55 hover:text-tinta'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto bg-white p-4">
        {error && <Alert>{error}</Alert>}
        {items === null && !error && <p className="py-6 text-center text-sm text-tinta/40">Carregando…</p>}
        {items?.length === 0 && (
          <p className="py-6 text-center text-sm text-tinta/45">{tab === 'midia' ? 'Nenhuma foto ou vídeo.' : tab === 'docs' ? 'Nenhum documento.' : 'Nenhum link.'}</p>
        )}
        {tab === 'midia' && items && items.length > 0 && <MediaGrid items={items} onOpen={onOpenMedia} />}
        {tab === 'docs' && items && items.length > 0 && (
          <ul className="space-y-2">
            {items.map((m) => (
              <li key={m.id} className="flex items-center gap-3 rounded-xl bg-fundo px-3 py-2.5">
                <FileText className="size-6 shrink-0 text-bordo" strokeWidth={1.6} />
                <span className="min-w-0 flex-1">
                  <span className="privado block truncate text-[14px] font-medium">{m.media?.name ?? 'Documento'}</span>
                  <span className="block text-[12px] text-tinta/50">
                    {m.direction === 'out' ? 'Você' : 'Cliente'} · {shortDate(m.createdAt)}
                  </span>
                </span>
                {onJump && (
                  <button type="button" onClick={() => onJump(m.id)} aria-label="Ver na conversa" title="Ver na conversa" className="rounded-full p-1.5 text-tinta/50 hover:bg-tinta/[0.06]">
                    <MessageSquareText className="size-4" />
                  </button>
                )}
                {m.media && (
                  <a href={m.media.url} download={m.media.name ?? undefined} aria-label="Baixar documento" className="rounded-full p-1.5 text-tinta/50 hover:bg-tinta/[0.06]">
                    <Download className="size-4" />
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
        {tab === 'links' && links.length > 0 && (
          <ul className="space-y-2">
            {links.map(({ url, m }, i) => (
              <li key={`${m.id}-${i}`} className="flex items-center gap-3 rounded-xl bg-fundo px-3 py-2.5">
                <Link2 className="size-5 shrink-0 text-bordo" />
                <span className="min-w-0 flex-1">
                  <a href={url} target="_blank" rel="noreferrer noopener" className="privado block truncate text-[14px] text-[#1f6fb2] underline">
                    {url.replace(/^https?:\/\//, '')}
                  </a>
                  <span className="block text-[12px] text-tinta/50">
                    {m.direction === 'out' ? 'Você' : 'Cliente'} · {shortDate(m.createdAt)}
                  </span>
                </span>
                {onJump && (
                  <button type="button" onClick={() => onJump(m.id)} aria-label="Ver na conversa" title="Ver na conversa" className="rounded-full p-1.5 text-tinta/50 hover:bg-tinta/[0.06]">
                    <MessageSquareText className="size-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
