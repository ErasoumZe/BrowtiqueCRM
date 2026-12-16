import {
  AUTOMATION_KIND_LABELS,
  AUTOMATION_VARIABLES,
  CONFIRM_OPTIONS,
  formatPhone,
  type AftercareRule,
  type AutomationSettings,
  type FollowUpRule,
  type Funnel,
  type Professional,
  type QueuedMessage,
  type QuickReply,
  type Service,
} from '@browtique/shared';
import { Bot, CalendarCheck, CalendarPlus, Cake, HeartHandshake, Pencil, Plus, Repeat, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api, errorMessage } from '../api';
import { Modal, Select } from '../components/Modal';
import { Alert, Button, Empty, Field, PageTitle, Segmented, Switch } from '../components/ui';
import { ProfessionalScope, scopeSummary } from '../components/ProfessionalScope';

const when = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(
    new Date(iso),
  );

/** Texto com botões para inserir variáveis (#primeiroNome, #servico…). */
export function TemplateField({
  label,
  value,
  onChange,
  variables = AUTOMATION_VARIABLES.map((v) => v.token),
  rows = 4,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  variables?: string[];
  rows?: number;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const id = `tpl-${label.replace(/\W+/g, '-')}`;
  function insert(token: string) {
    const el = ref.current;
    const pos = el?.selectionStart ?? value.length;
    onChange(value.slice(0, pos) + token + value.slice(pos));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(pos + token.length, pos + token.length);
    });
  }
  return (
    <div className="mb-4">
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-medium text-tinta/70">
        {label}
      </label>
      <textarea
        id={id}
        ref={ref}
        rows={rows}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full resize-y rounded-xl border border-linha bg-white px-3.5 py-2.5 text-[15px] outline-none focus:border-rosa focus:ring-4 focus:ring-rosa/15"
      />
      <div className="mt-1.5 flex flex-wrap gap-1">
        {AUTOMATION_VARIABLES.filter((v) => variables.includes(v.token)).map((v) => (
          <button
            key={v.token}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => insert(v.token)}
            className="rounded-full bg-rosa-claro/30 px-2.5 py-0.5 text-xs font-medium text-bordo hover:bg-rosa-claro/50"
          >
            {v.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Card({ icon, title, subtitle, action, children }: { icon: ReactNode; title: string; subtitle: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="card mb-5 p-5">
      <header className="mb-4 flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-rosa-claro/50 to-offwhite text-bordo">{icon}</span>
        <span className="min-w-0 flex-1">
          <h2 className="font-semibold">{title}</h2>
          <p className="text-sm text-tinta/55">{subtitle}</p>
        </span>
        {action}
      </header>
      {children}
    </section>
  );
}

/** Mensagem de uma regra: texto próprio ou resposta rápida. */
function RuleMessage({
  text,
  quickReplyId,
  replies,
  onText,
  onQuickReply,
  variables,
}: {
  text: string;
  quickReplyId: string | null;
  replies: QuickReply[];
  onText: (v: string) => void;
  onQuickReply: (v: string | null) => void;
  variables: string[];
}) {
  return (
    <>
      <Select label="Mensagem" value={quickReplyId ?? ''} onChange={(e) => onQuickReply(e.target.value || null)}>
        <option value="">Escrever o texto aqui</option>
        {replies.map((r) => (
          <option key={r.id} value={r.id}>
            Resposta rápida: {r.title} (/{r.shortcut})
          </option>
        ))}
      </Select>
      {!quickReplyId && <TemplateField label="Texto" value={text} onChange={onText} variables={variables} />}
    </>
  );
}

function AftercareDialog({
  rule,
  services,
  professionals,
  replies,
  onClose,
  onSaved,
}: {
  rule?: AftercareRule;
  services: Service[];
  professionals: Professional[];
  replies: QuickReply[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(rule?.name ?? '');
  const [daysAfter, setDaysAfter] = useState(String(rule?.daysAfter ?? 1));
  const [serviceId, setServiceId] = useState(rule?.serviceId ?? '');
  const [sendAt, setSendAt] = useState(rule?.sendAt ?? '10:00');
  const [text, setText] = useState(rule?.text ?? '');
  const [quickReplyId, setQuickReplyId] = useState<string | null>(rule?.quickReplyId ?? null);
  const [professionalIds, setProfessionalIds] = useState<string[] | null>(rule?.professionalIds ?? null);
  const [error, setError] = useState<string | null>(null);
  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const body = { name, daysAfter: Number(daysAfter), serviceId: serviceId || null, sendAt, text, quickReplyId, enabled: rule?.enabled ?? true, professionalIds };
    try {
      if (rule) await api(`/automations/aftercare/${rule.id}`, { method: 'PUT', body });
      else await api('/automations/aftercare', { method: 'POST', body });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    }
  }
  return (
    <Modal title={rule ? 'Editar pós-atendimento' : 'Novo pós-atendimento'} onClose={onClose}>
      <form onSubmit={save}>
        {error && <Alert>{error}</Alert>}
        <Field label="Nome da regra" required placeholder="Ex.: Cuidados pós design" value={name} onChange={(e) => setName(e.target.value)} />
        <div className="grid grid-cols-2 gap-x-3">
          <Field label="Dias depois do atendimento" type="number" min={0} required value={daysAfter} onChange={(e) => setDaysAfter(e.target.value)} />
          <Field label="Horário do envio" type="time" required value={sendAt} onChange={(e) => setSendAt(e.target.value)} />
        </div>
        <Select label="Serviço" value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
          <option value="">Todos os serviços</option>
          {services.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
        <ProfessionalScope value={professionalIds} professionals={professionals} onSave={setProfessionalIds} />
        <RuleMessage
          text={text}
          quickReplyId={quickReplyId}
          replies={replies}
          onText={setText}
          onQuickReply={setQuickReplyId}
          variables={['#primeiroNome', '#nome', '#servico']}
        />
        <Button type="submit" size="lg" className="w-full">
          Salvar regra
        </Button>
      </form>
    </Modal>
  );
}

function FollowUpDialog({
  rule,
  funnels,
  replies,
  onClose,
  onSaved,
}: {
  rule?: FollowUpRule;
  funnels: Funnel[];
  replies: QuickReply[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [stageId, setStageId] = useState(rule?.stageId ?? '');
  const [afterHours, setAfterHours] = useState(String(rule?.afterHours ?? 48));
  const [moveToStageId, setMoveToStageId] = useState(rule?.moveToStageId ?? '');
  const [text, setText] = useState(rule?.text ?? '');
  const [quickReplyId, setQuickReplyId] = useState<string | null>(rule?.quickReplyId ?? null);
  const [error, setError] = useState<string | null>(null);
  const funnel = funnels.find((f) => f.stages.some((s) => s.id === stageId));
  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const body = { stageId, afterHours: Number(afterHours), moveToStageId: moveToStageId || null, text, quickReplyId, enabled: rule?.enabled ?? true };
    try {
      if (rule) await api(`/automations/followups/${rule.id}`, { method: 'PUT', body });
      else await api('/automations/followups', { method: 'POST', body });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    }
  }
  return (
    <Modal title={rule ? 'Editar follow-up' : 'Novo follow-up'} onClose={onClose}>
      <form onSubmit={save}>
        {error && <Alert>{error}</Alert>}
        <Select label="Quando o cartão ficar parado em" required value={stageId} onChange={(e) => (setStageId(e.target.value), setMoveToStageId(''))}>
          <option value="">Escolha a etapa</option>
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
        <Field
          label="Por quantas horas, sem a cliente responder"
          type="number"
          min={1}
          required
          hint="24 = 1 dia · 48 = 2 dias · 72 = 3 dias"
          value={afterHours}
          onChange={(e) => setAfterHours(e.target.value)}
        />
        <RuleMessage text={text} quickReplyId={quickReplyId} replies={replies} onText={setText} onQuickReply={setQuickReplyId} variables={['#primeiroNome', '#nome']} />
        <Select label="Depois de enviar, mover o cartão para" value={moveToStageId} onChange={(e) => setMoveToStageId(e.target.value)}>
          <option value="">Não mover</option>
          {funnel?.stages
            .filter((s) => s.id !== stageId)
            .map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
        </Select>
        <Button type="submit" size="lg" className="w-full">
          Salvar regra
        </Button>
      </form>
    </Modal>
  );
}

function QueueList() {
  const [view, setView] = useState<'pendente' | 'historico'>('pendente');
  const [items, setItems] = useState<QueuedMessage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setItems(await api<QueuedMessage[]>(`/automations/queue?status=${view}`));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [view]);
  useEffect(() => void load(), [load]);
  async function cancel(q: QueuedMessage) {
    if (!window.confirm(`Cancelar o envio para ${q.name || formatPhone(q.phone)}?`)) return;
    await api(`/automations/queue/${q.id}/cancel`, { method: 'POST' }).catch((err) => setError(errorMessage(err)));
    void load();
  }
  const chip: Record<QueuedMessage['status'], string> = {
    pendente: 'bg-[#fdf3c7] text-[#7a5f13]',
    enviada: 'bg-[#4f8a6b]/15 text-[#2f5d45]',
    falhou: 'bg-bordo/10 text-bordo',
    cancelada: 'bg-tinta/[0.07] text-tinta/60',
  };
  return (
    <section className="mb-8">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Fila de envios</h2>
        <Segmented
          label="Fila"
          value={view}
          onChange={setView}
          options={[
            { value: 'pendente', label: 'Próximos' },
            { value: 'historico', label: 'Histórico' },
          ]}
        />
      </div>
      {error && <Alert>{error}</Alert>}
      {items?.length === 0 && <Empty>{view === 'pendente' ? 'Nada na fila agora.' : 'Nada enviado ainda.'}</Empty>}
      {items && items.length > 0 && (
        <ul className="list-card">
          {items.map((q) => (
            <li key={q.id} className="flex items-start gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2 text-sm">
                  <strong className="font-medium">{q.name || formatPhone(q.phone)}</strong>
                  <span className="text-tinta/45">{AUTOMATION_KIND_LABELS[q.kind]}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${chip[q.status]}`}>{q.status}</span>
                </span>
                <span className="mt-0.5 block truncate text-sm text-tinta/60">{q.preview || 'Confirmação de horário'}</span>
                <span className="block text-xs text-tinta/45">
                  {q.status === 'pendente' ? `Envio a partir de ${when(q.dueAt)}` : q.sentAt ? `Enviada ${when(q.sentAt)}` : when(q.dueAt)}
                  {q.note && ` · ${q.note}`}
                  {q.createdBy && ` · agendada por ${q.createdBy.split(' ')[0]}`}
                </span>
              </span>
              {q.status === 'pendente' && (
                <button type="button" aria-label="Cancelar envio" onClick={() => void cancel(q)} className="rounded-full p-1.5 text-tinta/45 hover:bg-bordo/[0.06] hover:text-bordo">
                  <X className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function AutomationsPage() {
  const [settings, setSettings] = useState<AutomationSettings | null>(null);
  const [aftercare, setAftercare] = useState<AftercareRule[]>([]);
  const [followups, setFollowups] = useState<FollowUpRule[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [professionals, setProfessionals] = useState<Professional[]>([]);
  const [funnels, setFunnels] = useState<Funnel[]>([]);
  const [replies, setReplies] = useState<QuickReply[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ kind: 'pos'; rule?: AftercareRule } | { kind: 'fu'; rule?: FollowUpRule } | null>(null);

  const load = useCallback(async () => {
    try {
      const [s, a, f] = await Promise.all([
        api<AutomationSettings>('/automations/settings'),
        api<AftercareRule[]>('/automations/aftercare'),
        api<FollowUpRule[]>('/automations/followups'),
      ]);
      setSettings(s);
      setAftercare(a);
      setFollowups(f);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);
  useEffect(() => {
    void load();
    api<Service[]>('/services').then((s) => setServices(s.filter((x) => x.active)), () => {});
    api<Professional[]>('/professionals').then((p) => setProfessionals(p.filter((x) => x.active)), () => {});
    api<Funnel[]>('/funnels').then(setFunnels, () => {});
    api<QuickReply[]>('/whatsapp/quick-replies').then(setReplies, () => {});
  }, [load]);

  async function save(next: AutomationSettings, label: string) {
    setError(null);
    try {
      setSettings(await api<AutomationSettings>('/automations/settings', { method: 'PUT', body: next }));
      setSaved(label);
      setTimeout(() => setSaved(null), 2000);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function toggleRule(kind: 'aftercare' | 'followups', rule: AftercareRule | FollowUpRule) {
    const { id, ...rest } = rule;
    await api(`/automations/${kind}/${id}`, { method: 'PUT', body: { ...rest, enabled: !rule.enabled } }).catch((err) => setError(errorMessage(err)));
    void load();
  }
  async function removeRule(kind: 'aftercare' | 'followups', id: string) {
    if (!window.confirm('Excluir esta regra?')) return;
    await api(`/automations/${kind}/${id}`, { method: 'DELETE' }).catch((err) => setError(errorMessage(err)));
    void load();
  }

  if (!settings) return <p className="py-10 text-center text-sm text-tinta/45">{error ?? 'Carregando…'}</p>;
  const s = settings;
  const set = (patch: Partial<AutomationSettings>) => setSettings({ ...s, ...patch });

  return (
    <section className="max-w-3xl">
      <PageTitle
        subtitle="Mensagens que saem sozinhas pelo WhatsApp, com calma para não parecer robô"
        actions={
          <label className={`flex items-center gap-3 rounded-full px-4 py-2 text-sm font-medium ${s.paused ? 'bg-bordo text-white' : 'bg-tinta/[0.06]'}`}>
            {s.paused ? 'Tudo pausado' : 'Pausar tudo'}
            <Switch checked={s.paused} label="Pausar tudo" onChange={() => void save({ ...s, paused: !s.paused }, 'pausa')} />
          </label>
        }
      >
        Automações
      </PageTitle>
      {error && <Alert>{error}</Alert>}
      {saved && <Alert tone="info">Salvo ✓</Alert>}

      <Card icon={<Bot className="size-5" />} title="Regras de envio" subtitle="Valem para todas as automações (as mensagens agendadas pela equipe saem na hora escolhida).">
        <div className="grid grid-cols-2 gap-x-3 sm:grid-cols-4">
          <Field label="Enviar a partir de" type="time" value={s.windowStart} onChange={(e) => set({ windowStart: e.target.value })} />
          <Field label="Até" type="time" value={s.windowEnd} onChange={(e) => set({ windowEnd: e.target.value })} />
          <Field label="Máximo por dia" type="number" min={1} value={s.dailyLimit} onChange={(e) => set({ dailyLimit: Number(e.target.value) })} />
          <Field
            label="Intervalo (s)"
            type="number"
            min={0}
            hint={`${s.minGapSeconds}–${s.maxGapSeconds} s entre mensagens`}
            value={s.minGapSeconds}
            onChange={(e) => set({ minGapSeconds: Number(e.target.value), maxGapSeconds: Math.max(Number(e.target.value), s.maxGapSeconds) })}
          />
        </div>
        <Button variant="ghost" onClick={() => void save(s, 'regras')}>
          Salvar regras de envio
        </Button>
      </Card>

      <Card
        icon={<CalendarPlus className="size-5" />}
        title="Mensagem ao agendar"
        subtitle="Sai logo depois de marcar o horário. Cliente nova recebe as políticas de atendimento; quem já veio recebe o lembrete do próximo horário."
        action={
          <Switch
            checked={s.booking.enabled}
            label="Mensagem ao agendar ligada"
            onChange={() => void save({ ...s, booking: { ...s.booking, enabled: !s.booking.enabled } }, 'mensagem ao agendar')}
          />
        }
      >
        <ProfessionalScope
          value={s.booking.professionalIds}
          professionals={professionals}
          onSave={(professionalIds) => void save({ ...s, booking: { ...s.booking, professionalIds } }, 'mensagem ao agendar')}
        />
        <TemplateField
          label="Cliente nova (primeira vez)"
          value={s.booking.firstText}
          onChange={(firstText) => set({ booking: { ...s.booking, firstText } })}
          rows={12}
        />
        <TemplateField
          label="Cliente que já veio (retorno)"
          value={s.booking.returnText}
          onChange={(returnText) => set({ booking: { ...s.booking, returnText } })}
          rows={7}
        />
        <p className="-mt-2 mb-4 text-xs text-tinta/45">
          Conta como cliente nova quem não tem horário anterior e foi cadastrada até 7 dias antes de marcar (as clientes importadas contam como quem já veio).
        </p>
        <Button variant="ghost" onClick={() => void save(s, 'mensagem ao agendar')}>
          Salvar mensagem ao agendar
        </Button>
      </Card>

      <Card
        icon={<CalendarCheck className="size-5" />}
        title="Lembrete da véspera"
        subtitle="Todo dia, no horário escolhido, vai para quem tem horário no dia seguinte. Se ela tocar em Sim (ou responder sim/1), o horário fica confirmado na agenda; se tocar em Não, a equipe é avisada para remarcar e o horário não muda."
        action={
          <Switch
            checked={s.confirmation.enabled}
            label="Confirmação ligada"
            onChange={() => void save({ ...s, confirmation: { ...s.confirmation, enabled: !s.confirmation.enabled } }, 'confirmação')}
          />
        }
      >
        <ProfessionalScope
          value={s.confirmation.professionalIds}
          professionals={professionals}
          onSave={(professionalIds) => void save({ ...s, confirmation: { ...s.confirmation, professionalIds } }, 'confirmação')}
        />
        <Field
          label="Horário de envio (no dia anterior)"
          type="time"
          value={s.confirmation.sendAt}
          onChange={(e) => set({ confirmation: { ...s.confirmation, sendAt: e.target.value } })}
        />
        <TemplateField
          label="Primeiro atendimento (cliente nova)"
          value={s.confirmation.firstVisitText}
          onChange={(firstVisitText) => set({ confirmation: { ...s.confirmation, firstVisitText } })}
          rows={10}
        />
        <TemplateField
          label="Lembrete (cliente que já veio)"
          value={s.confirmation.text}
          onChange={(text) => set({ confirmation: { ...s.confirmation, text } })}
          rows={7}
        />
        <div className="mb-4 flex items-center justify-between gap-4 rounded-2xl bg-tinta/[0.03] px-4 py-3 ring-1 ring-linha/70">
          <span className="min-w-0">
            <span className="block text-sm font-medium">Botões Sim / Não na mensagem</span>
            <span className="block text-xs text-tinta/55">
              Logo depois do lembrete vai a pergunta com “{CONFIRM_OPTIONS[0]}” e “{CONFIRM_OPTIONS[1]}” para ela tocar. Na conexão por QR Code aparece
              como enquete (os botões não aparecem por ela); com a API oficial da Meta, como botões.
            </span>
          </span>
          <Switch
            checked={s.confirmation.buttons}
            label="Botões Sim/Não"
            onChange={() => set({ confirmation: { ...s.confirmation, buttons: !s.confirmation.buttons } })}
          />
        </div>
        {s.confirmation.buttons && (
          <Field
            label="Pergunta dos botões"
            value={s.confirmation.question}
            maxLength={200}
            onChange={(e) => set({ confirmation: { ...s.confirmation, question: e.target.value } })}
          />
        )}
        <TemplateField
          label='Resposta quando ela confirma (Sim)'
          value={s.confirmation.thanksText}
          onChange={(thanksText) => set({ confirmation: { ...s.confirmation, thanksText } })}
          variables={['#primeiroNome']}
          rows={2}
        />
        <TemplateField
          label='Resposta quando ela diz que não vem (Não) — a equipe é avisada e o horário não muda'
          value={s.confirmation.rescheduleText}
          onChange={(rescheduleText) => set({ confirmation: { ...s.confirmation, rescheduleText } })}
          variables={['#primeiroNome']}
          rows={2}
        />
        <Button variant="ghost" onClick={() => void save(s, 'confirmação')}>
          Salvar confirmação
        </Button>
      </Card>

      <Card
        icon={<Cake className="size-5" />}
        title="Aniversário"
        subtitle="No dia do aniversário da cliente (data de nascimento da ficha)."
        action={
          <Switch
            checked={s.birthday.enabled}
            label="Aniversário ligado"
            onChange={() => void save({ ...s, birthday: { ...s.birthday, enabled: !s.birthday.enabled } }, 'aniversário')}
          />
        }
      >
        <Field label="Horário de envio" type="time" value={s.birthday.sendAt} onChange={(e) => set({ birthday: { ...s.birthday, sendAt: e.target.value } })} />
        <TemplateField label="Mensagem" value={s.birthday.text} onChange={(text) => set({ birthday: { ...s.birthday, text } })} variables={['#primeiroNome', '#nome']} />
        <Button variant="ghost" onClick={() => void save(s, 'aniversário')}>
          Salvar aniversário
        </Button>
      </Card>

      <Card
        icon={<CalendarCheck className="size-5" />}
        title="Mensagens prontas da agenda"
        subtitle="Aparecem no botão “Mensagem pronta” de cada horário, junto com as de cima (confirmação, lembrete, retorno, aniversário e horários do dia)."
      >
        <TemplateField
          label="Cliente que sumiu (inativa)"
          value={s.messages.inactive}
          onChange={(inactive) => set({ messages: { ...s.messages, inactive } })}
          variables={['#primeiroNome', '#nome', '#atendente']}
          rows={7}
        />
        <p className="-mt-2 mb-4 text-xs text-tinta/45">Também dá para usar #ultimaVisita (dia da última visita) e #ultimoServico.</p>
        <Button variant="ghost" onClick={() => void save(s, 'mensagens prontas')}>
          Salvar mensagens prontas
        </Button>
      </Card>

      <Card
        icon={<HeartHandshake className="size-5" />}
        title="Pós-atendimento"
        subtitle="Cuidados no dia seguinte, pedido de avaliação, lembrete para refazer…"
        action={
          <Button variant="ghost" onClick={() => setDialog({ kind: 'pos' })}>
            <Plus className="size-4" /> Nova regra
          </Button>
        }
      >
        {aftercare.length === 0 ? (
          <p className="text-sm text-tinta/50">Ex.: 1 dia depois do Design: "Oi #primeiroNome! Como ficou? Evite molhar hoje 😉"</p>
        ) : (
          <ul className="list-card">
            {aftercare.map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-4 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{r.name}</span>
                  <span className="block truncate text-sm text-tinta/55">
                    {r.daysAfter === 0 ? 'No mesmo dia' : `${r.daysAfter} ${r.daysAfter === 1 ? 'dia' : 'dias'} depois`} às {r.sendAt} ·{' '}
                    {r.serviceName ?? 'todos os serviços'} · {scopeSummary(r.professionalIds, professionals)} ·{' '}
                    {r.quickReplyTitle ? `⚡ ${r.quickReplyTitle}` : r.text}
                  </span>
                </span>
                <Switch checked={r.enabled} label={`Regra ${r.name} ligada`} onChange={() => void toggleRule('aftercare', r)} />
                <button type="button" aria-label={`Editar ${r.name}`} onClick={() => setDialog({ kind: 'pos', rule: r })} className="rounded-full p-1.5 text-tinta/50 hover:bg-tinta/[0.06]">
                  <Pencil className="size-4" />
                </button>
                <button type="button" aria-label={`Excluir ${r.name}`} onClick={() => void removeRule('aftercare', r.id)} className="rounded-full p-1.5 text-bordo hover:bg-bordo/[0.06]">
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card
        icon={<Repeat className="size-5" />}
        title="Follow-up do funil"
        subtitle="Cartão parado numa etapa sem a cliente responder: manda a mensagem e move o cartão. Se ela responder antes, cancela."
        action={
          <Button variant="ghost" onClick={() => setDialog({ kind: 'fu' })}>
            <Plus className="size-4" /> Nova regra
          </Button>
        }
      >
        {followups.length === 0 ? (
          <p className="text-sm text-tinta/50">Ex.: 48 h em "Orçamento enviado" → manda "/retorno" e move para "1º follow-up".</p>
        ) : (
          <ul className="list-card">
            {followups.map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-4 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">
                    {r.stageName} · {r.afterHours} h
                  </span>
                  <span className="block truncate text-sm text-tinta/55">
                    {r.funnelName} · {r.quickReplyTitle ? `⚡ ${r.quickReplyTitle}` : r.text}
                    {r.moveToStageName && ` → ${r.moveToStageName}`}
                  </span>
                </span>
                <Switch checked={r.enabled} label={`Follow-up ${r.stageName} ligado`} onChange={() => void toggleRule('followups', r)} />
                <button type="button" aria-label="Editar follow-up" onClick={() => setDialog({ kind: 'fu', rule: r })} className="rounded-full p-1.5 text-tinta/50 hover:bg-tinta/[0.06]">
                  <Pencil className="size-4" />
                </button>
                <button type="button" aria-label="Excluir follow-up" onClick={() => void removeRule('followups', r.id)} className="rounded-full p-1.5 text-bordo hover:bg-bordo/[0.06]">
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <QueueList />

      {dialog?.kind === 'pos' && (
        <AftercareDialog professionals={professionals}
          rule={dialog.rule}
          services={services}
          replies={replies}
          onClose={() => setDialog(null)}
          onSaved={() => (setDialog(null), void load())}
        />
      )}
      {dialog?.kind === 'fu' && (
        <FollowUpDialog rule={dialog.rule} funnels={funnels} replies={replies} onClose={() => setDialog(null)} onSaved={() => (setDialog(null), void load())} />
      )}
    </section>
  );
}
