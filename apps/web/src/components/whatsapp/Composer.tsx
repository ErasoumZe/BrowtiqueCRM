import {
  matchQuickReplies,
  MEDIA_MAX_BYTES,
  REWRITE_LABELS,
  REWRITE_MODES,
  type RewriteMode,
  type ChatMessage,
  type MediaFile,
  type QuickReply,
  type QuickReplyProgress,
  type QuickReplyStep,
} from '@browtique/shared';
import { CalendarClock, Camera, FileText, Landmark, Sticker, UserRound, Headphones, Image as ImageIcon, Paperclip, SendHorizontal, Smile, Sparkles, Undo2, X, Zap, BarChart3, MapPin } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { api, errorMessage, upload } from '../../api';
import { Alert, Button } from '../ui';
import { ChargeDialog } from '../payments/PixUi';
import { EmojiPicker } from './EmojiPicker';
import { ContactDialog, StickerPanel } from './ExtrasUi';
import { ScheduleDialog } from './ScheduleUi';
import { canRecordVoice, MicButton, VoiceRecorder } from './VoiceRecorder';
import { MediaThumb, QR_COLOR_STYLE } from './quickReplyUi';
import { useAiAvailable } from './ai';
import { dockOpenByDefault, QR_DOCK_KEY, QuickReplyPanel } from './QuickReplyPanel';

type Rendered = QuickReply & { editable: boolean };

const sizeLabel = (bytes: number) =>
  bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

