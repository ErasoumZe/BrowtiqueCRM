import {
  deliverySeconds,
  DELETE_WINDOW_HOURS,
  EDIT_WINDOW_MINUTES,
  MESSAGE_TYPE_PLACEHOLDER,
  PIN_OPTIONS,
  QUICK_REACTIONS,
  type ChatMessage,
  type WhatsAppStatus,
} from '@browtique/shared';
import {
  AlertCircle,
  Ban,
  Bot,
  Check,
  CheckCheck,
  ChevronDown,
  Clock,
  CheckSquare,
  Copy,
  Download,
  Eraser,
  Pencil,
  ScrollText,
  FileText,
  Forward,
  Info,
  Pin,
  Plus,
  Reply,
  Smartphone,
  Star,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { EmojiPicker } from './EmojiPicker';
import { ContactCard, LocationCard } from './ExtrasUi';
import { RichText } from './RichText';

const TZ = 'America/Sao_Paulo';
const hourOf = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

function StatusIcon({ status }: { status: ChatMessage['status'] }) {
  const cls = 'size-[15px]';
  if (status === 'pendente') return <Clock className="size-3" aria-label="Enviando" />;
  if (status === 'enviada') return <Check className={cls} aria-label="Enviada" />;
  if (status === 'entregue') return <CheckCheck className={cls} aria-label="Entregue" />;
  if (status === 'lida') return <CheckCheck className={`${cls} text-[#8fd3ff]`} aria-label="Lida" />;
  return <AlertCircle className={cls} aria-label="Falhou" />;
}

function MessageMedia({ m, onOpen }: { m: ChatMessage; onOpen?: (m: ChatMessage) => void }) {
  const media = m.media!;
  const out = m.direction === 'out';
  if (m.type === 'figurinha') return <img src={media.url} alt="Figurinha" loading="lazy" className="-mx-1.5 -mt-0.5 mb-1 size-32 object-contain" />;
  if (m.type === 'imagem') {
    // Abre grande, no visualizador da conversa (passa para as outras fotos com as setas).
    return (
      <button type="button" onClick={() => onOpen?.(m)} aria-label="Abrir foto" className="-mx-1.5 -mt-0.5 mb-1 block cursor-zoom-in">
        <img src={media.url} alt={m.body || 'Foto'} loading="lazy" className="max-h-80 w-full rounded-[14px] object-cover" />
      </button>
    );
  }
  if (m.type === 'video' && m.gif) {
    return (
      <span className="relative -mx-1.5 mb-1 block">
        <video src={media.url} autoPlay loop muted playsInline className="max-h-80 w-full rounded-[14px]" />
        <span className="absolute bottom-2 left-2 rounded bg-tinta/60 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-white">GIF</span>
      </span>
    );
  }
  if (m.type === 'video')
    return (
      <span className="relative -mx-1.5 mb-1 block">
        <video src={media.url} controls preload="metadata" className="max-h-80 w-full rounded-[14px]" />
        <button
          type="button"
          onClick={() => onOpen?.(m)}
          aria-label="Abrir vídeo em tela cheia"
          className="absolute top-2 left-2 rounded-full bg-tinta/55 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-tinta/75"
        >
          ⤢ Abrir
        </button>
      </span>
    );
  if (m.type === 'audio') return <AudioPlayer src={media.url} out={out} />;
  return (
    <a
      href={media.url}
      download={media.name ?? undefined}
      className={`mb-1 flex items-center gap-2.5 rounded-xl px-3 py-2.5 ${out ? 'bg-white/10' : 'bg-fundo'}`}
    >
      <FileText className="size-6 shrink-0" strokeWidth={1.6} />
      <span className="min-w-0 truncate text-sm font-medium">{media.name ?? 'Documento'}</span>
      <Download className="ml-auto size-4 shrink-0 opacity-70" />
    </a>
  );
}

const SPEEDS = [1, 1.5, 2] as const;

/** Áudio com a velocidade 1x / 1,5x / 2x, como no WhatsApp. */
function AudioPlayer({ src, out }: { src: string; out: boolean }) {
  const ref = useRef<HTMLAudioElement>(null);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const next = () => {
    const v = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!;
    setSpeed(v);
    if (ref.current) ref.current.playbackRate = v;
  };
  return (
    // pr-7: o botão de opções da mensagem fica no canto de cima; sem espaço, ele cobria o da velocidade.
    <span className="mb-1 flex items-center gap-1.5 pr-7">
      <audio ref={ref} src={src} controls preload="metadata" className="h-10 w-60 max-w-full" onPlay={(e) => (e.currentTarget.playbackRate = speed)} />
      <button
        type="button"
        onClick={next}
        aria-label={`Velocidade do áudio: ${speed}x`}
        className={`shrink-0 rounded-full px-2 py-1 text-[12px] font-semibold tabular-nums ${out ? 'bg-white/15 text-white' : 'bg-tinta/[0.07] text-tinta/70'}`}
      >
        {String(speed).replace('.', ',')}x
      </button>
    </span>
  );
}

/** Mensagem citada dentro da bolha; clicar leva até ela. */
function Quote({ m, contactName, onJump }: { m: ChatMessage; contactName: string; onJump: (id: string) => void }) {
  const q = m.replyTo!;
  const out = m.direction === 'out';
  const who = q.direction === 'out' ? 'Você' : contactName;
  const text = q.deleted ? 'Mensagem apagada' : q.body || MESSAGE_TYPE_PLACEHOLDER[q.type] || 'Mensagem';
  return (
    <button
      type="button"
      onClick={() => onJump(q.id)}
      className={`-mx-1.5 mb-1.5 block w-[calc(100%+0.75rem)] overflow-hidden rounded-[10px] border-l-4 px-2.5 py-1.5 text-left ${
        out ? 'border-rosa-claro bg-white/12' : 'border-rosa bg-fundo'
      }`}
    >
      <span className={`block text-[12.5px] font-semibold ${out ? 'text-rosa-claro' : 'text-rosa'}`}>{who}</span>
      <span className={`line-clamp-2 text-[13px] ${out ? 'text-white/80' : 'text-tinta/65'}`}>{text}</span>
    </button>
  );
}

export interface BubbleActions {
  onReply: (m: ChatMessage) => void;
  onReact: (m: ChatMessage, emoji: string) => void;
  onDelete: (m: ChatMessage) => void;
  onJump: (id: string) => void;
  onForward: (m: ChatMessage) => void;
  onInfo: (m: ChatMessage) => void;
  /** Fixar por tantos segundos (24h, 7 ou 30 dias); sem segundos = desafixar. */
  onPin: (m: ChatMessage, seconds?: number) => void;
  /** Abre a foto/vídeo no visualizador. */
  onOpenMedia?: (m: ChatMessage) => void;
  /** Mensagem antiga (histórico): baixa o arquivo agora. */
  onDownload?: (m: ChatMessage) => void;
  onStar: (m: ChatMessage) => void;
  /** Mensagem que não saiu: tentar de novo ou descartar. */
  onRetry: (m: ChatMessage) => void;
  onDiscard: (m: ChatMessage) => void;
  onEdit: (m: ChatMessage) => void;
  onDeleteForMe: (m: ChatMessage) => void;
  /** Liga a seleção de várias (ou marca/desmarca esta, quando já está selecionando). */
  onSelect: (m: ChatMessage) => void;
  onTranscribe: (m: ChatMessage) => void;
}

/** Tipos que dá para encaminhar (o servidor confere de novo). */
export const FORWARDABLE: ChatMessage['type'][] = ['texto', 'imagem', 'video', 'audio', 'documento'];

function Menu({ children, onClose, out, up }: { children: ReactNode; onClose: () => void; out: boolean; up: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: MouseEvent | TouchEvent) => !box.current?.contains(e.target as Node) && onClose();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  return (
    <div
      ref={box}
      role="menu"
      className={`absolute ${up ? 'bottom-7' : 'top-7'} z-30 w-56 rounded-2xl bg-white p-1.5 text-tinta shadow-float ring-1 ring-linha ${out ? 'right-1' : 'left-1'}`}
    >
      {children}
    </div>
  );
}

const itemCls = 'flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-[14px] hover:bg-tinta/[0.05]';

export function MessageBubble({
  m,
  first,
  contactName,
  features,
  search,
  flash,
  actions,
  selecting = false,
  selected = false,
  group = false,
}: {
  m: ChatMessage;
  /** Primeira de uma sequência do mesmo lado: ganha o "rabinho". */
  first: boolean;
  contactName: string;
  features: WhatsAppStatus['features'] | undefined;
  search: string;
  /** Pisca quando a conversa pula até ela (citação/busca). */
  flash: boolean;
  actions: BubbleActions;
  /** Modo "selecionar várias": tocar marca/desmarca. */
  selecting?: boolean;
  selected?: boolean;
  /** Conversa de grupo: mostra quem mandou. */
  group?: boolean;
}) {
  const [menu, setMenu] = useState(false);
  const [moreEmojis, setMoreEmojis] = useState(false);
  const press = useRef<number | undefined>(undefined);
  const bubble = useRef<HTMLDivElement>(null);
  const [up, setUp] = useState(false);
  // Perto do fim da tela o menu abre para cima, para não ficar cortado.
  const openMenu = () => {
    const r = bubble.current?.getBoundingClientRect();
    setUp(!!r && r.top > window.innerHeight - 380);
    setMenu(true);
  };
  const out = m.direction === 'out';
  const canDelete =
    out &&
    !m.deleted &&
    features?.deleteForEveryone &&
    m.status !== 'falhou' &&
    m.status !== 'pendente' &&
    Date.now() - new Date(m.createdAt).getTime() < DELETE_WINDOW_HOURS * 3600_000;
  const canReact = features?.react && !m.deleted && m.status !== 'falhou' && m.status !== 'pendente';
  const canEdit =
    out &&
    !m.deleted &&
    features?.edit &&
    (m.type === 'texto' || ((m.type === 'imagem' || m.type === 'video') && !!m.body)) &&
    m.status !== 'falhou' &&
    m.status !== 'pendente' &&
    Date.now() - new Date(m.createdAt).getTime() < EDIT_WINDOW_MINUTES * 60_000;
  const reactions = [m.reactions.in, m.reactions.out].filter(Boolean) as string[];
  const delivery = out && m.sentBy ? deliverySeconds(m) : null;

  const close = () => setMenu(false);
  // Contato e localização viram cartões; figurinha aparece solta, sem balão (como no WhatsApp).
  const special = m.type === 'contato' || m.type === 'localizacao';
  const sticker = m.type === 'figurinha' && !!m.media && !m.deleted;
  // Largura reservada no fim do texto para a hora (e nome/tempo de entrega) não encostar.
  const timeSpace = out ? (m.sentBy ? (delivery ? 'w-[9.5rem]' : 'w-[7rem]') : 'w-[5rem]') : 'w-[3.25rem]';

  return (
    <div
      id={`msg-${m.id}`}
      onClick={selecting ? () => actions.onSelect(m) : undefined}
      className={`flex items-center gap-2 ${out ? 'justify-end' : 'justify-start'} ${first ? 'mt-2' : ''} ${reactions.length ? 'mb-3.5' : ''} ${
        selecting ? `-mx-2 cursor-pointer rounded-lg px-2 ${selected ? 'bg-bordo/10' : 'hover:bg-tinta/[0.03]'}` : ''
      }`}
    >
      {selecting && (
        <span
          role="checkbox"
          aria-checked={selected}
          aria-label="Selecionar mensagem"
          className={`order-first flex size-5 shrink-0 items-center justify-center rounded border-2 ${selected ? 'border-bordo bg-bordo text-white' : 'border-tinta/30 bg-white'}`}
        >
          {selected && <Check className="size-3.5" strokeWidth={3} />}
        </span>
      )}
      <div
        ref={bubble}
        className={`privado group relative flex max-w-[85%] flex-col rounded-[14px] px-2.5 pt-1.5 pb-1 transition sm:max-w-[65%] ${
          sticker ? '' : `shadow-[0_1px_0.5px_rgba(31,26,28,0.13)] ${out ? 'bg-bordo text-white' : 'bg-white text-tinta'}`
        } ${first && !sticker ? (out ? 'rounded-tr-[4px]' : 'rounded-tl-[4px]') : ''} ${m.status === 'falhou' ? 'ring-2 ring-bordo/40' : ''} ${
          flash ? 'animate-[pulse_0.6s_ease-in-out_2]' : ''
        }`}
        onContextMenu={(e) => {
          e.preventDefault();
          if (!selecting) openMenu();
        }}
        // Celular: segurar o dedo na mensagem abre o menu, como no WhatsApp.
        onTouchStart={() => {
          if (selecting) return;
          press.current = window.setTimeout(() => {
            navigator.vibrate?.(15);
            openMenu();
          }, 450);
        }}
        onTouchEnd={() => window.clearTimeout(press.current)}
        onTouchMove={() => window.clearTimeout(press.current)}
      >
        {/* Rabinho da primeira mensagem do grupo, como no WhatsApp. */}
        {first && !sticker && (
          <svg
            viewBox="0 0 8 13"
            aria-hidden
            className={`absolute top-0 h-[13px] w-2 ${out ? '-right-2 text-bordo' : '-left-2 -scale-x-100 text-white'}`}
          >
            <path fill="currentColor" d="M0 0h8L1.5 9.5C1 10.4 0 10 0 9z" />
          </svg>
        )}

        <button
          type="button"
          aria-label="Opções da mensagem"
          onClick={() => (menu ? setMenu(false) : openMenu())}
          hidden={selecting}
          className={`absolute top-1 right-1 z-10 flex size-6 items-center justify-center rounded-full opacity-0 transition group-hover:opacity-100 focus:opacity-100 ${
            out ? 'bg-bordo text-white/80' : 'bg-white text-tinta/50'
          }`}
        >
          <ChevronDown className="size-4" />
        </button>

        {m.deleted ? (
          <p className={`flex items-center gap-1.5 text-[14px] italic ${out ? 'text-white/70' : 'text-tinta/50'}`}>
            <Ban className="size-4" /> {out ? 'Você apagou esta mensagem' : 'Esta mensagem foi apagada'}
          </p>
        ) : (
          <>
            {group && !out && m.sender && (
              <p className="mb-0.5 text-[12.5px] font-semibold text-rosa">
                {m.sender.name ?? m.sender.phone}
                {m.sender.name && m.sender.phone && <span className="ml-1.5 font-normal text-tinta/40">{m.sender.phone}</span>}
              </p>
            )}
            {m.forwarded && (
              <p className={`mb-0.5 flex items-center gap-1 text-[12px] italic ${out ? 'text-white/65' : 'text-tinta/50'}`}>
                <Forward className="size-3.5" /> Encaminhada
              </p>
            )}
            {m.viewOnce && (
              <p className={`mb-1 flex items-center gap-1.5 text-[12.5px] font-medium ${out ? 'text-white/80' : 'text-tinta/60'}`}>
                <span className="flex size-4 items-center justify-center rounded-full border border-current text-[9px] font-bold">1</span> Visualização única
              </p>
            )}
            {m.replyTo && <Quote m={m} contactName={contactName} onJump={actions.onJump} />}
            {m.media && <MessageMedia m={m} onOpen={actions.onOpenMedia} />}
            {m.mediaPending && !m.media && (
              <button
                type="button"
                onClick={() => actions.onDownload?.(m)}
                className={`-mx-1 mb-1 flex items-center gap-2 rounded-xl px-3 py-2.5 text-left text-[13.5px] font-medium ${out ? 'bg-white/10 hover:bg-white/15' : 'bg-fundo hover:bg-rosa-claro/30'}`}
              >
                <Download className="size-4 shrink-0" /> Baixar {MESSAGE_TYPE_PLACEHOLDER[m.type].replace(/[[\]]/g, '') || 'arquivo'} (mensagem antiga)
              </button>
            )}
            {m.linkPreview && (
              <a
                href={m.linkPreview.url}
                target="_blank"
                rel="noreferrer noopener"
                className={`-mx-1 mb-1 block rounded-[10px] border-l-4 px-2.5 py-1.5 ${out ? 'border-rosa-claro bg-white/10' : 'border-rosa bg-fundo'}`}
              >
                <span className="line-clamp-2 block text-[13px] font-semibold">{m.linkPreview.title}</span>
                {m.linkPreview.description && <span className={`line-clamp-2 block text-[12px] ${out ? 'text-white/75' : 'text-tinta/60'}`}>{m.linkPreview.description}</span>}
                <span className={`block truncate text-[11px] ${out ? 'text-white/55' : 'text-tinta/45'}`}>{m.linkPreview.url.replace(/^https?:\/\//, '')}</span>
              </a>
            )}
            {!m.media && !m.mediaPending && m.type !== 'texto' && !m.body && (
              <p className="text-[14px] italic opacity-70">{MESSAGE_TYPE_PLACEHOLDER[m.type]}</p>
            )}
            {m.type === 'audio' && m.transcript && (
              <p className={`mb-1 rounded-lg px-2 py-1 text-[13px] italic ${out ? 'bg-white/10 text-white/85' : 'bg-fundo text-tinta/75'}`}>“{m.transcript}”</p>
            )}
            {m.type === 'audio' && m.media && !m.transcript && features?.transcribe && (
              <button
                type="button"
                onClick={() => actions.onTranscribe(m)}
                className={`mb-1 flex items-center gap-1 self-start rounded-full px-2 py-0.5 text-[12px] font-medium ${out ? 'text-white/80 hover:bg-white/10' : 'text-bordo hover:bg-bordo/[0.06]'}`}
              >
                <ScrollText className="size-3.5" /> Transcrever
              </button>
            )}
            {m.type === 'contato' && <ContactCard m={m} />}
            {m.type === 'localizacao' && <LocationCard m={m} />}
            {m.body && !special && (
              <p className="whitespace-pre-wrap break-words text-[14.5px] leading-[1.35]">
                <RichText text={m.body} term={search} out={out} />
                {/* Espaço reservado para a hora não encostar no texto. */}
                <span className={`inline-block ${timeSpace}`} aria-hidden />
                {m.editedAt && <span className="inline-block w-[3.25rem]" aria-hidden />}
              </p>
            )}
          </>
        )}

        <p
          className={`flex items-center gap-1 self-end text-[11px] leading-none ${m.body && !m.deleted && !special ? '-mt-3.5' : 'mt-1'} ${
            sticker ? 'w-fit self-end rounded-full bg-tinta/40 px-2 py-1 text-white' : out ? 'text-white/65' : 'text-tinta/45'
          }`}
        >
          {m.starred && <Star className="size-3 fill-current" aria-label="Favoritada" />}
          {out && m.viaPhone && <Smartphone className="size-3" aria-label="Enviada pelo celular" />}
          {out && m.automation && (
            <span className="inline-flex items-center gap-0.5" title="Enviada por automação">
              <Bot className="size-3" /> Automático ·
            </span>
          )}
          {out && m.sentBy && <span>{m.sentBy.name.split(' ')[0]} ·</span>}
          {m.editedAt && !m.deleted && <span>editada ·</span>}
          {hourOf(m.createdAt)}
          {out && !m.deleted && <StatusIcon status={m.status} />}
          {delivery && <span title="Tempo até chegar no celular da cliente">· {delivery}</span>}
        </p>
        {m.status === 'falhou' && (
          <div className="mt-1.5 flex flex-wrap items-center justify-end gap-1.5 text-[11px] font-medium">
            <span className="mr-auto">{m.queued ? '⏳ Na fila: sai quando o WhatsApp reconectar' : 'Não enviada'}</span>
            <button
              type="button"
              hidden={m.queued}
              onClick={() => actions.onRetry(m)}
              className="rounded-full bg-white px-2.5 py-1 text-[12px] font-semibold text-bordo shadow-sm hover:bg-rosa-claro/40"
            >
              ↻ Tentar de novo
            </button>
            <button
              type="button"
              onClick={() => actions.onDiscard(m)}
              className="rounded-full px-2 py-1 text-[12px] opacity-80 hover:bg-white/15 hover:opacity-100"
            >
              Descartar
            </button>
          </div>
        )}

        {reactions.length > 0 && (
          <span
            className={`absolute -bottom-3.5 flex items-center gap-0.5 rounded-full bg-white px-1.5 py-0.5 text-[13px] shadow ring-1 ring-linha ${out ? 'right-2' : 'left-2'}`}
            aria-label={`Reações: ${reactions.join(' ')}`}
          >
            {reactions.join('')}
          </span>
        )}

        {menu && (
          <Menu onClose={close} out={out} up={up}>
            {canReact && (
              <div className="mb-1 flex justify-between border-b border-linha/70 px-1 pb-1.5">
                {QUICK_REACTIONS.map((e) => (
                  <button
                    key={e}
                    type="button"
                    aria-label={`Reagir com ${e}`}
                    onClick={() => {
                      actions.onReact(m, m.reactions.out === e ? '' : e);
                      close();
                    }}
                    className={`flex size-8 items-center justify-center rounded-full text-lg transition hover:scale-125 ${
                      m.reactions.out === e ? 'bg-rosa-claro/40' : ''
                    }`}
                  >
                    {e}
                  </button>
                ))}
                <button
                  type="button"
                  aria-label="Mais emojis para reagir"
                  onClick={() => (setMoreEmojis(true), close())}
                  className="flex size-8 items-center justify-center rounded-full bg-tinta/[0.06] text-tinta/60 transition hover:scale-110"
                >
                  <Plus className="size-4" />
                </button>
              </div>
            )}
            <button type="button" role="menuitem" className={itemCls} onClick={() => (actions.onInfo(m), close())}>
              <Info className="size-4 text-tinta/60" /> Dados da mensagem
            </button>
            {!m.deleted && (
              <button type="button" role="menuitem" className={itemCls} onClick={() => (actions.onReply(m), close())}>
                <Reply className="size-4 text-tinta/60" /> Responder
              </button>
            )}
            {!m.deleted && FORWARDABLE.includes(m.type) && (
              <button type="button" role="menuitem" className={itemCls} onClick={() => (actions.onForward(m), close())}>
                <Forward className="size-4 text-tinta/60" /> Encaminhar
              </button>
            )}
            {canEdit && (
              <button type="button" role="menuitem" className={itemCls} onClick={() => (actions.onEdit(m), close())}>
                <Pencil className="size-4 text-tinta/60" /> Editar
              </button>
            )}
            <button type="button" role="menuitem" className={itemCls} onClick={() => (actions.onSelect(m), close())}>
              <CheckSquare className="size-4 text-tinta/60" /> Selecionar
            </button>
            {!m.deleted && m.pinned && (
              <button type="button" role="menuitem" className={itemCls} onClick={() => (actions.onPin(m), close())}>
                <Pin className="size-4 text-tinta/60" /> Desafixar
              </button>
            )}
            {!m.deleted && !m.pinned && (
              <div className="px-3 py-1.5">
                <p className="mb-1 flex items-center gap-3 text-[14px]">
                  <Pin className="size-4 text-tinta/60" /> Fixar por
                </p>
                <div className="flex gap-1 pl-7">
                  {PIN_OPTIONS.map((o) => (
                    <button
                      key={o.seconds}
                      type="button"
                      role="menuitem"
                      onClick={() => (actions.onPin(m, o.seconds), close())}
                      className="rounded-full bg-tinta/[0.06] px-2 py-1 text-[12px] hover:bg-rosa-claro/40"
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {!m.deleted && (
              <button type="button" role="menuitem" className={itemCls} onClick={() => (actions.onStar(m), close())}>
                <Star className="size-4 text-tinta/60" /> {m.starred ? 'Desfavoritar' : 'Favoritar'}
              </button>
            )}
            {!m.deleted && m.body && (
              <button
                type="button"
                role="menuitem"
                className={itemCls}
                onClick={() => {
                  void navigator.clipboard?.writeText(m.body);
                  close();
                }}
              >
                <Copy className="size-4 text-tinta/60" /> Copiar texto
              </button>
            )}
            {m.media && (
              <a role="menuitem" className={itemCls} href={m.media.url} download={m.media.name ?? undefined} onClick={close}>
                <Download className="size-4 text-tinta/60" /> Baixar arquivo
              </a>
            )}
            <button type="button" role="menuitem" className={itemCls} onClick={() => (actions.onDeleteForMe(m), close())}>
              <Eraser className="size-4 text-tinta/60" /> Apagar para mim
            </button>
            {canDelete && (
              <button type="button" role="menuitem" className={`${itemCls} text-bordo`} onClick={() => (actions.onDelete(m), close())}>
                <Trash2 className="size-4" /> Apagar para todos
              </button>
            )}
          </Menu>
        )}
        {moreEmojis && (
          <EmojiPicker
            className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2"
            onClose={() => setMoreEmojis(false)}
            onPick={(e) => {
              actions.onReact(m, m.reactions.out === e ? '' : e);
              setMoreEmojis(false);
            }}
          />
        )}
      </div>
    </div>
  );
}
