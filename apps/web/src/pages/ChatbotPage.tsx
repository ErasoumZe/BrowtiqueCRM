import {
  BOT_ACTION_LABELS,
  BOT_ACTIONS,
  BOT_MAX_DEPTH,
  menuText,
  type BotAction,
  type BotKeyword,
  type BotOption,
  type ChatbotSettings,
  type AiSettings,
  type AiStatus,
  type QuickReply,
} from '@browtique/shared';
import { ArrowDown, ArrowUp, Bot, KeyRound, ListOrdered, MessageSquareText, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, errorMessage } from '../api';
import { Select } from '../components/Modal';
import { Alert, Button, Field, PageTitle, Switch } from '../components/ui';
import { Card, TemplateField } from './AutomationsPage';

const NAME_ONLY = ['#primeiroNome', '#nome'];

/** Texto próprio ou resposta rápida (com fotos, várias partes…). */
function ReplyPicker({
  text,
  quickReplyId,
  replies,
  onChange,
  label,
}: {
  text: string;
  quickReplyId: string | null;
  replies: QuickReply[];
  onChange: (v: { text: string; quickReplyId: string | null }) => void;
  label: string;
}) {
  return (
    <>
      <Select label={`${label}: resposta rápida (opcional)`} value={quickReplyId ?? ''} onChange={(e) => onChange({ text, quickReplyId: e.target.value || null })}>
        <option value="">Escrever o texto aqui</option>
        {replies.map((r) => (
          <option key={r.id} value={r.id}>
            /{r.shortcut} · {r.title}
          </option>
        ))}
      </Select>
      {!quickReplyId && <TemplateField label={label} value={text} onChange={(t) => onChange({ text: t, quickReplyId })} variables={NAME_ONLY} rows={3} />}
    </>
  );
}