function StepLine({ step }: { step: QuickReplyStep }) {
  if (step.kind === 'texto') return <p className="whitespace-pre-wrap text-sm">{step.text}</p>;
  if (step.kind === 'contato') return <p className="text-sm">👤 {step.name}</p>;
  if (step.kind === 'pix') return <p className="text-sm">💳 Pix: {step.description}</p>;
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
/** Tipos aceitos por opção do menu de anexos (como no WhatsApp). */
const ATTACH = {
  midia: { accept: 'image/jpeg,image/png,image/webp,video/mp4,video/3gpp', capture: null },
  camera: { accept: 'image/*', capture: 'environment' },
  documento: { accept: '', capture: null },
  audio: { accept: 'audio/*', capture: null },
} as const;

export function Composer({
  conversationId,
  onSent,
  replyTo,
  onCancelReply,
  contactName,
  onPoll,
  onLocation,
}: {
  conversationId: string;
  onSent: (m?: ChatMessage) => void;
  /** Mensagem sendo respondida (citação). */
  replyTo: ChatMessage | null;
  onCancelReply: () => void;
  contactName: string;
  /** Abre a criação de enquete (só quando a conexão permite). */
  onPoll?: () => void;
  /** Abre o envio de localização (só quando a conexão permite). */
  onLocation?: () => void;
}) {
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  // Vídeo curto enviado como GIF (toca sozinho, sem som).
  const [asGif, setAsGifState] = useState(false);
  // Foto/vídeo de visualização única e vídeo redondo (recado em vídeo). Só uma das três opções por vez.
  const [viewOnce, setViewOnceState] = useState(false);
  const [round, setRoundState] = useState(false);
  const setAsGif = (v: boolean) => (setAsGifState(v), v && (setViewOnceState(false), setRoundState(false)));
  const setViewOnce = (v: boolean) => (setViewOnceState(v), v && (setAsGifState(false), setRoundState(false)));
  const setRound = (v: boolean) => (setRoundState(v), v && (setAsGifState(false), setViewOnceState(false)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [replies, setReplies] = useState<QuickReply[] | null>(null);
  const [manualPicker, setManualPicker] = useState(false);
  // Painel das respostas rápidas: em tela larga fica aberto ao lado da conversa e lembra a escolha.
  const [panelOpen, setPanelOpenState] = useState(dockOpenByDefault);
  const setPanelOpen = (v: boolean | ((prev: boolean) => boolean)) =>
    setPanelOpenState((prev) => {
      const next = typeof v === "function" ? v(prev) : v;
      if (window.matchMedia("(min-width: 1280px)").matches) localStorage.setItem(QR_DOCK_KEY, next ? "1" : "0");
      return next;
    });
  const [highlight, setHighlight] = useState(0);
  const [preview, setPreview] = useState<Rendered | null>(null);
  const [editedReplyId, setEditedReplyId] = useState<string | null>(null);
  const [attachMenu, setAttachMenu] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState<boolean | 'figurinhas'>(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [chargeOpen, setChargeOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const aiOn = useAiAvailable();
  const [suggesting, setSuggesting] = useState(false);

  /** A IA escreve uma sugestão no campo; a atendente revisa e envia (nada sai sozinho). */
  async function suggest() {
    setSuggesting(true);
    setError(null);
    try {
      const { text: suggestion } = await api<{ text: string }>(`/ai/conversations/${conversationId}/suggest`, { method: 'POST' });
      setText(suggestion);
      requestAnimationFrame(() => input.current?.focus());
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSuggesting(false);
    }
  }
  const [rewriteOpen, setRewriteOpen] = useState(false);
  /** Ajusta o texto já escrito (corrigir, traduzir…); a atendente revisa antes de enviar. */
  async function rewriteText(mode: RewriteMode) {
    setRewriteOpen(false);
    setSuggesting(true);
    setError(null);
    try {
      const { text: next } = await api<{ text: string }>('/ai/rewrite', { method: 'POST', body: { text, mode } });
      setText(next);
      requestAnimationFrame(() => input.current?.focus());
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSuggesting(false);
    }
  }
  const fileInput = useRef<HTMLInputElement>(null);
  const typingState = useRef<{ sentAt: number; stop: ReturnType<typeof setTimeout> | null }>({ sentAt: 0, stop: null });

  // A cliente vê "digitando…" enquanto a equipe escreve (avisa no máximo a cada 8 s; para após 4 s parado).
  function notifyTyping() {
    const st = typingState.current;
    const now = Date.now();
    if (now - st.sentAt > 8000) {
      st.sentAt = now;
      void api(`/whatsapp/conversations/${conversationId}/typing`, { method: 'POST', body: { typing: true } }).catch(() => {});
    }
    if (st.stop) clearTimeout(st.stop);
    st.stop = setTimeout(() => {
      st.sentAt = 0;
      void api(`/whatsapp/conversations/${conversationId}/typing`, { method: 'POST', body: { typing: false } }).catch(() => {});
    }, 4000);
  }
  useEffect(() => () => void (typingState.current.stop && clearTimeout(typingState.current.stop)), []);

  function openAttach(kind: keyof typeof ATTACH) {
    setAttachMenu(false);
    const el = fileInput.current;
    if (!el) return;
    el.accept = ATTACH[kind].accept;
    if (ATTACH[kind].capture) el.setAttribute('capture', ATTACH[kind].capture);
    else el.removeAttribute('capture');
    el.click();
  }

  function insertEmoji(emoji: string) {
    const el = input.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    setText(text.slice(0, start) + emoji + text.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + emoji.length, start + emoji.length);
    });
  }

  useEffect(() => {
    if (replyTo) requestAnimationFrame(() => input.current?.focus());
  }, [replyTo]);

  // Menu de anexos fecha ao clicar fora ou apertar Esc.
  const attachBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!attachMenu) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!attachBox.current?.contains(target) && !target.closest('[data-attach-toggle]')) setAttachMenu(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setAttachMenu(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [attachMenu]);

  // Mensagem pronta vinda da agenda (botão WhatsApp do horário): entra no campo para revisar e enviar.
  const location = useLocation();
  const navigateTo = useNavigate();
  const draft = (location.state as { draft?: string } | null)?.draft;
  useEffect(() => {
    setText(draft ?? '');
    setFile(null);
    setPreview(null);
    setEditedReplyId(null);
    setError(null);
    if (draft) {
      navigateTo(location.pathname, { replace: true, state: null });
      requestAnimationFrame(() => input.current?.focus());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, draft]);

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

  /** Envia uma resposta rápida (com as partes tiradas/editadas no "olhinho") e acompanha o "2/3". */
  async function sendReply(replyId: string, edit?: { skip: number[]; texts: Record<string, string> }) {
    setBusy(true);
    setError(null);
    try {
      await api(`/whatsapp/conversations/${conversationId}/quick-replies/${replyId}/send`, { method: 'POST', body: edit ?? {} });
      setPreview(null);
      setPreviewEdit({ skip: [], texts: {} });
      onSent();
      watchProgress();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  const sendPreview = () => (preview ? sendReply(preview.id, previewEdit) : Promise.resolve());

  const [previewEdit, setPreviewEdit] = useState<{ skip: number[]; texts: Record<string, string> }>({ skip: [], texts: {} });
  const [progress, setProgress] = useState<QuickReplyProgress | null>(null);
  const progressTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  function watchProgress() {
    if (progressTimer.current) clearInterval(progressTimer.current);
    const tick = async () => {
      const r = await api<{ progress: QuickReplyProgress | null }>(`/whatsapp/conversations/${conversationId}/quick-replies-progress`).catch(() => ({
        progress: null,
      }));
      setProgress(r.progress);
      if (!r.progress && progressTimer.current) {
        clearInterval(progressTimer.current);
        progressTimer.current = null;
      }
    };
    void tick();
    progressTimer.current = setInterval(() => void tick(), 700);
  }
  useEffect(
    () => () => {
      if (progressTimer.current) clearInterval(progressTimer.current);
      setProgress(null);
    },
    [conversationId],
  );
  async function cancelSending() {
    await api(`/whatsapp/conversations/${conversationId}/quick-replies-cancel`, { method: 'POST' }).catch(() => {});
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
        if (replyTo) form.append('replyToId', replyTo.id);
        if (asGif && file.type.startsWith('video/')) form.append('gif', '1');
        if (viewOnce && /^(image|video)\//.test(file.type)) form.append('viewOnce', '1');
        if (round && file.type.startsWith('video/')) form.append('round', '1');
        form.append('file', file);
        sent = await upload<ChatMessage>(`/whatsapp/conversations/${conversationId}/media`, form);
      } else {
        sent = await api<ChatMessage>(`/whatsapp/conversations/${conversationId}/messages`, {
          method: 'POST',
          body: { text: body, replyToId: replyTo?.id ?? null },
        });
      }
      if (editedReplyId) void api(`/whatsapp/quick-replies/${editedReplyId}/used`, { method: 'POST' }).catch(() => {});
      setText('');
      setFile(null);
      setAsGif(false);
      setViewOnce(false);
      setRound(false);
      setEditedReplyId(null);
      onCancelReply();
      if (sent.status === 'falhou') setError('A mensagem não saiu: o WhatsApp parece desconectado. Quando reconectar, toque em "Tentar de novo" na própria mensagem.');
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

      {panelOpen && (
        <QuickReplyPanel
          busy={busy}
          onClose={() => setPanelOpen(false)}
          onSend={(r) => void sendReply(r.id)}
          onEdit={(r) => {
            // Na coluna fixa o painel continua aberto; por cima da tela, fecha para mostrar a edição.
            if (!window.matchMedia("(min-width: 1280px)").matches) setPanelOpenState(false);
            void choose(r);
          }}
        />
      )}

      {progress && (
        <div role="status" className="mb-2 flex items-center gap-3 rounded-2xl bg-rosa-claro/25 px-3 py-2 text-sm">
          <Zap className="size-4 shrink-0 text-bordo" />
          <span className="min-w-0 flex-1 truncate">
            Enviando <strong>{progress.title}</strong> ({Math.min(progress.done + 1, progress.total)}/{progress.total})
          </span>
          <button type="button" onClick={() => void cancelSending()} className="shrink-0 rounded-full px-3 py-1 text-[13px] font-medium text-bordo hover:bg-white">
            Cancelar envio
          </button>
        </div>
      )}

      {preview && (
        <div className="mb-3 rounded-2xl bg-fundo p-3 ring-1 ring-linha" aria-label="Prévia da resposta rápida">
          <div className="mb-2 flex items-center gap-2">
            <Zap className="size-4 text-rosa" />
            <span className="flex-1 text-sm font-semibold">{preview.title}</span>
            <button type="button" aria-label="Cancelar resposta" onClick={() => {
                setPreview(null);
                setPreviewEdit({ skip: [], texts: {} });
              }} className="rounded-full p-1 text-tinta/50 hover:bg-tinta/[0.06]">
              <X className="size-4" />
            </button>
          </div>
          <p className="mb-2 text-xs text-tinta/50">Edite os textos ou tire as partes que não quer mandar agora.</p>
          <ol className="mb-3 max-h-72 space-y-2 overflow-y-auto">
            {preview.steps.map((s, i) => {
              const skipped = previewEdit.skip.includes(i);
              return (
                <li key={i} className={`relative rounded-xl bg-white px-3 py-2 pr-9 ring-1 ring-linha/60 ${skipped ? 'opacity-40' : ''}`}>
                  {s.kind === 'texto' && !skipped ? (
                    <textarea
                      aria-label={`Texto da parte ${i + 1}`}
                      rows={Math.min(6, Math.max(2, Math.ceil(s.text.length / 60)))}
                      value={previewEdit.texts[String(i)] ?? s.text}
                      onChange={(e) => setPreviewEdit((p) => ({ ...p, texts: { ...p.texts, [String(i)]: e.target.value } }))}
                      className="w-full resize-y bg-transparent text-sm outline-none"
                    />
                  ) : (
                    <div className={skipped ? 'line-through' : ''}>
                      <StepLine step={s} />
                    </div>
                  )}
                  <button
                    type="button"
                    aria-label={skipped ? `Mandar a parte ${i + 1}` : `Não mandar a parte ${i + 1}`}
                    title={skipped ? 'Mandar esta parte' : 'Não mandar esta parte'}
                    onClick={() =>
                      setPreviewEdit((p) => ({ ...p, skip: skipped ? p.skip.filter((x) => x !== i) : [...p.skip, i] }))
                    }
                    className="absolute top-1.5 right-1.5 rounded-full p-1 text-tinta/45 hover:bg-tinta/[0.06] hover:text-bordo"
                  >
                    {skipped ? <Undo2 className="size-3.5" /> : <X className="size-3.5" />}
                  </button>
                </li>
              );
            })}
          </ol>
          <Button
            type="button"
            className="w-full"
            disabled={busy || previewEdit.skip.length === preview.steps.length}
            onClick={() => void sendPreview()}
          >
            Enviar {preview.steps.length - previewEdit.skip.length > 1 ? `as ${preview.steps.length - previewEdit.skip.length} mensagens` : ''}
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
            {file.type.startsWith('video/') && (
              <label className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-tinta/70">
                <input type="checkbox" checked={asGif} onChange={(e) => setAsGif(e.target.checked)} className="accent-bordo" />
                Enviar como GIF (toca sozinho, sem som)
              </label>
            )}
            {/^(image|video)\//.test(file.type) && (
              <label className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-tinta/70">
                <input type="checkbox" checked={viewOnce} onChange={(e) => setViewOnce(e.target.checked)} className="accent-bordo" />
                Ver uma vez (some depois que a cliente abrir)
              </label>
            )}
            {file.type.startsWith('video/') && (
              <label className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-tinta/70">
                <input type="checkbox" checked={round} onChange={(e) => setRound(e.target.checked)} className="accent-bordo" />
                Vídeo redondo (recado em vídeo, sem legenda)
              </label>
            )}
          </span>
          <button type="button" aria-label="Remover anexo" onClick={() => setFile(null)} className="rounded-full p-1 text-tinta/50 hover:bg-tinta/[0.06]">
            <X className="size-4" />
          </button>
        </div>
      )}

      {replyTo && !preview && (
        <div className="mb-2 flex items-stretch gap-2 rounded-xl bg-fundo p-1.5 ring-1 ring-linha/70" aria-label="Respondendo a mensagem">
          <span className="w-1 shrink-0 rounded-full bg-rosa" aria-hidden />
          <span className="min-w-0 flex-1 py-0.5">
            <span className="block text-[12.5px] font-semibold text-rosa">{replyTo.direction === 'out' ? 'Você' : contactName}</span>
            <span className="line-clamp-2 text-[13px] text-tinta/65">{replyTo.body || 'Arquivo'}</span>
          </span>
          <button type="button" aria-label="Cancelar resposta" onClick={onCancelReply} className="self-start rounded-full p-1 text-tinta/50 hover:bg-tinta/[0.06]">
            <X className="size-4" />
          </button>
        </div>
      )}

      {emojiOpen && (
        <EmojiPicker
          onPick={insertEmoji}
          onClose={() => setEmojiOpen(false)}
          startOnStickers={emojiOpen === 'figurinhas'}
          stickers={
            <StickerPanel
              conversationId={conversationId}
              onError={setError}
              onSent={(m) => {
                setEmojiOpen(false);
                onSent(m);
              }}
            />
          }
        />
      )}
      {contactOpen && (
        <ContactDialog
          conversationId={conversationId}
          onClose={() => setContactOpen(false)}
          onSent={(m) => {
            setContactOpen(false);
            onSent(m);
          }}
        />
      )}

      {attachMenu && (
        <div ref={attachBox} role="menu" className="absolute bottom-full left-3 z-20 mb-2 w-60 rounded-2xl bg-white p-1.5 shadow-float ring-1 ring-linha">
          {(
            [
              ['documento', 'Documento', FileText, 'text-[#7f66ff]'],
              ['midia', 'Fotos e vídeos', ImageIcon, 'text-[#007bfc]'],
              ['camera', 'Câmera', Camera, 'text-[#ff2e74]'],
              ['audio', 'Áudio', Headphones, 'text-[#ff7f2e]'],
            ] as const
          ).map(([kind, label, Icon, color]) => (
            <button key={kind} type="button" role="menuitem" onClick={() => openAttach(kind)} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[14.5px] hover:bg-tinta/[0.05]">
              <Icon className={`size-5 ${color}`} strokeWidth={2} /> {label}
            </button>
          ))}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setAttachMenu(false);
              setContactOpen(true);
            }}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[14.5px] hover:bg-tinta/[0.05]"
          >
            <UserRound className="size-5 text-[#009de2]" strokeWidth={2} /> Contato
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setAttachMenu(false);
              setEmojiOpen('figurinhas');
            }}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[14.5px] hover:bg-tinta/[0.05]"
          >
            <Sticker className="size-5 text-[#02a698]" strokeWidth={2} /> Figurinha
          </button>
          {onPoll && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setAttachMenu(false);
                onPoll();
              }}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[14.5px] hover:bg-tinta/[0.05]"
            >
              <BarChart3 className="size-5 text-[#ffbc38]" strokeWidth={2} /> Enquete
            </button>
          )}
          {onLocation && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setAttachMenu(false);
                onLocation();
              }}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[14.5px] hover:bg-tinta/[0.05]"
            >
              <MapPin className="size-5 text-[#1fa855]" strokeWidth={2} /> Localização
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setAttachMenu(false);
              setPanelOpen(true);
            }}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[14.5px] hover:bg-tinta/[0.05]"
          >
            <Zap className="size-5 text-bordo" strokeWidth={2} /> Resposta rápida
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setAttachMenu(false);
              setChargeOpen(true);
            }}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[14.5px] hover:bg-tinta/[0.05]"
          >
            <Landmark className="size-5 text-[#32bcad]" strokeWidth={2} /> Cobrar com Pix
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setAttachMenu(false);
              setScheduleOpen(true);
            }}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[14.5px] hover:bg-tinta/[0.05]"
          >
            <CalendarClock className="size-5 text-[#7f66ff]" strokeWidth={2} /> Agendar mensagem
          </button>
        </div>
      )}

      {recording && (
        <VoiceRecorder
          onCancel={() => setRecording(false)}
          onError={setError}
          onSend={async (blob, seconds) => {
            setError(null);
            try {
              const form = new FormData();
              form.append('seconds', String(seconds));
              if (replyTo) form.append('replyToId', replyTo.id);
              form.append('file', blob, blob.type.includes('ogg') ? 'voz.ogg' : 'voz.webm');
              const sent = await upload<ChatMessage>(`/whatsapp/conversations/${conversationId}/voice`, form);
              onCancelReply();
              onSent(sent);
            } catch (err) {
              setError(errorMessage(err));
            } finally {
              setRecording(false);
            }
          }}
        />
      )}

      {!preview && !recording && (
        <div className="flex items-end gap-1">
          <button
            type="button"
            aria-label="Emojis"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setEmojiOpen((v) => !v)}
            className="flex size-11 shrink-0 items-center justify-center rounded-full text-tinta/55 transition hover:bg-tinta/[0.06] hover:text-bordo"
          >
            <Smile className="size-[22px]" strokeWidth={1.9} />
          </button>
          {aiOn && (
            <div className="relative shrink-0">
              <button
                type="button"
                aria-label={text.trim() ? 'Ajustar o texto com IA' : 'Sugerir resposta com IA'}
                title={text.trim() ? 'Corrigir, deixar mais simpática, traduzir… (você revisa antes de enviar)' : 'Sugerir resposta com IA (você revisa antes de enviar)'}
                aria-expanded={rewriteOpen}
                disabled={suggesting}
                onClick={() => (text.trim() ? setRewriteOpen((v) => !v) : void suggest())}
                className="flex size-11 items-center justify-center rounded-full text-bordo transition hover:bg-bordo/[0.06] disabled:animate-pulse"
              >
                <Sparkles className="size-5" strokeWidth={1.9} />
              </button>
              {rewriteOpen && (
                <div role="menu" className="absolute bottom-full left-0 z-30 mb-2 w-60 rounded-2xl bg-white p-1.5 shadow-float ring-1 ring-linha">
                  {REWRITE_MODES.map((m) => (
                    <button
                      key={m}
                      type="button"
                      role="menuitem"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => void rewriteText(m)}
                      className="flex w-full items-center rounded-xl px-3 py-2 text-left text-sm hover:bg-tinta/[0.05]"
                    >
                      {REWRITE_LABELS[m]}
                    </button>
                  ))}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setRewriteOpen(false);
                      void suggest();
                    }}
                    className="flex w-full items-center rounded-xl px-3 py-2 text-left text-sm text-tinta/60 hover:bg-tinta/[0.05]"
                  >
                    Trocar por uma sugestão da IA
                  </button>
                </div>
              )}
            </div>
          )}
          <button
            type="button"
            aria-label="Respostas rápidas"
            title="Respostas rápidas (/)"
            onClick={() => setPanelOpen((v) => !v)}
            className="hidden size-11 shrink-0 sm:flex items-center justify-center rounded-full text-bordo transition hover:bg-bordo/[0.06]"
          >
            <Zap className="size-5" strokeWidth={1.9} />
          </button>
          <button
            type="button"
            aria-label="Anexar arquivo"
            title="Foto, vídeo, áudio ou documento"
            aria-expanded={attachMenu}
            data-attach-toggle
            onClick={() => setAttachMenu((v) => !v)}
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
            onChange={(e) => {
              setText(e.target.value);
              if (e.target.value.trim() && !e.target.value.startsWith('/')) notifyTyping();
            }}
            onKeyDown={onKeyDown}
            onPaste={(e) => {
              // Colar uma imagem (ex.: copiada da Galeria do início) vira anexo, como no WhatsApp Web.
              const img = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'));
              if (!img) return;
              e.preventDefault();
              pickFile(img.name && img.name !== 'image.png' ? img : new File([img], `foto-${Date.now()}.png`, { type: img.type }));
            }}
            maxLength={4000}
            placeholder={file ? 'Legenda (opcional)' : 'Mensagem'}
            title="Digite / para usar uma resposta rápida"
            className="max-h-40 min-h-11 flex-1 resize-none rounded-[22px] bg-tinta/[0.05] px-4 py-2.5 text-[15px] outline-none transition [field-sizing:content] placeholder:text-tinta/40 focus:bg-white focus:ring-4 focus:ring-rosa/15"
          />
          {/* Campo vazio: microfone (como no WhatsApp); com texto ou anexo: enviar. */}
          {!text.trim() && !file && canRecordVoice() ? (
            <MicButton onClick={() => setRecording(true)} />
          ) : (
            <button
              type="submit"
              disabled={busy || typingShortcut || (!text.trim() && !file)}
              aria-label="Enviar"
              className="flex size-11 shrink-0 items-center justify-center rounded-full bg-bordo text-white shadow-sm transition hover:bg-bordo-escuro disabled:opacity-35"
            >
              <SendHorizontal className="size-5" strokeWidth={2} />
            </button>
          )}
        </div>
      )}
      {scheduleOpen && (
        <ScheduleDialog
          conversationId={conversationId}
          initialText={text}
          onClose={() => setScheduleOpen(false)}
          onDone={() => {
            setScheduleOpen(false);
            setText('');
            onSent();
          }}
        />
      )}
      {chargeOpen && (
        <ChargeDialog
          conversationId={conversationId}
          onClose={() => setChargeOpen(false)}
          onSent={() => {
            setChargeOpen(false);
            onSent();
          }}
        />
      )}
    </form>
  );
}
