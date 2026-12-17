import { formatPhone, MESSAGE_TYPE_PLACEHOLDER, type ChatMessage, type Conversation } from '@browtique/shared';
import { Check, Forward } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api, errorMessage } from '../../api';
import { Modal } from '../Modal';
import { Alert, Button, SearchField } from '../ui';
import { ConversationAvatar } from './ConversationAvatar';

const TZ = 'America/Sao_Paulo';
const fullDate = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, dateStyle: 'short', timeStyle: 'medium' }).format(new Date(iso));

const nameOf = (c: Conversation) => c.client?.name ?? c.contactName ?? formatPhone(c.phone);
const resumo = (m: ChatMessage) => m.body || MESSAGE_TYPE_PLACEHOLDER[m.type] || 'Mensagem';

/** Encaminhar uma ou várias mensagens para até 10 conversas, como no WhatsApp. */
export function ForwardDialog({ messages, onClose, onDone }: { messages: ChatMessage[]; onClose: () => void; onDone: (sent: number) => void }) {
  const message = messages[0]!;
  const [list, setList] = useState<Conversation[] | null>(null);
  const [q, setQ] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      api<Conversation[]>(`/whatsapp/conversations?${new URLSearchParams({ q, filter: 'todas' })}`)
        .then((l) => setList(l.filter((c) => c.id !== message.conversationId)))
        .catch((err) => setError(errorMessage(err)));
    }, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [q, message.conversationId]);

  const toggle = (id: string) =>
    setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : c.length >= 10 ? c : [...c, id]));

  async function send() {
    setBusy(true);
    setError(null);
    try {
      // Em ordem, uma de cada vez (como chegaram na conversa).
      for (const m of messages) {
        await api<{ sent: number }>(`/whatsapp/messages/${m.id}/forward`, { method: 'POST', body: { conversationIds: chosen } });
      }
      onDone(chosen.length);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={messages.length > 1 ? `Encaminhar ${messages.length} mensagens` : 'Encaminhar mensagem'} onClose={onClose}>
      {error && <Alert>{error}</Alert>}
      <p className="mb-3 line-clamp-2 rounded-xl bg-fundo px-3 py-2 text-sm text-tinta/70">
        {messages.length > 1 ? messages.map(resumo).join(' · ') : resumo(message)}
      </p>
      <SearchField placeholder="Buscar conversa" aria-label="Buscar conversa para encaminhar" value={q} onChange={(e) => setQ(e.target.value)} />
      <ul className="-mx-2 max-h-[45dvh] overflow-y-auto">
        {list?.length === 0 && <li className="px-2 py-6 text-center text-sm text-tinta/45">Nenhuma outra conversa.</li>}
        {list?.map((c) => {
          const on = chosen.includes(c.id);
          return (
            <li key={c.id}>
              <button
                type="button"
                role="checkbox"
                aria-checked={on}
                onClick={() => toggle(c.id)}
                className={`flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition ${on ? 'bg-rosa-claro/25' : 'hover:bg-tinta/[0.04]'}`}
              >
                <ConversationAvatar conversation={c} enabled={false} className="size-10 text-[13px]" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{nameOf(c)}</span>
                  <span className="block truncate text-xs text-tinta/50">{formatPhone(c.phone)}</span>
                </span>
                <span
                  className={`flex size-6 shrink-0 items-center justify-center rounded-full ring-2 ${on ? 'bg-bordo text-white ring-bordo' : 'ring-linha'}`}
                  aria-hidden
                >
                  {on && <Check className="size-4" strokeWidth={3} />}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="mt-4 flex items-center justify-between gap-3">
        <span className="text-sm text-tinta/55">{chosen.length ? `${chosen.length} selecionada${chosen.length > 1 ? 's' : ''} (até 10)` : 'Escolha até 10 conversas'}</span>
        <Button disabled={busy || chosen.length === 0} onClick={() => void send()}>
          <Forward className="size-4" /> Encaminhar
        </Button>
      </div>
    </Modal>
  );
}

/** Dados da mensagem: quando foi enviada, entregue, por quem e por onde. */
export function MessageInfoDialog({ message: m, contactName, onClose }: { message: ChatMessage; contactName: string; onClose: () => void }) {
  const out = m.direction === 'out';
  const STATUS: Record<ChatMessage['status'], string> = {
    pendente: 'Enviando…',
    enviada: 'Enviada (um tique)',
    entregue: 'Entregue no celular (dois tiques)',
    lida: 'Lida (tiques azuis)',
    falhou: 'Não enviada',
  };
  const rows: [string, string][] = [
    ['De', out ? (m.sentBy?.name ?? (m.viaPhone ? 'Celular do studio' : m.automation ? 'Automação' : 'Studio')) : contactName],
    [out ? 'Enviada em' : 'Recebida em', fullDate(m.createdAt)],
    ...(out ? ([['Situação', STATUS[m.status]]] as [string, string][]) : []),
    ...(out && m.deliveredAt ? ([['Entregue em', fullDate(m.deliveredAt)]] as [string, string][]) : []),
    ['Tipo', m.type === 'texto' ? 'Texto' : (MESSAGE_TYPE_PLACEHOLDER[m.type] ?? m.type)],
    ...(m.automation ? ([['Origem', 'Mensagem automática']] as [string, string][]) : []),
    ...(m.viaPhone ? ([['Origem', 'Enviada pelo app do celular']] as [string, string][]) : []),
    ...(m.starred ? ([['Favorita', 'Sim']] as [string, string][]) : []),
    ...(m.pinned ? ([['Fixada', 'Sim, no topo da conversa']] as [string, string][]) : []),
  ];
  return (
    <Modal title="Dados da mensagem" onClose={onClose}>
      {!m.deleted && <p className="mb-4 line-clamp-4 rounded-xl bg-fundo px-3 py-2 text-sm whitespace-pre-wrap text-tinta/75">{resumo(m)}</p>}
      <dl className="divide-y divide-linha/60 rounded-2xl ring-1 ring-linha/70">
        {rows.map(([k, v]) => (
          <div key={k + v} className="flex items-center justify-between gap-4 px-4 py-2.5 text-sm">
            <dt className="text-tinta/55">{k}</dt>
            <dd className="text-right font-medium">{v}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
}