/** Lista de opções de um menu; "Abrir outro menu" mostra outra lista dentro (até 3 níveis). */
function OptionsEditor({
  options,
  onChange,
  replies,
  depth,
}: {
  options: BotOption[];
  onChange: (next: BotOption[]) => void;
  replies: QuickReply[];
  depth: number;
}) {
  const setOption = (i: number, patch: Partial<BotOption>) => onChange(options.map((o, j) => (j === i ? { ...o, ...patch } : o)));
  const moveOption = (i: number, d: -1 | 1) => {
    const list = [...options];
    const [item] = list.splice(i, 1);
    list.splice(i + d, 0, item!);
    onChange(list);
  };
  const actions = BOT_ACTIONS.filter((a) => a !== 'submenu' || depth < BOT_MAX_DEPTH);
  return (
    <div className="mb-4">
      <ul className="mb-3 space-y-3">
        {options.map((o, i) => (
          <li key={i} className={`rounded-2xl p-4 ${depth % 2 ? 'bg-fundo' : 'bg-white ring-1 ring-linha'}`}>
            <div className="mb-2 flex items-center gap-2">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-bordo text-sm font-semibold text-white">{i + 1}</span>
              <input
                aria-label={`Nome da opção ${i + 1}${depth > 1 ? ` (submenu nível ${depth})` : ''}`}
                value={o.label}
                onChange={(e) => setOption(i, { label: e.target.value })}
                className="h-10 min-w-0 flex-1 rounded-xl border border-linha bg-white px-3 text-[15px] outline-none focus:border-rosa"
              />
              <button type="button" aria-label="Subir" disabled={i === 0} onClick={() => moveOption(i, -1)} className="rounded-lg p-1.5 text-tinta/50 hover:bg-white disabled:opacity-30">
                <ArrowUp className="size-4" />
              </button>
              <button
                type="button"
                aria-label="Descer"
                disabled={i === options.length - 1}
                onClick={() => moveOption(i, 1)}
                className="rounded-lg p-1.5 text-tinta/50 hover:bg-white disabled:opacity-30"
              >
                <ArrowDown className="size-4" />
              </button>
              <button
                type="button"
                aria-label={`Tirar opção ${i + 1}`}
                disabled={options.length === 1}
                onClick={() => onChange(options.filter((_, j) => j !== i))}
                className="rounded-lg p-1.5 text-tinta/50 hover:bg-white hover:text-rose-700 disabled:opacity-30"
              >
                <Trash2 className="size-4" />
              </button>
            </div>
            <Select
              label="O que acontece"
              value={o.action}
              onChange={(e) => {
                const action = e.target.value as BotAction;
                setOption(i, {
                  action,
                  ...(action === 'submenu' && o.options.length === 0
                    ? { options: [{ label: 'Opção', action: 'texto', text: '', quickReplyId: null, options: [] }] }
                    : {}),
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
              <ReplyPicker label="Resposta" text={o.text} quickReplyId={o.quickReplyId} replies={replies} onChange={(v) => setOption(i, v)} />
            )}
            {o.action === 'submenu' && (
              <>
                <Field label="Frase antes das opções (opcional)" placeholder="Sobre qual procedimento?" value={o.text} onChange={(e) => setOption(i, { text: e.target.value })} />
                <p className="mb-2 text-[13px] font-medium text-tinta/70">Opções deste submenu ("0" volta):</p>
                <OptionsEditor options={o.options} onChange={(next) => setOption(i, { options: next })} replies={replies} depth={depth + 1} />
              </>
            )}
          </li>
        ))}
      </ul>
      <Button
        variant="ghost"
        disabled={options.length >= 9}
        onClick={() => onChange([...options, { label: 'Nova opção', action: 'texto', text: '', quickReplyId: null, options: [] }])}
      >
        <Plus className="size-4" /> Opção{depth > 1 ? ' no submenu' : ''}
      </Button>
    </div>
  );
}

export function ChatbotPage() {
  const [s, setS] = useState<ChatbotSettings | null>(null);
  const [replies, setReplies] = useState<QuickReply[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [newWords, setNewWords] = useState('');

  useEffect(() => {
    api<ChatbotSettings>('/chatbot/settings').then(setS, (e) => setError(errorMessage(e)));
    api<QuickReply[]>('/whatsapp/quick-replies').then(setReplies, () => {});
  }, []);

  async function save(next: ChatbotSettings) {
    setError(null);
    try {
      setS(await api<ChatbotSettings>('/chatbot/settings', { method: 'PUT', body: next }));
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  if (!s) return <p className="py-10 text-center text-sm text-tinta/45">{error ?? 'Carregando…'}</p>;
  const set = (patch: Partial<ChatbotSettings>) => setS({ ...s, ...patch });
  const setKeyword = (i: number, patch: Partial<BotKeyword>) => set({ keywords: s.keywords.map((k, j) => (j === i ? { ...k, ...patch } : k)) });

  return (
    <section className="max-w-3xl">
      <PageTitle
        subtitle="Atende pelo WhatsApp quando a equipe não está: menu, valores, endereço e agendamento direto na agenda."
        actions={
          <label className="flex items-center gap-2 text-sm font-medium">
            {s.enabled ? 'Robô ligado' : 'Robô desligado'}
            <Switch checked={s.enabled} label="Robô ligado" onChange={() => void save({ ...s, enabled: !s.enabled })} />
          </label>
        }
      >
        Robô de atendimento
      </PageTitle>
      {error && <Alert>{error}</Alert>}
      {saved && <Alert tone="info">Salvo ✓</Alert>}

      <Card icon={<Bot className="size-5" />} title="Quando o robô atende" subtitle="Ele nunca puxa assunto numa conversa que alguém da equipe já assumiu.">
        <div className="mb-4 space-y-3">
          <label className="flex items-center justify-between gap-3 text-sm">
            <span>Conversa nova (primeira mensagem da cliente)</span>
            <Switch checked={s.onFirstMessage} label="Atender conversa nova" onChange={() => set({ onFirstMessage: !s.onFirstMessage })} />
          </label>
          <label className="flex items-center justify-between gap-3 text-sm">
            <span>Fora do horário do studio (expediente em Serviços e horários)</span>
            <Switch checked={s.onOutsideHours} label="Atender fora do horário" onChange={() => set({ onOutsideHours: !s.onOutsideHours })} />
          </label>
        </div>
        <Field
          label="Fica quieto se alguém da equipe respondeu nas últimas (horas)"
          type="number"
          min={0}
          max={72}
          value={s.quietHours}
          onChange={(e) => set({ quietHours: Number(e.target.value) })}
        />
        <TemplateField label="Boas-vindas (conversa nova)" value={s.welcomeText} onChange={(welcomeText) => set({ welcomeText })} variables={NAME_ONLY} rows={3} />
        <TemplateField label="Fora do horário" value={s.outsideHoursText} onChange={(outsideHoursText) => set({ outsideHoursText })} variables={NAME_ONLY} rows={3} />
        <Button variant="ghost" onClick={() => void save(s)}>
          Salvar
        </Button>
      </Card>

      <Card icon={<ListOrdered className="size-5" />} title="Menu" subtitle='A cliente responde com o número. "menu" mostra de novo.'>
        <OptionsEditor options={s.options} onChange={(options) => set({ options })} replies={replies} depth={1} />
        <Button onClick={() => void save(s)}>Salvar menu</Button>
        <p className="mt-4 mb-1 text-xs font-medium text-tinta/50">Como a cliente vê:</p>
        <pre className="rounded-2xl bg-[#e7ffdb] p-3 font-sans text-sm whitespace-pre-wrap text-tinta">{menuText(s.options).replace(/\*/g, '')}</pre>
      </Card>

      <Card icon={<KeyRound className="size-5" />} title="Palavras-chave" subtitle="Responde na hora quando a mensagem tem a palavra (sem acento, maiúscula ou minúscula).">
        <ul className="mb-4 space-y-3">
          {s.keywords.map((k, i) => (
            <li key={i} className="rounded-2xl bg-fundo p-4">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <Field
                    label="Palavras (separe por vírgula)"
                    value={k.words.join(', ')}
                    onChange={(e) => setKeyword(i, { words: e.target.value.split(',').map((w) => w.trim()).filter(Boolean) })}
                  />
                </div>
                <button
                  type="button"
                  aria-label="Tirar palavra-chave"
                  onClick={() => set({ keywords: s.keywords.filter((_, j) => j !== i) })}
                  className="mt-7 rounded-lg p-2 text-tinta/50 hover:bg-white hover:text-rose-700"
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
              <ReplyPicker label="Resposta" text={k.text} quickReplyId={k.quickReplyId} replies={replies} onChange={(v) => setKeyword(i, v)} />
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-end gap-2 [&>div]:mb-0">
          <Field label="Nova palavra-chave" placeholder="ex.: endereço, onde fica" value={newWords} onChange={(e) => setNewWords(e.target.value)} />
          <Button
            variant="ghost"
            disabled={!newWords.trim()}
            onClick={() => {
              set({ keywords: [...s.keywords, { words: newWords.split(',').map((w) => w.trim()).filter(Boolean), text: '', quickReplyId: null }] });
              setNewWords('');
            }}
          >
            <Plus className="size-4" /> Adicionar
          </Button>
          <Button onClick={() => void save(s)}>Salvar palavras-chave</Button>
        </div>
      </Card>

      <AiCard />

      <Card icon={<MessageSquareText className="size-5" />} title="Outras mensagens do robô" subtitle="Quando não entende, quando chama a equipe e quando termina de agendar.">
        <TemplateField label="Não entendeu" value={s.notUnderstoodText} onChange={(notUnderstoodText) => set({ notUnderstoodText })} variables={NAME_ONLY} rows={2} />
        <TemplateField label="Chamou a equipe" value={s.handoffText} onChange={(handoffText) => set({ handoffText })} variables={NAME_ONLY} rows={2} />
        <TemplateField label="Horário marcado pelo robô" value={s.bookedText} onChange={(bookedText) => set({ bookedText })} rows={3} />
        <p className="-mt-2 mb-4 text-xs text-tinta/45">
          Depois de marcar, também saem as mensagens de Automações (políticas para cliente nova, lembrete na véspera), se estiverem ligadas.
        </p>
        <Button variant="ghost" onClick={() => void save(s)}>
          Salvar mensagens
        </Button>
      </Card>
    </section>
  );
}

/** IA (Claude): sugere respostas e resume conversas na caixa de entrada, usando esta base de conhecimento. */
function AiCard() {
  const [s, setS] = useState<AiSettings | null>(null);
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [msg, setMsg] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  useEffect(() => {
    api<AiSettings>('/ai/settings').then(setS, () => {});
    api<AiStatus>('/ai/status').then(setStatus, () => {});
  }, []);
  if (!s) return null;
  async function save(next: AiSettings) {
    try {
      setS(await api<AiSettings>('/ai/settings', { method: 'PUT', body: next }));
      setMsg({ tone: 'info', text: 'Salvo ✓' });
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    }
  }
  return (
    <Card
      icon={<Sparkles className="size-5" />}
      title="IA no atendimento"
      subtitle="Botão ✨ na conversa sugere a resposta (a atendente revisa e envia) e o painel do contato resume a conversa."
      action={<Switch checked={s.enabled} label="IA ligada" onChange={() => void save({ ...s, enabled: !s.enabled })} />}
    >
      {status && !status.configured && (
        <Alert tone="info">
          Falta a chave da Anthropic no servidor (ANTHROPIC_API_KEY no arquivo .env da API). Enquanto isso, a IA não aparece para a equipe.
        </Alert>
      )}
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <label className="mb-4 flex items-center justify-between gap-3 rounded-2xl bg-fundo p-3 text-sm">
        <span>
          IA responde sozinha quando o robô não entende
          <span className="block text-xs text-tinta/50">
            Só com o que está na base de conhecimento. Se não souber, ou se for marcar, remarcar ou reclamar, chama a equipe.
          </span>
        </span>
        <Switch checked={s.autoReply} label="IA responde sozinha" onChange={() => void save({ ...s, autoReply: !s.autoReply })} />
      </label>
      <TemplateField
        label="Base de conhecimento (tudo o que a IA pode usar: serviços, cuidados, políticas, pagamento…)"
        value={s.knowledgeBase}
        onChange={(knowledgeBase) => setS({ ...s, knowledgeBase })}
        variables={[]}
        rows={12}
      />
      <TemplateField label="Jeito de escrever da equipe" value={s.tone} onChange={(tone) => setS({ ...s, tone })} variables={[]} rows={3} />
      <Button variant="ghost" onClick={() => void save(s)}>
        Salvar IA
      </Button>
    </Card>
  );
}
