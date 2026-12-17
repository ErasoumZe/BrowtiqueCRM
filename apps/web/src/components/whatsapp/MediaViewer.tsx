import type { ChatAttachment } from '@browtique/shared';
import { ChevronLeft, ChevronRight, Download, MessageSquareText, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../../api';

const when = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso));

/**
 * Visualizador de fotos e vídeos da conversa, como no WhatsApp Web: abre grande por cima do chat,
 * passa para as outras com as setas (ou ← →), Esc fecha, miniaturas embaixo e botão para baixar.
 * Mostra todas as fotos e vídeos da conversa (não só as que estão carregadas na tela).
 */
export function MediaViewer({
  conversationId,
  startId,
  contactName,
  onClose,
  onJump,
}: {
  conversationId: string;
  /** Mensagem que abriu o visualizador. */
  startId: string;
  contactName: string;
  onClose: () => void;
  /** "Ver na conversa": fecha e vai até a mensagem. */
  onJump?: (messageId: string) => void;
}) {
  const [items, setItems] = useState<ChatAttachment[] | null>(null);
  const [index, setIndex] = useState(0);
  const strip = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    void api<ChatAttachment[]>(`/whatsapp/conversations/${conversationId}/attachments?kind=midia`).then(
      (list) => {
        if (!alive) return;
        // A lista vem da mais nova para a mais antiga; no visualizador, a ordem é a da conversa.
        const ordered = [...list].reverse();
        setItems(ordered);
        setIndex(Math.max(0, ordered.findIndex((x) => x.id === startId)));
      },
      () => alive && setItems([]),
    );
    return () => {
      alive = false;
    };
  }, [conversationId, startId]);

  const count = items?.length ?? 0;
  const go = (dir: -1 | 1) => setIndex((i) => (count ? Math.min(count - 1, Math.max(0, i + dir)) : 0));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') go(-1);
      if (e.key === 'ArrowRight') go(1);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    strip.current?.querySelector(`[data-i="${index}"]`)?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [index]);

  const cur = items?.[index];

  return (
    <div role="dialog" aria-modal aria-label="Fotos e vídeos da conversa" className="fixed inset-0 z-50 flex flex-col bg-tinta/95 text-white">
      <header className="flex h-14 shrink-0 items-center gap-3 px-4">
        <span className="privado min-w-0 flex-1">
          <span className="block truncate text-[15px] font-medium">{cur ? (cur.direction === 'out' ? 'Você' : contactName) : 'Fotos e vídeos'}</span>
          {cur && <span className="block text-xs text-white/60">{when(cur.createdAt)}</span>}
        </span>
        {count > 0 && (
          <span className="text-sm text-white/60 tabular-nums" aria-live="polite">
            {index + 1} de {count}
          </span>
        )}
        {cur && onJump && (
          <button type="button" onClick={() => (onClose(), onJump(cur.id))} className="rounded-full p-2 hover:bg-white/10" aria-label="Ver na conversa" title="Ver na conversa">
            <MessageSquareText className="size-5" />
          </button>
        )}
        {cur?.media && (
          <a href={cur.media.url} download={cur.media.name ?? undefined} className="rounded-full p-2 hover:bg-white/10" aria-label="Baixar" title="Baixar">
            <Download className="size-5" />
          </a>
        )}
        <button type="button" onClick={onClose} className="rounded-full p-2 hover:bg-white/10" aria-label="Fechar visualizador">
          <X className="size-6" />
        </button>
      </header>

      <div className="relative flex min-h-0 flex-1 items-center justify-center px-14" onClick={(e) => e.target === e.currentTarget && onClose()}>
        {items === null && <p className="text-white/60">Carregando…</p>}
        {items?.length === 0 && <p className="text-white/60">Nenhuma foto ou vídeo nesta conversa.</p>}
        {cur?.media &&
          (cur.type === 'video' ? (
            <video key={cur.id} src={cur.media.url} controls autoPlay className="max-h-full max-w-full rounded-lg" />
          ) : (
            <img key={cur.id} src={cur.media.url} alt={cur.body || 'Foto da conversa'} className="privado max-h-full max-w-full rounded-lg object-contain" />
          ))}
        {index > 0 && (
          <button type="button" onClick={() => go(-1)} aria-label="Foto anterior" className="absolute left-3 rounded-full bg-white/10 p-2.5 hover:bg-white/20">
            <ChevronLeft className="size-6" />
          </button>
        )}
        {index < count - 1 && (
          <button type="button" onClick={() => go(1)} aria-label="Próxima foto" className="absolute right-3 rounded-full bg-white/10 p-2.5 hover:bg-white/20">
            <ChevronRight className="size-6" />
          </button>
        )}
      </div>

      {cur?.body && <p className="privado mx-auto max-w-2xl shrink-0 px-6 pb-2 text-center text-[14.5px] whitespace-pre-wrap text-white/90">{cur.body}</p>}

      {count > 1 && (
        <div ref={strip} className="flex shrink-0 gap-1.5 overflow-x-auto px-4 pt-1 pb-4" aria-label="Miniaturas">
          {items!.map((x, i) => (
            <button
              key={x.id}
              type="button"
              data-i={i}
              onClick={() => setIndex(i)}
              aria-label={`Abrir ${x.type === 'video' ? 'vídeo' : 'foto'} ${i + 1}`}
              aria-current={i === index}
              className={`size-14 shrink-0 overflow-hidden rounded-md ring-2 ${i === index ? 'ring-rosa-claro' : 'opacity-60 ring-transparent hover:opacity-100'}`}
            >
              {x.type === 'video' ? (
                <video src={x.media!.url} preload="metadata" muted className="size-full object-cover" />
              ) : (
                <img src={x.media!.url} alt="" loading="lazy" className="privado size-full object-cover" />
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
