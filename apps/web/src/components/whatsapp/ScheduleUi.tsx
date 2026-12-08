import { addDays, REPEAT_LABELS, REPEATS, todaySp, type Conversation, type QueuedMessage, type QuickReply, type Repeat } from '@browtique/shared';
import { AlertTriangle, Check, Clock, X } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage } from '../../api';
import { Modal, Select } from '../Modal';
import { Alert, Button, Field } from '../ui';

const when = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(
    new Date(iso),
  );

/** Agendar uma mensagem nesta conversa (texto ou resposta rápida, num dia e hora). */
export function ScheduleDialog({ conversationId, initialText, onClose, onDone }: { conversationId: string; initialText: string; onClose: () => void; onDone: () => void }) {
  const [date, setDate] = useState(addDays(todaySp(), 1));
  const [time, setTime] = useState('10:00');
  const [repeat, setRepeat] = useState<Repeat>('nunca');
  const [text, setText] = useState(initialText);
  const [quickReplyId, setQuickReplyId] = useState('');
  const [replies, setReplies] = useState<QuickReply[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<QuickReply[]>('/whatsapp/quick-replies').then(setReplies, () => {});
  }, []);

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      // A data e a hora são de São Paulo.
      await api(`/whatsapp/conversations/${conversationId}/scheduled`, {
        method: 'POST',
        body: { dueAt: `${date}T${time}:00-03:00`, repeat, text: quickReplyId ? '' : text, quickReplyId: quickReplyId || null },
      });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Modal title="Agendar mensagem" onClose={onClose}>
      <form onSubmit={save}>
        {error && <Alert>{error}</Alert>}
        <div className="grid grid-cols-2 gap-x-3">
          <Field label="Dia" type="date" required min={todaySp()} value={date} onChange={(e) => setDate(e.target.value)} />
          <Field label="Hora" type="time" required value={time} onChange={(e) => setTime(e.target.value)} />
        </div>
        <Select label="Repetir" value={repeat} onChange={(e) => setRepeat(e.target.value as Repeat)}>
          {REPEATS.map((r) => (
            <option key={r} value={r}>
              {REPEAT_LABELS[r]}
            </option>
          ))}
        </Select>
        <Select label="Mensagem" value={quickReplyId} onChange={(e) => setQuickReplyId(e.target.value)}>
          <option value="">Escrever o texto</option>
          {replies.map((r) => (
            <option key={r.id} value={r.id}>
              Resposta rápida: {r.title}
            </option>
          ))}
        </Select>
        {!quickReplyId && (
          <>
            <label htmlFor="schedule-text" className="mb-1.5 block text-[13px] font-medium text-tinta/70">
              Texto
            </label>
            <textarea
              id="schedule-text"
              required
              rows={4}
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="mb-5 w-full resize-y rounded-xl border border-linha bg-white px-3.5 py-2.5 text-[15px] outline-none focus:border-rosa focus:ring-4 focus:ring-rosa/15"
            />
          </>
        )}
        <Button type="submit" size="lg" className="w-full">
          <Clock className="size-4" /> Agendar
        </Button>
      </form>
    </Modal>
  );
}

/** Faixas acima do campo de digitar: aviso para a equipe e mensagens agendadas desta conversa. */
export function ConversationBars({ conversation, refreshKey, onChanged }: { conversation: Conversation; refreshKey: number; onChanged: () => void }) {
  const [scheduled, setScheduled] = useState<QueuedMessage[]>([]);
  const [open, setOpen] = useState(false);
  const load = useCallback(async () => {
    setScheduled(await api<QueuedMessage[]>(`/whatsapp/conversations/${conversation.id}/scheduled`).catch(() => []));
  }, [conversation.id]);
  useEffect(() => void load(), [load, refreshKey]);

  async function cancel(id: string) {
    await api(`/automations/queue/${id}/cancel`, { method: 'POST' }).catch(() => {});
    void load();
  }
  async function resolve() {
    await api(`/whatsapp/conversations/${conversation.id}/attention/clear`, { method: 'POST' }).catch(() => {});
    onChanged();
  }

  return (
    <>
      {conversation.attention && (
        <div className="flex items-center gap-2 border-t border-[#f0d9a0] bg-[#fff4d6] px-3 py-2 text-sm" role="status">
          <AlertTriangle className="size-4 shrink-0 text-[#b07d12]" />
          <span className="min-w-0 flex-1">{conversation.attention.text}</span>
          <button type="button" onClick={() => void resolve()} className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 text-[13px] font-medium shadow-sm">
            <Check className="size-3.5" /> Resolvido
          </button>
        </div>
      )}
      {scheduled.length > 0 && (
        <div className="border-t border-linha/70 bg-white/95 px-3 py-1.5 text-[13px]">
          <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-2 text-left text-tinta/65">
            <Clock className="size-4 text-rosa" />
            {scheduled.length === 1 ? `1 mensagem agendada para ${when(scheduled[0]!.dueAt)}` : `${scheduled.length} mensagens agendadas`}
            <span className="ml-auto text-xs text-tinta/40">{open ? 'ocultar' : 'ver'}</span>
          </button>
          {open && (
            <ul className="mt-1.5 space-y-1">
              {scheduled.map((q) => (
                <li key={q.id} className="flex items-center gap-2 rounded-lg bg-fundo px-2.5 py-1.5">
                  <span className="shrink-0 text-xs text-tinta/50 tabular-nums">{when(q.dueAt)}</span>
                  <span className="min-w-0 flex-1 truncate">{q.preview || 'Automação'}</span>
                  {q.repeat !== 'nunca' && <span className="shrink-0 rounded-full bg-rosa-claro/30 px-2 text-[11px] text-bordo">{REPEAT_LABELS[q.repeat]}</span>}
                  {q.kind === 'agendada' && (
                    <button type="button" aria-label="Cancelar mensagem agendada" onClick={() => void cancel(q.id)} className="rounded-full p-1 text-tinta/45 hover:text-bordo">
                      <X className="size-3.5" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </>
  );
}

