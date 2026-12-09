import type { ContactNote } from '@browtique/shared';
import { StickyNote, Trash2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage } from '../../api';
import { useAuth } from '../../auth';

const when = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso));

/** Notas do contato dentro da conversa (como no WaSeller). Só a equipe vê; a cliente não recebe nada. */
export function NotesSection({ conversationId, onCount }: { conversationId: string; onCount?: (n: number) => void }) {
  const { me } = useAuth();
  const [notes, setNotes] = useState<ContactNote[] | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<ContactNote[]>(`/whatsapp/conversations/${conversationId}/notes`)
      .then((n) => {
        setNotes(n);
        onCount?.(n.length);
      })
      .catch((err) => setError(errorMessage(err)));
  }, [conversationId, onCount]);

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const note = await api<ContactNote>(`/whatsapp/conversations/${conversationId}/notes`, { method: 'POST', body: { body: text } });
      const next = [note, ...(notes ?? [])];
      setNotes(next);
      onCount?.(next.length);
      setText('');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(n: ContactNote) {
    if (!window.confirm('Apagar esta nota?')) return;
    try {
      await api(`/whatsapp/notes/${n.id}`, { method: 'DELETE' });
      const next = (notes ?? []).filter((x) => x.id !== n.id);
      setNotes(next);
      onCount?.(next.length);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <section className="mt-2 bg-white px-5 py-4">
      <h4 className="mb-2 flex items-center gap-1.5 text-sm text-tinta/55">
        <StickyNote className="size-3.5" /> Notas da equipe <span className="text-xs text-tinta/35">(a cliente não vê)</span>
      </h4>
      <form onSubmit={add} className="mb-3 flex gap-2">
        <textarea
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), void add(e))}
          placeholder="Ex.: prefere de manhã, alérgica a henna, veio por indicação da Ana…"
          aria-label="Nova nota"
          className="min-w-0 flex-1 resize-none rounded-xl border border-linha bg-white px-3 py-2 text-[14px] outline-none focus:border-rosa focus:ring-4 focus:ring-rosa/15"
        />
        <button
          type="submit"
          disabled={busy || !text.trim()}
          className="self-end rounded-full bg-bordo px-3.5 py-2 text-sm font-medium text-white transition hover:bg-bordo-escuro disabled:opacity-40"
        >
          Salvar
        </button>
      </form>
      {error && <p className="mb-2 text-sm text-bordo">{error}</p>}
      {notes?.length === 0 && <p className="text-sm text-tinta/40">Nenhuma nota ainda.</p>}
      <ul className="space-y-1.5">
        {notes?.map((n) => (
          <li key={n.id} className="group rounded-xl bg-[#fdf3c7]/70 px-3 py-2 text-[13.5px]">
            <p className="whitespace-pre-wrap">{n.body}</p>
            <p className="mt-0.5 flex items-center gap-2 text-[11px] text-tinta/45">
              <span className="flex-1">
                {n.author?.name.split(' ')[0] ?? 'Equipe'} · {when(n.createdAt)}
              </span>
              {(n.author?.id === me?.id || me?.role === 'admin') && (
                <button type="button" onClick={() => void remove(n)} aria-label="Apagar nota" className="rounded p-0.5 text-tinta/35 hover:text-bordo">
                  <Trash2 className="size-3.5" />
                </button>
              )}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
