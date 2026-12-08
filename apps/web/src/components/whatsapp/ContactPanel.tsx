import { formatPhone, type ChatMessage, type Client, type Conversation } from '@browtique/shared';
import { Archive, ArchiveRestore, ChevronRight, MailWarning, Pin, PinOff, Send, Sparkles, UserPlus, UserRound, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../../api';
import { useAuth } from '../../auth';
import { ClientForm } from '../ClientForm';
import { Modal, Select } from '../Modal';
import { Alert, Button, Field } from '../ui';
import { useAiAvailable } from './ai';
import { ConversationAvatar, displayName } from './ConversationAvatar';

/** Dados do contato, como o painel lateral do WhatsApp, com os atalhos do CRM. */
export function ContactPanel({
  conversation,
  messages,
  avatars,
  onClose,
  onChanged,
}: {
  conversation: Conversation;
  messages: ChatMessage[];
  avatars: boolean;
  onClose: () => void;
  onChanged: () => void;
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
  const photos = messages.filter((m) => m.media && (m.type === 'imagem' || m.type === 'video')).slice(-9).reverse();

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

        {photos.length > 0 && (
          <section className="mt-2 bg-white px-5 py-4">
            <h4 className="mb-3 text-sm text-tinta/55">Fotos e vídeos</h4>
            <div className="grid grid-cols-3 gap-1.5">
              {photos.map((m) =>
                m.type === 'imagem' ? (
                  <a key={m.id} href={m.media!.url} target="_blank" rel="noreferrer">
                    <img src={m.media!.url} alt={m.body || 'Foto da conversa'} className="aspect-square w-full rounded-lg object-cover" loading="lazy" />
                  </a>
                ) : (
                  <video key={m.id} src={m.media!.url} className="aspect-square w-full rounded-lg object-cover" preload="metadata" />
                ),
              )}
            </div>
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
