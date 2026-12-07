import { Mic, SendHorizontal, Square, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

const MAX_SECONDS = 5 * 60;

/** Formato preferido: Ogg/Opus (Firefox) já é o do WhatsApp; WebM/Opus (Chrome) o servidor converte. */
function pickMime(): string | undefined {
  const options = ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus', 'audio/webm'];
  return options.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m));
}

export const canRecordVoice = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && !!pickMime();

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/**
 * Gravação da mensagem de voz, como no WhatsApp: cronômetro, lixeira para descartar e enviar.
 * `onSend` recebe o arquivo gravado e a duração em segundos.
 */
export function VoiceRecorder({
  onSend,
  onCancel,
  onError,
}: {
  onSend: (file: Blob, seconds: number) => Promise<void>;
  onCancel: () => void;
  onError: (message: string) => void;
}) {
  const [seconds, setSeconds] = useState(0);
  const [sending, setSending] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const stream = useRef<MediaStream | null>(null);
  const discard = useRef(false);
  const startedAt = useRef(Date.now());

  useEffect(() => {
    let timer: ReturnType<typeof setInterval>;
    (async () => {
      try {
        stream.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        const mime = pickMime();
        const rec = new MediaRecorder(stream.current, mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : undefined);
        recorder.current = rec;
        rec.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
        rec.start();
        startedAt.current = Date.now();
        timer = setInterval(() => {
          const s = Math.floor((Date.now() - startedAt.current) / 1000);
          setSeconds(s);
          if (s >= MAX_SECONDS) void finish();
        }, 250);
      } catch {
        onError('Não deu para usar o microfone. Libere o acesso ao microfone no navegador.');
        onCancel();
      }
    })();
    return () => {
      clearInterval(timer);
      discard.current = true;
      if (recorder.current?.state === 'recording') recorder.current.stop();
      stream.current?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function finish() {
    const rec = recorder.current;
    if (!rec || rec.state !== 'recording' || sending) return;
    setSending(true);
    const done = new Promise<void>((resolve) => (rec.onstop = () => resolve()));
    rec.stop();
    await done;
    stream.current?.getTracks().forEach((t) => t.stop());
    if (discard.current) return;
    const blob = new Blob(chunks.current, { type: rec.mimeType || 'audio/webm' });
    const duration = Math.max(1, Math.round((Date.now() - startedAt.current) / 1000));
    try {
      await onSend(blob, duration);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex items-center gap-2" aria-live="polite">
      <button
        type="button"
        aria-label="Descartar gravação"
        onClick={onCancel}
        className="flex size-11 shrink-0 items-center justify-center rounded-full text-tinta/55 transition hover:bg-tinta/[0.06] hover:text-bordo"
      >
        <Trash2 className="size-5" />
      </button>
      <div className="flex h-11 min-w-0 flex-1 items-center gap-3 rounded-[22px] bg-tinta/[0.05] px-4">
        <span className="size-2.5 shrink-0 animate-pulse rounded-full bg-[#e0245e]" aria-hidden />
        <span className="font-medium tabular-nums">{clock(seconds)}</span>
        <span className="truncate text-sm text-tinta/50">{sending ? 'Enviando…' : 'Gravando mensagem de voz'}</span>
        <Square className="ml-auto size-3.5 shrink-0 text-tinta/30" aria-hidden />
      </div>
      <button
        type="button"
        aria-label="Enviar mensagem de voz"
        disabled={sending}
        onClick={() => void finish()}
        className="flex size-11 shrink-0 items-center justify-center rounded-full bg-bordo text-white shadow-sm transition hover:bg-bordo-escuro disabled:opacity-50"
      >
        <SendHorizontal className="size-5" strokeWidth={2} />
      </button>
    </div>
  );
}

export function MicButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label="Gravar mensagem de voz"
      title="Gravar mensagem de voz"
      onClick={onClick}
      className="flex size-11 shrink-0 items-center justify-center rounded-full bg-bordo text-white shadow-sm transition hover:bg-bordo-escuro"
    >
      <Mic className="size-5" strokeWidth={2} />
    </button>
  );
}
