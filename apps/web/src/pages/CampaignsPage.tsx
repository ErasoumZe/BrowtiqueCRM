import {
  AUDIENCE_KINDS,
  AUDIENCE_LABELS,
  CAMPAIGN_STATUS_LABELS,
  formatPhone,
  type Audience,
  type AudienceKind,
  type AudiencePreview,
  type Campaign,
  type CampaignRecipient,
  type Funnel,
  type QuickReply,
  type Service,
} from '@browtique/shared';
import { Download, Megaphone, Pause, Play, Plus, Send, Trash2, Users, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from '../api';
import { Modal, Select } from '../components/Modal';
import { Alert, Button, Empty, Field, PageTitle } from '../components/ui';
import { TemplateField } from './AutomationsPage';

const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const STATUS_TONE: Record<Campaign['status'], string> = {
  rascunho: 'bg-tinta/[0.07] text-tinta/70',
  enviando: 'bg-emerald-500/15 text-emerald-800',
  pausada: 'bg-amber-500/15 text-amber-900',
  concluida: 'bg-bordo/10 text-bordo',
  cancelada: 'bg-tinta/[0.05] text-tinta/45',
};

function defaultAudience(kind: AudienceKind): Audience {
  switch (kind) {
    case 'aniversariantes':
      return { kind, month: new Date().getMonth() + 1 };
    case 'sem_visita':
      return { kind, days: 60 };
    case 'servico':
      return { kind, serviceId: '' };
    case 'etapa':
      return { kind, stageId: '' };
    case 'lista':
      return { kind, phones: '' };
    default:
      return { kind: 'todas' };
  }
}

/** Assistente de nova campanha: público → mensagem → ritmo de envio. */
function CampaignDialog({ onClose, onSaved }: { onClose: () => void; onSaved: (c: Campaign) => void }) {
  const [name, setName] = useState('');
  const [audience, setAudience] = useState<Audience>({ kind: 'todas' });
  const [text, setText] = useState('Oi #primeiroNome! 💖 ');
  const [quickReplyId, setQuickReplyId] = useState<string | null>(null);
  const [gap, setGap] = useState({ min: 40, max: 90, pauseEvery: 20, pauseMinutes: 10 });
  const [preview, setPreview] = useState<AudiencePreview | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [funnels, setFunnels] = useState<Funnel[]>([]);
  const [replies, setReplies] = useState<QuickReply[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Service[]>('/services').then((s) => setServices(s.filter((x) => x.active)), () => {});
    api<Funnel[]>('/funnels').then(setFunnels, () => {});
    api<QuickReply[]>('/whatsapp/quick-replies').then(setReplies, () => {});
  }, []);

  useEffect(() => {
    setPreview(null);
    const ready =
      (audience.kind !== 'servico' || audience.serviceId) && (audience.kind !== 'etapa' || audience.stageId) && (audience.kind !== 'lista' || audience.phones.trim());
    if (!ready) return;
    const t = setTimeout(() => {
      api<AudiencePreview>('/campaigns/preview', { method: 'POST', body: audience }).then(setPreview, () => {});
    }, 400);
    return () => clearTimeout(t);
  }, [audience]);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const c = await api<Campaign>('/campaigns', {
        method: 'POST',
        body: { name, audience, text: quickReplyId ? '' : text, quickReplyId, minGapSeconds: gap.min, maxGapSeconds: gap.max, pauseEvery: gap.pauseEvery, pauseMinutes: gap.pauseMinutes },
      });
      onSaved(c);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Nova campanha" onClose={onClose}>
      {error && <Alert>{error}</Alert>}
      <Field label="Nome da campanha" placeholder="ex.: Novidades de dezembro" value={name} onChange={(e) => setName(e.target.value)} />

      <p className="mb-2 text-sm font-semibold">1. Quem vai receber</p>
      <Select label="Público" value={audience.kind} onChange={(e) => setAudience(defaultAudience(e.target.value as AudienceKind))}>
        {AUDIENCE_KINDS.map((k) => (
          <option key={k} value={k}>
            {AUDIENCE_LABELS[k]}
          </option>
        ))}
      </Select>
      {audience.kind === 'aniversariantes' && (
        <Select label="Mês" value={audience.month} onChange={(e) => setAudience({ ...audience, month: Number(e.target.value) })}>
          {MONTHS.map((m, i) => (
            <option key={m} value={i + 1}>
              {m}
            </option>
          ))}
        </Select>
      )}
      {audience.kind === 'sem_visita' && (
        <Field label="Sem vir há mais de (dias)" type="number" min={7} value={audience.days} onChange={(e) => setAudience({ ...audience, days: Number(e.target.value) })} />
      )}
      {audience.kind === 'servico' && (
        <Select label="Serviço" value={audience.serviceId} onChange={(e) => setAudience({ ...audience, serviceId: e.target.value })}>
          <option value="">Escolha</option>
          {services.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      )}
      {audience.kind === 'etapa' && (
        <Select label="Etapa do funil" value={audience.stageId} onChange={(e) => setAudience({ ...audience, stageId: e.target.value })}>
          <option value="">Escolha</option>
          {funnels.map((f) => (
            <optgroup key={f.id} label={f.name}>
              {f.stages.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
      )}
      {audience.kind === 'lista' && (
        <div className="mb-4">
          <label htmlFor="lista" className="mb-1.5 block text-[13px] font-medium text-tinta/70">
            Números (um por linha, ou separados por vírgula)
          </label>
          <textarea
            id="lista"
            rows={5}
            value={audience.phones}
            onChange={(e) => setAudience({ ...audience, phones: e.target.value })}
            className="w-full rounded-xl border border-linha bg-white px-3.5 py-2.5 text-[15px] outline-none focus:border-rosa focus:ring-4 focus:ring-rosa/15"
          />
        </div>
      )}
      <div className="mb-6 flex items-center gap-2 rounded-2xl bg-fundo px-4 py-3 text-sm" data-testid="publico">
        <Users className="size-4 text-bordo" />
        {preview ? (
          <span>
            <strong>{preview.count}</strong> {preview.count === 1 ? 'pessoa' : 'pessoas'}
            {preview.optedOut > 0 && <span className="text-tinta/50"> · {preview.optedOut} pediram para não receber (ficam de fora)</span>}
            {preview.sample.length > 0 && (
              <span className="block text-xs text-tinta/50">
                {preview.sample.map((p) => p.name || formatPhone(p.phone)).join(', ')}
                {preview.count > preview.sample.length ? '…' : ''}
              </span>
            )}
          </span>
        ) : (
          <span className="text-tinta/50">Calculando o público…</span>
        )}
      </div>

      <p className="mb-2 text-sm font-semibold">2. Mensagem</p>
      <Select label="Resposta rápida (opcional, com fotos e várias partes)" value={quickReplyId ?? ''} onChange={(e) => setQuickReplyId(e.target.value || null)}>
        <option value="">Escrever a mensagem aqui</option>
        {replies.map((r) => (
          <option key={r.id} value={r.id}>
            /{r.shortcut} · {r.title}
          </option>
        ))}
      </Select>
      {!quickReplyId && <TemplateField label="Texto" value={text} onChange={setText} variables={['#primeiroNome', '#nome']} rows={5} />}

      <p className="mb-2 text-sm font-semibold">3. Ritmo de envio (para não parecer robô)</p>
      <div className="grid grid-cols-2 gap-x-3">
        <Field label="Intervalo mínimo (s)" type="number" min={10} value={gap.min} onChange={(e) => setGap({ ...gap, min: Number(e.target.value) })} />
        <Field label="Intervalo máximo (s)" type="number" min={10} value={gap.max} onChange={(e) => setGap({ ...gap, max: Number(e.target.value) })} />
        <Field label="Pausar a cada (mensagens)" type="number" min={0} value={gap.pauseEvery} onChange={(e) => setGap({ ...gap, pauseEvery: Number(e.target.value) })} />
        <Field label="Pausa de (minutos)" type="number" min={1} value={gap.pauseMinutes} onChange={(e) => setGap({ ...gap, pauseMinutes: Number(e.target.value) })} />
      </div>
      <p className="-mt-2 mb-5 text-xs text-tinta/45">
        Também respeita o horário de envio e o “pausar tudo” de Automações.
        {preview && preview.count > 0 && ` Tempo estimado: cerca de ${Math.ceil((preview.count * ((gap.min + gap.max) / 2) + (gap.pauseEvery ? Math.floor(preview.count / gap.pauseEvery) * gap.pauseMinutes * 60 : 0)) / 60)} min.`}
      </p>
      <Button className="w-full" disabled={busy || !name.trim() || !preview?.count} onClick={() => void save()}>
        Salvar campanha
      </Button>
    </Modal>
  );
}

function CampaignDetail({ campaign, onClose, onChanged }: { campaign: Campaign; onClose: () => void; onChanged: () => void }) {
  const [recipients, setRecipients] = useState<CampaignRecipient[] | null>(null);
  const [testPhone, setTestPhone] = useState('');
  const [consent, setConsent] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const c = campaign;

  useEffect(() => {
    if (c.status === 'rascunho') return;
    api<CampaignRecipient[]>(`/campaigns/${c.id}/recipients`).then(setRecipients, () => {});
  }, [c.id, c.status, c.counts.enviada, c.counts.falhou]);

  async function run(path: string, body?: unknown, ok?: string) {
    setMsg(null);
    try {
      await api(`/campaigns/${c.id}/${path}`, { method: 'POST', body });
      if (ok) setMsg({ tone: 'info', text: ok });
      onChanged();
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    }
  }

  const total = c.counts.pendente + c.counts.enviada + c.counts.falhou + c.counts.pulada;
  const done = total - c.counts.pendente;
  return (
    <Modal title={c.name} onClose={onClose}>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <p className="mb-1 text-sm text-tinta/55">{AUDIENCE_LABELS[c.audience.kind]}</p>
      <pre className="mb-5 rounded-2xl bg-[#e7ffdb] p-3 font-sans text-sm whitespace-pre-wrap">
        {c.quickReplyId ? `Resposta rápida: ${c.quickReplyTitle ?? ''}` : c.text}
      </pre>

      {c.status === 'rascunho' ? (
        <>
          <div className="mb-4 flex items-end gap-2 [&>div]:mb-0 [&>div]:flex-1">
            <Field label="Enviar teste para (seu número)" placeholder="(32) 99999-9999" value={testPhone} onChange={(e) => setTestPhone(e.target.value)} />
            <Button variant="ghost" disabled={testPhone.replace(/\D/g, '').length < 10} onClick={() => void run('test', { phone: testPhone }, 'Teste enviado ✓')}>
              <Send className="size-4" /> Testar
            </Button>
          </div>
          <label className="mb-4 flex items-start gap-3 rounded-2xl bg-fundo p-3 text-sm">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 size-4 accent-bordo" />
            <span>
              Confirmo que estas pessoas são clientes ou contatos do studio e aceitaram receber mensagens. Quem responder <strong>SAIR</strong> para de receber
              automaticamente.
            </span>
          </label>
          <Button className="w-full" disabled={!consent} onClick={() => void run('start', { consent }, 'Campanha iniciada ✓')}>
            <Play className="size-4" /> Começar envio
          </Button>
        </>
      ) : (
        <>
          <div className="mb-2 flex justify-between text-sm">
            <span>
              {done} de {total}
            </span>
            <span className="text-tinta/55">
              {c.counts.enviada} enviadas · {c.counts.falhou} falharam · {c.counts.pulada} puladas
            </span>
          </div>
          <div className="mb-5 h-2 overflow-hidden rounded-full bg-tinta/[0.06]">
            <div className="h-full rounded-full bg-bordo transition-all" style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
          </div>
          <div className="mb-5 flex flex-wrap gap-2">
            {c.status === 'enviando' && (
              <Button variant="ghost" onClick={() => void run('pausar')}>
                <Pause className="size-4" /> Pausar
              </Button>
            )}
            {c.status === 'pausada' && (
              <Button variant="ghost" onClick={() => void run('retomar')}>
                <Play className="size-4" /> Retomar
              </Button>
            )}
            <a
              href={`/api/export/campaigns/${c.id}.csv`}
              download
              className="inline-flex h-10 items-center gap-2 rounded-full bg-tinta/[0.06] px-4 text-sm font-medium transition hover:bg-tinta/[0.1]"
            >
              <Download className="size-4" /> Relatório
            </a>
            {(c.status === 'enviando' || c.status === 'pausada') && (
              <Button variant="quiet" onClick={() => window.confirm('Cancelar a campanha? Quem ainda não recebeu não vai receber.') && void run('cancelar')}>
                <X className="size-4" /> Cancelar
              </Button>
            )}
          </div>
          <ul className="list-card max-h-72 overflow-y-auto text-sm">
            {(recipients ?? []).map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-4 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{r.name || formatPhone(r.phone)}</span>
                  {r.note && <span className="block truncate text-xs text-tinta/50">{r.note}</span>}
                </span>
                <span className="text-xs text-tinta/55">{{ pendente: 'Na fila', enviada: 'Enviada ✓', falhou: 'Falhou', pulada: 'Pulada' }[r.status]}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Modal>
  );
}

export function CampaignsPage() {
  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<Campaign[]>('/campaigns').then(setCampaigns, (e) => setError(errorMessage(e)));
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 8000); // acompanha o envio
    return () => clearInterval(t);
  }, [load]);

  async function remove(id: string) {
    if (!window.confirm('Excluir esta campanha e o relatório dela?')) return;
    await api(`/campaigns/${id}`, { method: 'DELETE' }).catch((e) => setError(errorMessage(e)));
    load();
  }

  const open = campaigns?.find((c) => c.id === openId) ?? null;
  return (
    <section className="max-w-3xl">
      <PageTitle
        subtitle="Mensagem para várias clientes de uma vez, com intervalo entre os envios. Quem responder SAIR não recebe mais."
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus className="size-4" /> Nova campanha
          </Button>
        }
      >
        Campanhas
      </PageTitle>
      {error && <Alert>{error}</Alert>}
      {campaigns && campaigns.length === 0 && <Empty icon={<Megaphone className="size-8" strokeWidth={1.5} />}>Nenhuma campanha ainda.</Empty>}
      <ul className="space-y-3">
        {(campaigns ?? []).map((c) => {
          const total = c.counts.pendente + c.counts.enviada + c.counts.falhou + c.counts.pulada;
          return (
            <li key={c.id} className="card flex items-center gap-4 p-4">
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpenId(c.id)}>
                <span className="flex items-center gap-2">
                  <span className="truncate font-semibold">{c.name}</span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_TONE[c.status]}`}>{CAMPAIGN_STATUS_LABELS[c.status]}</span>
                </span>
                <span className="block truncate text-sm text-tinta/55">
                  {AUDIENCE_LABELS[c.audience.kind]}
                  {total > 0 && ` · ${c.counts.enviada} de ${total} enviadas`}
                </span>
              </button>
              {c.status !== 'enviando' && (
                <button type="button" aria-label={`Excluir ${c.name}`} onClick={() => void remove(c.id)} className="rounded-lg p-2 text-tinta/40 hover:bg-tinta/[0.04] hover:text-rose-700">
                  <Trash2 className="size-4" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {creating && (
        <CampaignDialog
          onClose={() => setCreating(false)}
          onSaved={(c) => {
            setCreating(false);
            load();
            setOpenId(c.id);
          }}
        />
      )}
      {open && <CampaignDetail campaign={open} onClose={() => setOpenId(null)} onChanged={load} />}
    </section>
  );
}
