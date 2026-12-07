import {
  matchQuickReplies,
  MEDIA_MAX_BYTES,
  type ChatMessage,
  type MediaFile,
  type QuickReply,
  type QuickReplyStep,
} from '@browtique/shared';
import { FileText, Paperclip, SendHorizontal, X, Zap } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link } from 'react-router';
import { api, errorMessage, upload } from '../../api';
import { Alert, Button } from '../ui';
import { MediaThumb, QR_COLOR_STYLE } from './quickReplyUi';

type Rendered = QuickReply & { editable: boolean };

const sizeLabel = (bytes: number) =>
  bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

function StepLine({ step }: { step: QuickReplyStep }) {
  if (step.kind === 'texto') return <p className="whitespace-pre-wrap text-sm">{step.text}</p>;
  return (
    <div className="flex items-center gap-2.5">
      {step.media && <MediaThumb media={step.media as MediaFile} className="size-10" />}
      <span className="min-w-0 text-sm">
        <span className="block truncate font-medium">{step.media?.fileName ?? 'Arquivo'}</span>
        {step.caption && <span className="block truncate text-tinta/55">{step.caption}</span>}
      </span>
    </div>
  );
}

/**
 * Campo de digitar da conversa: texto, anexo e respostas rápidas com "/".
 * Resposta só de texto vai para o campo para editar; as demais mostram uma prévia e saem todas juntas.
 */
