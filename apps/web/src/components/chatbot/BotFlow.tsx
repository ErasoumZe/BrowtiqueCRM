import {
  BOT_ACTION_LABELS,
  BOT_ACTIONS,
  BOT_MAX_DEPTH,
  BOT_SIM_START,
  simulateBot,
  type BotAction,
  type BotKeyword,
  type BotOption,
  type BotSimReply,
  type BotSimState,
  type ChatbotSettings,
  type QuickReply,
  type AiStatus,
  type BotMode,
  BOT_MODES,
  BOT_MODE_LABELS,
} from '@browtique/shared';
import {
  ArrowDown,
  ArrowUp,
  CalendarPlus,
  Headset,
  KeyRound,
  ListTree,
  Maximize2,
  MessageSquareText,
  Minus,
  Play,
  Plus,
  RotateCcw,
  Send,
  Tag,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../../api';
import { useCatalog } from '../../catalog';
import { Block } from './FlowBlock';
import { GuidedBoard, GuidedPanel, type GuidedBlockId } from './GuidedFlow';
import { TemplateField } from '../../pages/AutomationsPage';
import { Select } from '../Modal';
import { Button, Field, Segmented } from '../ui';

const NAME_ONLY = ['#primeiroNome', '#nome'];

/** Bloco selecionado: o início, uma opção (caminho de números), as palavras-chave ou uma delas. */
type Selected =
  { kind: 'inicio' } | { kind: 'opcao'; path: number[] } | { kind: 'palavras' } | { kind: 'palavra'; index: number } | { kind: 'etapa'; step: GuidedBlockId };

const ACTION_LOOK: Record<BotAction, { icon: ReactNode; chip: string; short: string }> = {
  texto: {
    icon: <MessageSquareText className="size-4" />,
    chip: 'bg-rosa-claro/40 text-bordo',
    short: 'Texto',
  },
  submenu: {
    icon: <ListTree className="size-4" />,
    chip: 'bg-bordo text-white',
    short: 'Submenu',
  },
  agendar: {
    icon: <CalendarPlus className="size-4" />,
    chip: 'bg-emerald-100 text-emerald-800',
    short: 'Agendar',
  },
  precos: {
    icon: <Tag className="size-4" />,
    chip: 'bg-amber-100 text-amber-800',
    short: 'Valores',
  },
  atendente: {
    icon: <Headset className="size-4" />,
    chip: 'bg-sky-100 text-sky-800',
    short: 'Atendente',
  },
};

const newOption = (): BotOption => ({
  label: 'Nova opção',
  action: 'texto',
  text: '',
  quickReplyId: null,
  options: [],
});

/** Opção no caminho (ex.: [1, 0] = 2ª opção do menu → 1ª do submenu). */
function getAt(options: BotOption[], path: number[]): BotOption | undefined {
  let list = options;
  let found: BotOption | undefined;
  for (const i of path) {
    found = list[i];
    if (!found) return undefined;
    list = found.options;
  }
  return found;
}

/** Troca a lista de irmãos do caminho (a lista onde a opção está). */
function updateSiblings(options: BotOption[], parent: number[], fn: (list: BotOption[]) => BotOption[]): BotOption[] {
  if (parent.length === 0) return fn(options);
  const [head, ...rest] = parent;
  return options.map((o, i) => (i === head ? { ...o, options: updateSiblings(o.options, rest, fn) } : o));
}

function siblingsOf(options: BotOption[], path: number[]): BotOption[] {
  const parent = path.slice(0, -1);
  return parent.length ? (getAt(options, parent)?.options ?? []) : options;
}

function summary(o: BotOption, replies: QuickReply[]): string {
  if (o.action === 'texto') {
    if (o.quickReplyId) return `Resposta rápida /${replies.find((r) => r.id === o.quickReplyId)?.shortcut ?? '…'}`;
    return o.text || 'Escreva a resposta';
  }
  if (o.action === 'submenu') return o.text || `${o.options.length} opções`;
  if (o.action === 'agendar') return 'Mostra os horários livres e marca na agenda';
  if (o.action === 'precos') return 'Lista de serviços e valores do cadastro';
  return 'Chama uma das meninas';
}

/** Filhos ligados ao bloco por setas (árvore da esquerda para a direita). */
function Branches({ children }: { children: ReactNode[] }) {
  if (!children.length) return null;
  return (
    <div className="flex items-center">
      <div className="h-px w-6 bg-tinta/25" />
      <div className="flex flex-col gap-3">
        {children.map((child, i) => {
          const first = i === 0;
          const last = i === children.length - 1;
          return (
            <div key={i} className="relative flex items-center pl-7">
              {children.length > 1 && (
                <span className={`absolute left-0 w-px bg-tinta/25 ${first ? 'top-1/2 -bottom-1.5' : last ? '-top-1.5 bottom-1/2' : '-top-1.5 -bottom-1.5'}`} />
              )}
              <span className="absolute top-1/2 left-0 h-px w-6 bg-tinta/25" />
              <span className="absolute top-1/2 left-[19px] -mt-[4px] border-y-[4px] border-l-[7px] border-y-transparent border-l-tinta/35" />
              {child}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function OptionTree({
  options,
  parent,
  selected,
  onSelect,
  replies,
}: {
  options: BotOption[];
  parent: number[];
  selected: Selected;
  onSelect: (s: Selected) => void;
  replies: QuickReply[];
}) {
  return (
    <Branches>
      {options.map((o, i) => {
        const path = [...parent, i];
        const isSel = selected.kind === 'opcao' && selected.path.join('.') === path.join('.');
        const look = ACTION_LOOK[o.action];
        return (
          <div key={i} className="flex items-center">
            <Block
              selected={isSel}
              onSelect={() => onSelect({ kind: 'opcao', path })}
              badge={String(i + 1)}
              chip={look.chip}
              icon={look.icon}
              title={o.label || 'Sem nome'}
              text={summary(o, replies)}
              invalid={(o.action === 'texto' && !o.text && !o.quickReplyId) || !o.label.trim()}
            />
            {o.action === 'submenu' && <OptionTree options={o.options} parent={path} selected={selected} onSelect={onSelect} replies={replies} />}
          </div>
        );
      })}
    </Branches>
  );
}

/** Texto do WhatsApp com *negrito*. */
function Bubble({ reply, mine }: { reply: BotSimReply; mine?: boolean }) {
  if (reply.note)
    return <p className="mx-auto max-w-[90%] rounded-xl bg-tinta/[0.05] px-3 py-1.5 text-center text-[12px] text-tinta/60 italic">{reply.text}</p>;
  const parts = reply.text.split(/(\*[^*\n]+\*)/g);
  return (
    <p
      className={`max-w-[85%] rounded-2xl px-3 py-2 text-[13.5px] leading-snug whitespace-pre-wrap shadow-sm ${
        mine ? 'ml-auto rounded-br-md bg-[#d9fdd3]' : 'rounded-bl-md bg-white'
      }`}
    >
      {parts.map((p, i) => (p.startsWith('*') && p.endsWith('*') && p.length > 2 ? <b key={i}>{p.slice(1, -1)}</b> : p))}
    </p>
  );
}

function Simulator({ settings, replies, services }: { settings: ChatbotSettings; replies: QuickReply[]; services: { id: string; name: string }[] }) {
  const [log, setLog] = useState<{ reply: BotSimReply; mine?: boolean }[]>([]);
  const [state, setState] = useState<BotSimState>(BOT_SIM_START);
  const [text, setText] = useState('');
  const [outside, setOutside] = useState(false);
  // Só a caixinha da conversa rola (scrollIntoView rolava a página inteira para o topo).
  const box = useRef<HTMLDivElement>(null);

  const send = (msg: string) => {
    if (!msg.trim()) return;
    const r = simulateBot(settings, state, msg, {
      outsideHours: outside,
      replyTitle: (id) => replies.find((q) => q.id === id)?.title ?? 'escolhida',
      services,
    });
    setLog((l) => [...l, { reply: { text: msg }, mine: true }, ...r.replies.map((reply) => ({ reply }))]);
    setState(r.state);
    setText('');
    setTimeout(() => box.current?.scrollTo({ top: box.current.scrollHeight, behavior: 'smooth' }), 30);
  };
  const restart = () => {
    setLog([]);
    setState(BOT_SIM_START);
  };

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-[13px] text-tinta/70">
          <input type="checkbox" checked={outside} onChange={(e) => setOutside(e.target.checked)} className="accent-bordo" />
          Fora do horário
        </label>
        <button
          type="button"
          onClick={restart}
          className="flex items-center gap-1 rounded-full px-2.5 py-1 text-[13px] font-medium text-bordo hover:bg-bordo/[0.06]"
        >
          <RotateCcw className="size-3.5" /> Recomeçar
        </button>
      </div>
      <div ref={box} className="h-[340px] space-y-2 overflow-y-auto rounded-2xl bg-[#efeae2] p-3" aria-label="Conversa de teste">
        {log.length === 0 && (
          <p className="pt-24 text-center text-[13px] text-tinta/50">
            Escreva como se fosse a cliente ("oi", "1", "menu"…).
            <br />
            Nada é enviado de verdade.
          </p>
        )}
        {log.map((m, i) => (
          <Bubble key={i} reply={m.reply} mine={m.mine} />
        ))}
      </div>
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <input
          aria-label="Mensagem da cliente (teste)"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={state.started ? 'Responda com o número…' : 'oi'}
          className="h-10 min-w-0 flex-1 rounded-full border border-linha bg-white px-4 text-sm outline-none focus:border-rosa"
        />
        <Button type="submit" aria-label="Enviar no teste" disabled={!text.trim()}>
          <Send className="size-4" />
        </Button>
      </form>
      <p className="mt-2 text-[12px] text-tinta/45">Usa o fluxo como está na tela, mesmo antes de salvar.</p>
    </div>
  );
}

export function BotFlow({
  settings: s,
  set,
  save,
  dirty,
  replies,
  ReplyPicker,
}: {
  settings: ChatbotSettings;
  set: (patch: Partial<ChatbotSettings>) => void;
  save: () => void;
  dirty: boolean;
  replies: QuickReply[];
  ReplyPicker: (p: {
    text: string;
    quickReplyId: string | null;
    replies: QuickReply[];
    onChange: (v: { text: string; quickReplyId: string | null }) => void;
    label: string;
  }) => ReactNode;
}) {
  const [selected, setSelected] = useState<Selected>(s.mode === 'guiada' ? { kind: 'etapa', step: 'saudacao' } : { kind: 'inicio' });
  const { catalog } = useCatalog();
  const services = (catalog?.services ?? []).filter((x) => x.active).map((x) => ({ id: x.id, name: x.name }));
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);
  useEffect(() => {
    api<AiStatus>('/ai/status').then(setAiStatus, () => {});
  }, []);
  const guided = s.mode === 'guiada';
  const [side, setSide] = useState<'bloco' | 'testar'>('bloco');
  const [zoom, setZoom] = useState(1);
  const [newWords, setNewWords] = useState('');
  const board = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);

  const select = (sel: Selected) => {
    setSelected(sel);
    setSide('bloco');
  };
  const setOptions = (options: BotOption[]) => set({ options });
  const patchOption = (path: number[], patch: Partial<BotOption>) =>
    setOptions(updateSiblings(s.options, path.slice(0, -1), (list) => list.map((o, i) => (i === path.at(-1) ? { ...o, ...patch } : o))));
  const setKeyword = (i: number, patch: Partial<BotKeyword>) =>
    set({
      keywords: s.keywords.map((k, j) => (j === i ? { ...k, ...patch } : k)),
    });

  const addOption = (parent: number[]) => {
    const list = parent.length ? (getAt(s.options, parent)?.options ?? []) : s.options;
    if (list.length >= 9) return;
    setOptions(updateSiblings(s.options, parent, (l) => [...l, newOption()]));
    select({ kind: 'opcao', path: [...parent, list.length] });
  };

  // ----- Painel do bloco escolhido -----
  let panel: ReactNode;
  if (selected.kind === 'etapa') {
    panel = <GuidedPanel step={selected.step} settings={s} set={set} aiStatus={aiStatus} />;
  } else if (selected.kind === 'inicio') {
    panel = (
      <>
        <h3 className="mb-1 font-semibold">Início da conversa</h3>
        <p className="mb-4 text-[13px] text-tinta/55">A primeira mensagem do robô, seguida do menu com as opções.</p>
        <TemplateField
          label="Boas-vindas (conversa nova)"
          value={s.welcomeText}
          onChange={(welcomeText) => set({ welcomeText })}
          variables={NAME_ONLY}
          rows={3}
        />
        <TemplateField
          label="Fora do horário"
          value={s.outsideHoursText}
          onChange={(outsideHoursText) => set({ outsideHoursText })}
          variables={NAME_ONLY}
          rows={3}
        />
        <Button variant="ghost" disabled={s.options.length >= 9} onClick={() => addOption([])}>
          <Plus className="size-4" /> Opção no menu
        </Button>
      </>
    );
  } else if (selected.kind === 'opcao') {
    const path = selected.path;
    const o = getAt(s.options, path);
    const siblings = siblingsOf(s.options, path);
    const index = path.at(-1)!;
    const parent = path.slice(0, -1);
    if (!o) {
      panel = <p className="text-sm text-tinta/55">Escolha um bloco no quadro.</p>;
    } else {
      const move = (d: -1 | 1) => {
        setOptions(
          updateSiblings(s.options, parent, (list) => {
            const next = [...list];
            const [item] = next.splice(index, 1);
            next.splice(index + d, 0, item!);
            return next;
          }),
        );
        setSelected({ kind: 'opcao', path: [...parent, index + d] });
      };
      const remove = () => {
        setOptions(updateSiblings(s.options, parent, (list) => list.filter((_, i) => i !== index)));
        setSelected(parent.length ? { kind: 'opcao', path: parent } : { kind: 'inicio' });
      };
      const actions = BOT_ACTIONS.filter((a) => a !== 'submenu' || path.length < BOT_MAX_DEPTH);
      panel = (
        <>
          <div className="mb-3 flex items-center gap-2">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-bordo text-sm font-semibold text-white">{index + 1}</span>
            <h3 className="min-w-0 flex-1 truncate font-semibold">
              {parent.length ? `Opção do submenu "${getAt(s.options, parent)?.label}"` : 'Opção do menu'}
            </h3>
            <button
              type="button"
              aria-label="Subir"
              disabled={index === 0}
              onClick={() => move(-1)}
              className="rounded-lg p-1.5 text-tinta/50 hover:bg-fundo disabled:opacity-30"
            >
              <ArrowUp className="size-4" />
            </button>
            <button
              type="button"
              aria-label="Descer"
              disabled={index === siblings.length - 1}
              onClick={() => move(1)}
              className="rounded-lg p-1.5 text-tinta/50 hover:bg-fundo disabled:opacity-30"
            >
              <ArrowDown className="size-4" />
            </button>
            <button
              type="button"
              aria-label="Apagar bloco"
              disabled={siblings.length === 1}
              title={siblings.length === 1 ? 'O menu precisa de pelo menos uma opção' : undefined}
              onClick={remove}
              className="rounded-lg p-1.5 text-tinta/50 hover:bg-fundo hover:text-rose-700 disabled:opacity-30"
            >
              <Trash2 className="size-4" />
            </button>
          </div>
          <Field
            label="Nome da opção (o que a cliente lê no menu)"
            value={o.label}
            maxLength={60}
            onChange={(e) => patchOption(path, { label: e.target.value })}
          />
          <Select
            label="O que acontece"
            value={o.action}
            onChange={(e) => {
              const action = e.target.value as BotAction;
              patchOption(path, {
                action,
                ...(action === 'submenu' && o.options.length === 0 ? { options: [{ ...newOption(), label: 'Opção' }] } : {}),
              });
            }}
          >
            {actions.map((a) => (
              <option key={a} value={a}>
                {BOT_ACTION_LABELS[a]}
              </option>
            ))}
          </Select>
          {o.action === 'texto' && (
            <ReplyPicker label="Resposta" text={o.text} quickReplyId={o.quickReplyId} replies={replies} onChange={(v) => patchOption(path, v)} />
          )}
          {o.action === 'submenu' && (
            <>
              <Field
                label="Frase antes das opções (opcional)"
                placeholder="Sobre qual procedimento?"
                value={o.text}
                onChange={(e) => patchOption(path, { text: e.target.value })}
              />
              <Button variant="ghost" disabled={o.options.length >= 9} onClick={() => addOption(path)}>
                <Plus className="size-4" /> Opção dentro deste submenu
              </Button>
              <p className="mt-2 text-[12px] text-tinta/45">No submenu, a cliente responde "0" para voltar.</p>
            </>
          )}
          {o.action === 'agendar' && (
            <p className="mb-3 text-[13px] text-tinta/60">
              O robô pergunta o serviço, mostra os próximos horários livres, pede nome e nascimento e marca na agenda.
            </p>
          )}
          {o.action === 'precos' && <p className="mb-3 text-[13px] text-tinta/60">Manda a lista de serviços com os valores de Serviços e horários.</p>}
          {o.action === 'atendente' && (
            <p className="mb-3 text-[13px] text-tinta/60">Manda a mensagem "Chamou a equipe", avisa no sino e o robô fica quieto nessa conversa.</p>
          )}
          <div className="mt-4 border-t border-linha pt-3">
            <Button variant="quiet" disabled={siblings.length >= 9} onClick={() => addOption(parent)}>
              <Plus className="size-4" /> Opção abaixo desta
            </Button>
          </div>
        </>
      );
    }
  } else if (selected.kind === 'palavras') {
    panel = (
      <>
        <h3 className="mb-1 font-semibold">Palavras-chave</h3>
        <p className="mb-4 text-[13px] text-tinta/55">
          Respondem na hora quando a mensagem tem a palavra, mesmo fora do menu (sem acento, maiúscula ou minúscula).
        </p>
        <Field
          label="Nova palavra-chave (separe por vírgula)"
          placeholder="ex.: pix, chave pix"
          value={newWords}
          onChange={(e) => setNewWords(e.target.value)}
        />
        <Button
          variant="ghost"
          disabled={!newWords.trim() || s.keywords.length >= 50}
          onClick={() => {
            set({
              keywords: [
                ...s.keywords,
                {
                  words: newWords
                    .split(',')
                    .map((w) => w.trim())
                    .filter(Boolean),
                  text: '',
                  quickReplyId: null,
                },
              ],
            });
            setNewWords('');
            select({ kind: 'palavra', index: s.keywords.length });
          }}
        >
          <Plus className="size-4" /> Adicionar
        </Button>
      </>
    );
  } else {
    const k = s.keywords[selected.index];
    panel = !k ? (
      <p className="text-sm text-tinta/55">Escolha um bloco no quadro.</p>
    ) : (
      <>
        <div className="mb-3 flex items-center gap-2">
          <h3 className="min-w-0 flex-1 font-semibold">Palavra-chave</h3>
          <button
            type="button"
            aria-label="Apagar palavra-chave"
            onClick={() => {
              set({
                keywords: s.keywords.filter((_, j) => j !== selected.index),
              });
              setSelected({ kind: 'palavras' });
            }}
            className="rounded-lg p-1.5 text-tinta/50 hover:bg-fundo hover:text-rose-700"
          >
            <Trash2 className="size-4" />
          </button>
        </div>
        <Field
          label="Palavras (separe por vírgula)"
          value={k.words.join(', ')}
          onChange={(e) =>
            setKeyword(selected.index, {
              words: e.target.value
                .split(',')
                .map((w) => w.trim())
                .filter(Boolean),
            })
          }
        />
        <ReplyPicker label="Resposta" text={k.text} quickReplyId={k.quickReplyId} replies={replies} onChange={(v) => setKeyword(selected.index, v)} />
      </>
    );
  }

  return (
    <>
      <div className="card mb-5 flex flex-wrap items-center gap-3 p-4">
        <span className="text-sm font-medium">Tipo de atendimento</span>
        <Segmented
          label="Tipo de atendimento"
          value={s.mode}
          onChange={(mode: BotMode) => {
            set({ mode });
            setSelected(mode === 'guiada' ? { kind: 'etapa', step: 'saudacao' } : { kind: 'inicio' });
          }}
          options={BOT_MODES.map((m) => ({ value: m, label: BOT_MODE_LABELS[m] }))}
        />
        <p className="min-w-0 flex-1 text-[13px] text-tinta/55">
          {guided
            ? 'Uma pergunta de cada vez: nome, serviço, se já é cliente, dia e período, e oferece os horários livres.'
            : 'A cliente responde com o número da opção.'}
        </p>
      </div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="card min-w-0 p-0">
          <div className="flex flex-wrap items-center gap-2 border-b border-linha px-4 py-3">
            <p className="min-w-0 flex-1 text-[13px] text-tinta/55">Toque num bloco para editar. Arraste o fundo para mover o quadro.</p>
            <div className="flex items-center rounded-full bg-tinta/[0.05]">
              <button
                type="button"
                aria-label="Diminuir"
                onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.1).toFixed(1)))}
                className="p-2 text-tinta/60 hover:text-bordo"
              >
                <Minus className="size-4" />
              </button>
              <span className="w-10 text-center text-[12px] tabular-nums">{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                aria-label="Aumentar"
                onClick={() => setZoom((z) => Math.min(1.3, +(z + 0.1).toFixed(1)))}
                className="p-2 text-tinta/60 hover:text-bordo"
              >
                <Plus className="size-4" />
              </button>
              <button type="button" aria-label="Tamanho normal" onClick={() => setZoom(1)} className="p-2 text-tinta/60 hover:text-bordo">
                <Maximize2 className="size-4" />
              </button>
            </div>
            <Button onClick={save} disabled={!dirty}>
              {dirty ? 'Salvar fluxo' : 'Salvo'}
            </Button>
          </div>
          <div
            ref={board}
            aria-label="Quadro do fluxo do robô"
            className="h-[560px] cursor-grab overflow-auto bg-[radial-gradient(circle,rgb(0_0_0/0.07)_1px,transparent_1px)] [background-size:18px_18px] active:cursor-grabbing"
            onPointerDown={(e) => {
              if ((e.target as HTMLElement).closest('.flow-block') || !board.current) return;
              drag.current = {
                x: e.clientX,
                y: e.clientY,
                left: board.current.scrollLeft,
                top: board.current.scrollTop,
              };
              board.current.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (!drag.current || !board.current) return;
              board.current.scrollLeft = drag.current.left - (e.clientX - drag.current.x);
              board.current.scrollTop = drag.current.top - (e.clientY - drag.current.y);
            }}
            onPointerUp={() => (drag.current = null)}
          >
            <div className="w-max space-y-10 p-6" style={{ zoom }}>
              {guided ? (
                <GuidedBoard
                  settings={s}
                  selected={selected.kind === 'etapa' ? selected.step : null}
                  onSelect={(step) => select({ kind: 'etapa', step })}
                  aiReady={Boolean(aiStatus?.configured)}
                />
              ) : (
                <div className="flex items-center">
                  <Block
                    selected={selected.kind === 'inicio'}
                    onSelect={() => select({ kind: 'inicio' })}
                    chip="bg-bordo text-white"
                    icon={<Play className="size-4" />}
                    title="Início"
                    text={s.welcomeText}
                  />
                  <OptionTree options={s.options} parent={[]} selected={selected} onSelect={select} replies={replies} />
                </div>
              )}
              <div className="flex items-center">
                <Block
                  selected={selected.kind === 'palavras'}
                  onSelect={() => select({ kind: 'palavras' })}
                  chip="bg-tinta/10 text-tinta/70"
                  icon={<KeyRound className="size-4" />}
                  title="Palavras-chave"
                  text={s.keywords.length ? `${s.keywords.length} cadastradas · respondem a qualquer momento` : 'Nenhuma ainda · toque para criar'}
                />
                <Branches>
                  {s.keywords.map((k, i) => (
                    <Block
                      key={i}
                      selected={selected.kind === 'palavra' && selected.index === i}
                      onSelect={() => select({ kind: 'palavra', index: i })}
                      chip="bg-tinta/10 text-tinta/70"
                      icon={<KeyRound className="size-4" />}
                      title={k.words.join(', ') || 'Sem palavras'}
                      text={
                        k.quickReplyId ? `Resposta rápida /${replies.find((r) => r.id === k.quickReplyId)?.shortcut ?? '…'}` : k.text || 'Escreva a resposta'
                      }
                      invalid={!k.text && !k.quickReplyId}
                    />
                  ))}
                </Branches>
              </div>
            </div>
          </div>
        </div>

        <aside className="card h-fit p-5 xl:sticky xl:top-4">
          <div className="mb-4">
            <Segmented
              label="Painel do fluxo"
              value={side}
              onChange={setSide}
              options={[
                { value: 'bloco', label: 'Editar bloco' },
                { value: 'testar', label: 'Testar conversa' },
              ]}
            />
          </div>
          {side === 'bloco' ? panel : <Simulator key={s.mode} settings={s} replies={replies} services={services} />}
        </aside>
      </div>
    </>
  );
}
