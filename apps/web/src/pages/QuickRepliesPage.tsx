import {
  formatPhone,
  MEDIA_SEND_MODE_LABELS,
  QR_COLORS,
  type MediaSendMode,
  type MediaFile,
  type QrColor,
  type QuickReply,
  type QuickReplyCategory,
  type QuickReplyStepInput,
} from '@browtique/shared';
import { ArrowDown, ArrowUp, Contact, ImagePlus, Landmark, MessageSquareText, Plus, Tags, Trash2, Type, Zap } from 'lucide-react';
import { centsToMoney, maskMoney, maskPhone, moneyToCents } from '../masks';
import { imageToSticker } from '../components/whatsapp/ExtrasUi';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { api, errorMessage, upload } from '../api';
import { Modal, Select } from '../components/Modal';
import { Alert, BackLink, Button, Empty, Field, PageTitle, SearchField } from '../components/ui';
import { MediaThumb, QR_COLOR_STYLE, VARIABLES } from '../components/whatsapp/quickReplyUi';

/** Parte em edição: a mídia já enviada fica junto para mostrar a miniatura. */
type DraftStep = (
  | { key: number; kind: 'texto'; text: string }
  | { key: number; kind: 'midia'; media: MediaFile; caption: string; mode: MediaSendMode }
  | { key: number; kind: 'contato'; name: string; phone: string }
  | { key: number; kind: 'pix'; amount: string; description: string }
) & { typingSeconds: number };

let nextKey = 1;

function toDraft(r: QuickReply | undefined): DraftStep[] {
  if (!r) return [{ key: nextKey++, typingSeconds: 2, kind: 'texto', text: '' }];
  return r.steps.flatMap((s): DraftStep[] => {
    if (s.kind === 'texto') return [{ key: nextKey++, typingSeconds: s.typingSeconds ?? 2, kind: 'texto', text: s.text }];
    if (s.kind === 'contato') return [{ key: nextKey++, typingSeconds: s.typingSeconds ?? 2, kind: 'contato', name: s.name, phone: formatPhone(s.phone) }];
    if (s.kind === 'pix') return [{ key: nextKey++, typingSeconds: s.typingSeconds ?? 2, kind: 'pix', amount: centsToMoney(s.amountCents), description: s.description }];
    return s.media ? [{ key: nextKey++, typingSeconds: s.typingSeconds ?? 2, kind: 'midia', media: s.media, caption: s.caption, mode: s.mode ?? 'normal' }] : [];
  });
}

const STEP_LABEL: Record<DraftStep['kind'], string> = { texto: 'Texto', midia: 'Arquivo', contato: 'Cartão de contato', pix: 'Cobrança Pix' };

/** Quais modos fazem sentido para cada arquivo. */
function modesFor(media: MediaFile): MediaSendMode[] {
  if (media.kind === 'imagem') return ['normal', 'unica', 'figurinha'];
  if (media.kind === 'video') return ['normal', 'unica', 'redondo'];
  return ['normal'];
}