export function Composer({ conversationId, onSent }: { conversationId: string; onSent: (m?: ChatMessage) => void }) {
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [replies, setReplies] = useState<QuickReply[] | null>(null);
  const [manualPicker, setManualPicker] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const [preview, setPreview] = useState<Rendered | null>(null);
  const [editedReplyId, setEditedReplyId] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setText('');
    setFile(null);
    setPreview(null);
    setEditedReplyId(null);
    setError(null);
  }, [conversationId]);

  // Miniatura do anexo: criada uma vez por arquivo e liberada depois.
  const fileUrl = useMemo(() => (file?.type.startsWith('image/') ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => void (fileUrl && URL.revokeObjectURL(fileUrl)), [fileUrl]);

  const typingShortcut = /^\/\S*$/.test(text);
  const pickerOpen = !preview && !file && (manualPicker || typingShortcut);
  const matches = pickerOpen && replies ? matchQuickReplies(replies, typingShortcut ? text : '').slice(0, 8) : [];

  // Carrega as respostas na primeira vez que o atalho é aberto.
  useEffect(() => {
    if (pickerOpen && !replies) api<QuickReply[]>('/whatsapp/quick-replies').then(setReplies, (err) => setError(errorMessage(err)));
  }, [pickerOpen, replies]);
  useEffect(() => setHighlight(0), [text, manualPicker]);

  async function choose(r: QuickReply) {
    setManualPicker(false);
    try {
      const rendered = await api<Rendered>(`/whatsapp/conversations/${conversationId}/quick-replies/${r.id}`);
      if (rendered.editable && rendered.steps[0]?.kind === 'texto') {
        setText(rendered.steps[0].text);
        setEditedReplyId(r.id);
        requestAnimationFrame(() => input.current?.focus());
      } else {
        setText('');
        setPreview(rendered);
      }
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function sendPreview() {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/whatsapp/conversations/${conversationId}/quick-replies/${preview.id}/send`, { method: 'POST' });
      setPreview(null);
      onSent();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function send(e?: FormEvent) {
    e?.preventDefault();
    const body = text.trim();
    if (busy || (!body && !file) || typingShortcut) return;
    setBusy(true);
    setError(null);
    try {
      let sent: ChatMessage;
      if (file) {
        const form = new FormData();
        form.append('caption', body); // os campos vão antes do arquivo
        form.append('file', file);
        sent = await upload<ChatMessage>(`/whatsapp/conversations/${conversationId}/media`, form);
      } else {
        sent = await api<ChatMessage>(`/whatsapp/conversations/${conversationId}/messages`, { method: 'POST', body: { text: body } });
      }
      if (editedReplyId) void api(`/whatsapp/quick-replies/${editedReplyId}/used`, { method: 'POST' }).catch(() => {});
      setText('');
      setFile(null);
      setEditedReplyId(null);
      if (sent.status === 'falhou') setError('O WhatsApp não aceitou a mensagem. Confira a conexão e tente de novo.');
      onSent(sent);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function pickFile(f: File | undefined) {
    if (fileInput.current) fileInput.current.value = '';
    if (!f) return;
    if (f.size > MEDIA_MAX_BYTES) return setError('Arquivo maior que 16 MB.');
    setError(null);
    setFile(f);
    if (typingShortcut) setText('');
    requestAnimationFrame(() => input.current?.focus());
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (pickerOpen && matches.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlight((h) => (h + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        void choose(matches[highlight]!);
        return;
      }
    }
    if (e.key === 'Escape' && pickerOpen) {
      e.preventDefault();
      setManualPicker(false);
      if (typingShortcut) setText('');
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  }

  return (
    <form onSubmit={send} className="relative border-t border-linha/70 bg-white/80 p-3">
      {error && <Alert>{error}</Alert>}

      {pickerOpen && (
        <div
          className="absolute inset-x-3 bottom-full mb-2 max-h-80 overflow-y-auto rounded-2xl bg-white p-1.5 shadow-float ring-1 ring-linha"
          role="listbox"
          aria-label="Respostas rápidas"
        >
          {!replies && <p className="px-3 py-4 text-sm text-tinta/45">Carregando…</p>}
          {replies && matches.length === 0 && (
            <p className="px-3 py-4 text-sm text-tinta/50">
              {replies.length === 0 ? 'Nenhuma resposta rápida ainda. ' : 'Nenhuma resposta com esse atalho. '}
              <Link to="/whatsapp/respostas" className="font-medium text-bordo underline">
                Criar respostas
              </Link>
            </p>
          )}
          {matches.map((r, i) => (
            <button
              key={r.id}
              type="button"
              role="option"
              aria-selected={i === highlight}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setHighlight(i)}
              onClick={() => void choose(r)}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left ${i === highlight ? 'bg-rosa-claro/25' : ''}`}
            >
              <span className="shrink-0 font-mono text-[13px] text-rosa">/{r.shortcut}</span>
              <span className="min-w-0 flex-1 truncate text-sm">{r.title}</span>
              {r.steps.length > 1 && <span className="shrink-0 text-[11px] text-tinta/45">{r.steps.length} msgs</span>}
              {r.category && (
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${QR_COLOR_STYLE[r.category.color].chip}`}>
                  {r.category.name}
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {preview && (
        <div className="mb-3 rounded-2xl bg-fundo p-3 ring-1 ring-linha" aria-label="Prévia da resposta rápida">
          <div className="mb-2 flex items-center gap-2">
            <Zap className="size-4 text-rosa" />
            <span className="flex-1 text-sm font-semibold">{preview.title}</span>
            <button type="button" aria-label="Cancelar resposta" onClick={() => setPreview(null)} className="rounded-full p-1 text-tinta/50 hover:bg-tinta/[0.06]">
              <X className="size-4" />
            </button>
          </div>
          <ol className="mb-3 max-h-48 space-y-2 overflow-y-auto">
            {preview.steps.map((s, i) => (
              <li key={i} className="rounded-xl bg-white px-3 py-2 ring-1 ring-linha/60">
                <StepLine step={s} />
              </li>
            ))}
          </ol>
          <Button type="button" className="w-full" disabled={busy} onClick={() => void sendPreview()}>
            Enviar {preview.steps.length > 1 ? `as ${preview.steps.length} mensagens` : ''}
          </Button>
        </div>
      )}

      {file && (
        <div className="mb-2 flex items-center gap-3 rounded-2xl bg-fundo px-3 py-2 ring-1 ring-linha/70">
          {fileUrl ? (
            <img src={fileUrl} alt="" className="size-10 rounded-lg object-cover" />
          ) : (
            <span className="flex size-10 items-center justify-center rounded-lg bg-rosa-claro/30 text-bordo">
              <FileText className="size-5" />
            </span>
          )}
          <span className="min-w-0 flex-1 text-sm">
            <span className="block truncate font-medium">{file.name}</span>
            <span className="block text-tinta/50">{sizeLabel(file.size)}</span>
          </span>
          <button type="button" aria-label="Remover anexo" onClick={() => setFile(null)} className="rounded-full p-1 text-tinta/50 hover:bg-tinta/[0.06]">
            <X className="size-4" />
          </button>
        </div>
      )}

      {!preview && (
        <div className="flex items-end gap-1.5">
          <button
            type="button"
            aria-label="Respostas rápidas"
            title="Respostas rápidas (/)"
            onClick={() => setManualPicker((v) => !v)}
            className="flex size-11 shrink-0 items-center justify-center rounded-full text-bordo transition hover:bg-bordo/[0.06]"
          >
            <Zap className="size-5" strokeWidth={1.9} />
          </button>
          <button
            type="button"
            aria-label="Anexar arquivo"
            title="Foto, vídeo, áudio ou documento"
            onClick={() => fileInput.current?.click()}
            className="flex size-11 shrink-0 items-center justify-center rounded-full text-bordo transition hover:bg-bordo/[0.06]"
          >
            <Paperclip className="size-5" strokeWidth={1.9} />
          </button>
          <input ref={fileInput} type="file" hidden aria-label="Escolher anexo" onChange={(e) => pickFile(e.target.files?.[0])} />
          <label htmlFor="wa-composer" className="sr-only">
            Mensagem
          </label>
          <textarea
            id="wa-composer"
            ref={input}
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            maxLength={4000}
            placeholder={file ? 'Legenda (opcional)' : 'Mensagem ou / para respostas rápidas'}
            className="max-h-40 min-h-11 flex-1 resize-none rounded-[22px] bg-tinta/[0.05] px-4 py-2.5 text-[15px] outline-none transition [field-sizing:content] placeholder:text-tinta/40 focus:bg-white focus:ring-4 focus:ring-rosa/15"
          />
          <button
            type="submit"
            disabled={busy || typingShortcut || (!text.trim() && !file)}
            aria-label="Enviar"
            className="flex size-11 shrink-0 items-center justify-center rounded-full bg-bordo text-white shadow-sm transition hover:bg-bordo-escuro disabled:opacity-35"
          >
            <SendHorizontal className="size-5" strokeWidth={2} />
          </button>
        </div>
      )}
    </form>
  );
}
