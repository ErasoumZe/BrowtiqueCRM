import { EDIT_WINDOW_MINUTES, type ChatMessage } from '@browtique/shared';
import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { api, errorMessage } from '../../api';
import { Modal } from '../Modal';
import { Alert, Button, Field } from '../ui';

/** Editar o texto (ou a legenda) de uma mensagem enviada, até 15 minutos depois. */
export function EditMessageDialog({ message, onClose, onDone }: { message: ChatMessage; onClose: () => void; onDone: (m: ChatMessage) => void }) {
  const [text, setText] = useState(message.body);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    setError(null);
    try {
      onDone(await api<ChatMessage>(`/whatsapp/messages/${message.id}/edit`, { method: 'POST', body: { text } }));
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }
  return (
    <Modal title="Editar mensagem" onClose={onClose}>
      {error && <Alert>{error}</Alert>}
      <p className="mb-2 text-[13px] text-tinta/55">A cliente vê a mensagem trocada, com "Editada". Dá para editar até {EDIT_WINDOW_MINUTES} minutos depois de enviar.</p>
      <textarea
        autoFocus
        aria-label="Texto da mensagem"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={4}
        className="mb-4 w-full rounded-xl border border-linha bg-white px-3 py-2 text-[15px] outline-none focus:border-rosa"
      />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancelar
        </Button>
        <Button disabled={busy || !text.trim() || text.trim() === message.body} onClick={() => void save()}>
          Salvar
        </Button>
      </div>
    </Modal>
  );
}

/** Enquete: pergunta e de 2 a 12 opções; os votos voltam como mensagem com a opção escolhida. */
export function PollDialog({ conversationId, onClose, onSent }: { conversationId: string; onClose: () => void; onSent: (m: ChatMessage) => void }) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const filled = options.map((o) => o.trim()).filter(Boolean);
  async function send() {
    setBusy(true);
    setError(null);
    try {
      onSent(await api<ChatMessage>(`/whatsapp/conversations/${conversationId}/poll`, { method: 'POST', body: { question, options: filled } }));
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }
  return (
    <Modal title="Criar enquete" onClose={onClose}>
      {error && <Alert>{error}</Alert>}
      <Field label="Pergunta" autoFocus value={question} maxLength={255} onChange={(e) => setQuestion(e.target.value)} placeholder="Qual dia fica melhor?" />
      <p className="mb-1.5 text-[13px] font-medium text-tinta/70">Opções</p>
      <ul className="mb-3 space-y-2">
        {options.map((o, i) => (
          <li key={i} className="flex items-center gap-2">
            <input
              aria-label={`Opção ${i + 1}`}
              value={o}
              maxLength={100}
              onChange={(e) => setOptions(options.map((x, j) => (j === i ? e.target.value : x)))}
              placeholder={`Opção ${i + 1}`}
              className="h-10 min-w-0 flex-1 rounded-xl border border-linha bg-white px-3 text-[15px] outline-none focus:border-rosa"
            />
            {options.length > 2 && (
              <button type="button" aria-label={`Tirar opção ${i + 1}`} onClick={() => setOptions(options.filter((_, j) => j !== i))} className="rounded-lg p-1.5 text-tinta/50 hover:text-bordo">
                <X className="size-4" />
              </button>
            )}
          </li>
        ))}
      </ul>
      <Button variant="ghost" disabled={options.length >= 12} onClick={() => setOptions([...options, ''])}>
        <Plus className="size-4" /> Opção
      </Button>
      <p className="mt-3 text-[12px] text-tinta/50">A cliente escolhe uma opção; o voto aparece na conversa como mensagem.</p>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancelar
        </Button>
        <Button disabled={busy || !question.trim() || filled.length < 2} onClick={() => void send()}>
          Enviar enquete
        </Button>
      </div>
    </Modal>
  );
}