function ReplyEditor({
  reply,
  categories,
  onClose,
  onSaved,
}: {
  reply?: QuickReply;
  categories: QuickReplyCategory[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState(reply?.title ?? '');
  const [shortcut, setShortcut] = useState(reply?.shortcut ?? '');
  const [categoryId, setCategoryId] = useState(reply?.category?.id ?? '');
  const [steps, setSteps] = useState<DraftStep[]>(() => toDraft(reply));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const lastText = useRef<HTMLTextAreaElement | null>(null);

  const patch = (key: number, change: Partial<DraftStep>) =>
    setSteps((list) => list.map((s) => (s.key === key ? ({ ...s, ...change } as DraftStep) : s)));
  const move = (index: number, dir: -1 | 1) =>
    setSteps((list) => {
      const copy = [...list];
      const [item] = copy.splice(index, 1);
      copy.splice(index + dir, 0, item!);
      return copy;
    });

  /** Figurinha precisa ser WebP: converte a foto no navegador e guarda como arquivo novo. */
  async function chooseMode(step: Extract<DraftStep, { kind: 'midia' }>, mode: MediaSendMode) {
    if (mode !== 'figurinha' || step.media.mime === 'image/webp') return patch(step.key, { mode });
    setUploading(true);
    setError(null);
    try {
      const original = await fetch(`/api/whatsapp/media/${step.media.id}`).then((r) => r.blob());
      const sticker = await imageToSticker(new File([original], step.media.fileName, { type: step.media.mime }));
      const form = new FormData();
      form.append('file', new File([sticker], 'figurinha.webp', { type: 'image/webp' }));
      const media = await upload<MediaFile>('/whatsapp/media', form);
      patch(step.key, { media, mode, caption: '' });
    } catch (err) {
      setError(err instanceof Error ? err.message : errorMessage(err));
    } finally {
      setUploading(false);
    }
  }

  async function addFile(file: File) {
    setUploading(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const media = await upload<MediaFile>('/whatsapp/media', form);
      setSteps((list) => [...list, { key: nextKey++, typingSeconds: 2, kind: 'midia', media, caption: '', mode: 'normal' }]);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  function insertVariable(token: string) {
    const target = lastText.current;
    const step = steps.find((s) => s.kind === 'texto' && `qr-step-${s.key}` === target?.id) ?? steps.findLast((s) => s.kind === 'texto');
    if (!step || step.kind !== 'texto') return;
    const el = document.getElementById(`qr-step-${step.key}`) as HTMLTextAreaElement | null;
    const pos = el?.selectionStart ?? step.text.length;
    const text = `${step.text.slice(0, pos)}${token}${step.text.slice(pos)}`;
    patch(step.key, { text });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(pos + token.length, pos + token.length);
    });
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body = {
      title,
      shortcut,
      categoryId: categoryId || null,
      steps: steps.map((s): QuickReplyStepInput => {
        const typingSeconds = s.typingSeconds;
        if (s.kind === 'texto') return { kind: 'texto', text: s.text, typingSeconds };
        if (s.kind === 'contato') return { kind: 'contato', name: s.name, phone: s.phone, typingSeconds };
        if (s.kind === 'pix') return { kind: 'pix', amountCents: moneyToCents(s.amount), description: s.description, typingSeconds };
        return { kind: 'midia', mediaId: s.media.id, caption: s.caption, mode: s.mode, typingSeconds };
      }),
    };
    try {
      if (reply) await api(`/whatsapp/quick-replies/${reply.id}`, { method: 'PUT', body });
      else await api('/whatsapp/quick-replies', { method: 'POST', body });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!reply || !window.confirm(`Excluir a resposta "${reply.title}"?`)) return;
    try {
      await api(`/whatsapp/quick-replies/${reply.id}`, { method: 'DELETE' });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Modal title={reply ? 'Editar resposta' : 'Nova resposta rápida'} onClose={onClose}>
      <form onSubmit={save}>
        {error && <Alert>{error}</Alert>}
        <Field label="Título" required placeholder="Tabela de preços" value={title} onChange={(e) => setTitle(e.target.value)} />
        <div className="grid gap-x-3 sm:grid-cols-2">
          <Field
            label="Atalho"
            required
            placeholder="precos"
            hint="Digite / na conversa para usar"
            value={shortcut}
            onChange={(e) => setShortcut(e.target.value.toLowerCase().replace(/\s+/g, '-'))}
          />
          <Select label="Categoria" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">Sem categoria</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </div>

        <p className="mb-2 text-[13px] font-medium text-tinta/70">Mensagens (enviadas nesta ordem)</p>
        <ol className="mb-3 space-y-2.5">
          {steps.map((s, i) => (
            <li key={s.key} className="rounded-2xl bg-fundo p-3 ring-1 ring-linha/70">
              <div className="mb-2 flex items-center gap-1 text-xs font-medium text-tinta/50">
                <span className="flex-1">
                  {i + 1}. {STEP_LABEL[s.kind]}
                </span>
                {i > 0 && (
                  <label className="mr-1 flex items-center gap-1 font-normal" title="Quanto tempo aparece “digitando…” antes desta mensagem">
                    digitando
                    <input
                      type="number"
                      min={0}
                      max={30}
                      aria-label={`Segundos digitando antes da mensagem ${i + 1}`}
                      value={s.typingSeconds}
                      onChange={(e) => patch(s.key, { typingSeconds: Math.max(0, Math.min(30, Number(e.target.value))) })}
                      className="h-7 w-12 rounded-lg border border-linha bg-white px-1.5 text-center text-xs tabular-nums outline-none focus:border-rosa"
                    />
                    s
                  </label>
                )}
                <button type="button" aria-label="Subir" disabled={i === 0} onClick={() => move(i, -1)} className="rounded-full p-1 hover:bg-tinta/[0.06] disabled:opacity-30">
                  <ArrowUp className="size-4" />
                </button>
                <button
                  type="button"
                  aria-label="Descer"
                  disabled={i === steps.length - 1}
                  onClick={() => move(i, 1)}
                  className="rounded-full p-1 hover:bg-tinta/[0.06] disabled:opacity-30"
                >
                  <ArrowDown className="size-4" />
                </button>
                <button
                  type="button"
                  aria-label={`Remover mensagem ${i + 1}`}
                  disabled={steps.length === 1}
                  onClick={() => setSteps((list) => list.filter((x) => x.key !== s.key))}
                  className="rounded-full p-1 text-bordo hover:bg-bordo/[0.06] disabled:opacity-30"
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
              {s.kind === 'texto' ? (
                <textarea
                  id={`qr-step-${s.key}`}
                  aria-label={`Texto da mensagem ${i + 1}`}
                  required
                  rows={3}
                  value={s.text}
                  onFocus={(e) => (lastText.current = e.currentTarget)}
                  onChange={(e) => patch(s.key, { text: e.target.value })}
                  placeholder="Oi #primeiroNome! Tudo bem?"
                  className="w-full resize-y rounded-xl border border-linha bg-white px-3.5 py-2.5 text-[15px] outline-none focus:border-rosa focus:ring-4 focus:ring-rosa/15"
                />
              ) : s.kind === 'contato' ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    aria-label={`Nome do contato da mensagem ${i + 1}`}
                    required
                    value={s.name}
                    onChange={(e) => patch(s.key, { name: e.target.value })}
                    placeholder="Nome (ex.: Browtique)"
                    className="h-10 rounded-lg border border-linha bg-white px-3 text-sm outline-none focus:border-rosa"
                  />
                  <input
                    aria-label={`Telefone do contato da mensagem ${i + 1}`}
                    required
                    inputMode="tel"
                    value={s.phone}
                    onChange={(e) => patch(s.key, { phone: maskPhone(e.target.value) })}
                    placeholder="(32) 99999-9999"
                    className="h-10 rounded-lg border border-linha bg-white px-3 text-sm outline-none focus:border-rosa"
                  />
                </div>
              ) : s.kind === 'pix' ? (
                <div className="grid gap-2 sm:grid-cols-[8rem_1fr]">
                  <input
                    aria-label={`Valor do Pix da mensagem ${i + 1}`}
                    required
                    inputMode="decimal"
                    value={s.amount}
                    onChange={(e) => patch(s.key, { amount: maskMoney(e.target.value) })}
                    placeholder="R$ 50,00"
                    className="h-10 rounded-lg border border-linha bg-white px-3 text-sm outline-none focus:border-rosa"
                  />
                  <input
                    aria-label={`Descrição do Pix da mensagem ${i + 1}`}
                    required
                    value={s.description}
                    onChange={(e) => patch(s.key, { description: e.target.value })}
                    placeholder="Sinal do Design"
                    className="h-10 rounded-lg border border-linha bg-white px-3 text-sm outline-none focus:border-rosa"
                  />
                  <p className="text-xs text-tinta/50 sm:col-span-2">Gera QR Code e copia e cola com a chave Pix do studio, e fica em Cobranças.</p>
                </div>
              ) : (
                <div className="flex items-center gap-3">
                  <MediaThumb media={s.media} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{s.media.fileName}</p>
                    {modesFor(s.media).length > 1 && (
                      <div className="mt-1 flex flex-wrap gap-1" role="group" aria-label={`Como enviar a mensagem ${i + 1}`}>
                        {modesFor(s.media).map((m) => (
                          <button
                            key={m}
                            type="button"
                            aria-pressed={s.mode === m}
                            onClick={() => void chooseMode(s, m)}
                            className={`rounded-full px-2.5 py-0.5 text-xs font-medium transition ${
                              s.mode === m ? 'bg-bordo text-white' : 'bg-white text-tinta/65 ring-1 ring-linha hover:ring-rosa'
                            }`}
                          >
                            {MEDIA_SEND_MODE_LABELS[m]}
                          </button>
                        ))}
                      </div>
                    )}
                    {s.media.kind !== 'audio' && s.mode !== 'figurinha' && s.mode !== 'redondo' && (
                      <input
                        aria-label={`Legenda da mensagem ${i + 1}`}
                        value={s.caption}
                        onChange={(e) => patch(s.key, { caption: e.target.value })}
                        placeholder="Legenda (opcional)"
                        className="mt-1 h-9 w-full rounded-lg border border-linha bg-white px-3 text-sm outline-none focus:border-rosa"
                      />
                    )}
                  </div>
                </div>
              )}
            </li>
          ))}
        </ol>

        <div className="mb-4 flex flex-wrap gap-2">
          <Button type="button" variant="ghost" disabled={steps.length >= 10} onClick={() => setSteps((l) => [...l, { key: nextKey++, typingSeconds: 2, kind: 'texto', text: '' }])}>
            <Type className="size-4" /> Texto
          </Button>
          <Button type="button" variant="ghost" disabled={steps.length >= 10 || uploading} onClick={() => fileInput.current?.click()}>
            <ImagePlus className="size-4" /> {uploading ? 'Enviando…' : 'Foto, vídeo, áudio ou PDF'}
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={steps.length >= 10}
            onClick={() => setSteps((l) => [...l, { key: nextKey++, typingSeconds: 2, kind: 'contato', name: '', phone: '' }])}
          >
            <Contact className="size-4" /> Contato
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={steps.length >= 10}
            onClick={() => setSteps((l) => [...l, { key: nextKey++, typingSeconds: 2, kind: 'pix', amount: '', description: '' }])}
          >
            <Landmark className="size-4" /> Pix
          </Button>
          <input
            ref={fileInput}
            type="file"
            hidden
            aria-label="Escolher arquivo"
            accept="image/jpeg,image/png,image/webp,video/mp4,audio/*,application/pdf,.doc,.docx,.xls,.xlsx"
            onChange={(e) => e.target.files?.[0] && void addFile(e.target.files[0])}
          />
        </div>

        <div className="mb-6 flex flex-wrap items-center gap-1.5 text-xs text-tinta/55">
          <span>Inserir:</span>
          {VARIABLES.map((v) => (
            <button
              key={v.token}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertVariable(v.token)}
              className="rounded-full bg-rosa-claro/30 px-2.5 py-1 font-medium text-bordo transition hover:bg-rosa-claro/50"
            >
              {v.label}
            </button>
          ))}
        </div>

        <Button type="submit" size="lg" className="w-full" disabled={busy || uploading}>
          Salvar resposta
        </Button>
        {reply && (
          <Button type="button" variant="quiet" className="mt-2 w-full" onClick={() => void remove()}>
            Excluir resposta
          </Button>
        )}
      </form>
    </Modal>
  );
}

function CategoriesDialog({ categories, onClose, onChanged }: { categories: QuickReplyCategory[]; onClose: () => void; onChanged: () => void }) {
  const [name, setName] = useState('');
  const [color, setColor] = useState<QrColor>('rosa');
  const [error, setError] = useState<string | null>(null);

  async function add(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api('/whatsapp/quick-reply-categories', { method: 'POST', body: { name, color } });
      setName('');
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    }
  }
  async function remove(c: QuickReplyCategory) {
    if (!window.confirm(`Excluir a categoria "${c.name}"? As respostas dela ficam sem categoria.`)) return;
    await api(`/whatsapp/quick-reply-categories/${c.id}`, { method: 'DELETE' }).catch((err) => setError(errorMessage(err)));
    onChanged();
  }

  return (
    <Modal title="Categorias" onClose={onClose}>
      {error && <Alert>{error}</Alert>}
      {categories.length > 0 && (
        <ul className="mb-5 list-card">
          {categories.map((c) => (
            <li key={c.id} className="flex items-center gap-3 px-4 py-3">
              <span className={`size-3 rounded-full ${QR_COLOR_STYLE[c.color].dot}`} aria-hidden />
              <span className="flex-1">{c.name}</span>
              <button type="button" aria-label={`Excluir ${c.name}`} onClick={() => void remove(c)} className="rounded-full p-1.5 text-bordo hover:bg-bordo/[0.06]">
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add}>
        <Field label="Nova categoria" required placeholder="Pós-procedimento" value={name} onChange={(e) => setName(e.target.value)} />
        <div className="mb-5 flex gap-2" role="radiogroup" aria-label="Cor">
          {QR_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={color === c}
              aria-label={QR_COLOR_STYLE[c].label}
              onClick={() => setColor(c)}
              className={`size-8 rounded-full ${QR_COLOR_STYLE[c].dot} ring-offset-2 transition ${color === c ? 'ring-2 ring-tinta/60' : ''}`}
            />
          ))}
        </div>
        <Button type="submit" size="lg" className="w-full">
          Adicionar categoria
        </Button>
      </form>
    </Modal>
  );
}

function Preview({ reply }: { reply: QuickReply }) {
  const first = reply.steps[0];
  const text = first?.kind === 'texto' ? first.text : first?.kind === 'midia' ? first.caption || first.media?.fileName : '';
  const files = reply.steps.filter((s) => s.kind === 'midia').length;
  return (
    <span className="block truncate text-sm text-tinta/50">
      {text}
      {reply.steps.length > 1 && ` · ${reply.steps.length} mensagens`}
      {files > 0 && ` · ${files} ${files === 1 ? 'arquivo' : 'arquivos'}`}
    </span>
  );
}

export function QuickRepliesPage() {
  const [replies, setReplies] = useState<QuickReply[] | null>(null);
  const [categories, setCategories] = useState<QuickReplyCategory[]>([]);
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ kind: 'edit'; reply?: QuickReply } | { kind: 'categories' } | null>(null);

  const load = useCallback(async () => {
    try {
      const [r, c] = await Promise.all([
        api<QuickReply[]>('/whatsapp/quick-replies'),
        api<QuickReplyCategory[]>('/whatsapp/quick-reply-categories'),
      ]);
      setReplies(r);
      setCategories(c);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);
  useEffect(() => void load(), [load]);

  const groups = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = (replies ?? []).filter((r) => !term || r.title.toLowerCase().includes(term) || r.shortcut.includes(term));
    const byCat = new Map<string, { name: string; color: QrColor | null; items: QuickReply[] }>();
    for (const r of list) {
      const key = r.category?.id ?? '';
      const g = byCat.get(key) ?? { name: r.category?.name ?? 'Sem categoria', color: r.category?.color ?? null, items: [] };
      g.items.push(r);
      byCat.set(key, g);
    }
    return [...byCat.entries()].sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : 0)).map(([, g]) => g);
  }, [replies, q]);

  const saved = () => {
    setDialog(null);
    void load();
  };

  return (
    <section className="max-w-4xl">
      <BackLink to="/whatsapp">WhatsApp</BackLink>
      <PageTitle
        subtitle="Digite / numa conversa para usar"
        actions={
          <>
            <Button variant="ghost" onClick={() => setDialog({ kind: 'categories' })}>
              <Tags className="size-4" /> Categorias
            </Button>
            <Button onClick={() => setDialog({ kind: 'edit' })}>
              <Plus className="size-4" strokeWidth={2.4} /> Nova resposta
            </Button>
          </>
        }
      >
        Respostas rápidas
      </PageTitle>
      {error && <Alert>{error}</Alert>}

      {replies && replies.length > 0 && (
        <SearchField placeholder="Buscar por título ou atalho" aria-label="Buscar respostas" value={q} onChange={(e) => setQ(e.target.value)} />
      )}

      {replies?.length === 0 && (
        <Empty icon={<MessageSquareText className="size-8" strokeWidth={1.5} />}>
          Crie respostas para as perguntas de sempre: preços, endereço, cuidados pós-procedimento. Dá para juntar texto e foto numa
          sequência.
        </Empty>
      )}

      {groups.map((g) => (
        <div key={g.name} className="mb-6">
          <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-tinta/60">
            {g.color && <span className={`size-2.5 rounded-full ${QR_COLOR_STYLE[g.color].dot}`} aria-hidden />}
            {g.name}
          </h2>
          <ul className="list-card">
            {g.items.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => setDialog({ kind: 'edit', reply: r })} className="flex w-full items-center gap-3.5 px-4 py-3 text-left">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-rosa-claro/50 to-offwhite text-bordo">
                    <Zap className="size-5" strokeWidth={1.7} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className="truncate font-medium">{r.title}</span>
                      <span className="shrink-0 font-mono text-xs text-rosa">/{r.shortcut}</span>
                    </span>
                    <Preview reply={r} />
                  </span>
                  {r.usageCount > 0 && <span className="hidden shrink-0 text-xs text-tinta/40 sm:inline">{r.usageCount}× usada</span>}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}

      {dialog?.kind === 'edit' && <ReplyEditor reply={dialog.reply} categories={categories} onClose={() => setDialog(null)} onSaved={saved} />}
      {dialog?.kind === 'categories' && <CategoriesDialog categories={categories} onClose={() => setDialog(null)} onChanged={() => void load()} />}
    </section>
  );
}
