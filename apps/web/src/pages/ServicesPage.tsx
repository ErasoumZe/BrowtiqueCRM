import {
  DEFAULT_COMMISSION_PCT,
  formatPrice,
  WEEKDAY_LABELS,
  type HoursView,
  type Professional,
  type Service,
  type WeeklyHours,
} from '@browtique/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError, errorMessage } from '../api';
import { useAuth } from '../auth';
import type { UserSummary } from '@browtique/shared';
import { useCatalog, type Catalog } from '../catalog';
import { Select } from '../components/Modal';
import { ProfessionalAvatar, ProfessionalPhotoField } from '../components/agenda/ProfessionalPhoto';
import { Alert, Button, Field, PageTitle, Segmented, Switch } from '../components/ui';
import { centsToMoney, maskMoney, moneyToCents } from '../masks';

type Tab = 'servicos' | 'profissionais' | 'horarios';
const TABS: { id: Tab; label: string }[] = [
  { id: 'servicos', label: 'Serviços' },
  { id: 'profissionais', label: 'Profissionais' },
  { id: 'horarios', label: 'Horários' },
];

export function ServicesPage() {
  const { catalog, error, reload } = useCatalog();
  const [tab, setTab] = useState<Tab>('servicos');

  return (
    <section className="max-w-4xl">
      <PageTitle subtitle="O que o studio oferece, quem atende e quando">Serviços e horários</PageTitle>
      <div className="mb-6">
        <Segmented
          label="Seções"
          value={tab}
          onChange={setTab}
          options={TABS.map((t) => ({ value: t.id, label: t.label }))}
        />
      </div>
      {error && <Alert>{error}</Alert>}
      {catalog && tab === 'servicos' && <ServicesTab catalog={catalog} reload={reload} />}
      {catalog && tab === 'profissionais' && <ProfessionalsTab catalog={catalog} reload={reload} />}
      {catalog && tab === 'horarios' && <HoursTab catalog={catalog} reload={reload} />}
    </section>
  );
}

type TabProps = { catalog: Catalog; reload: () => Promise<void> };

function useSubmit(action: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e?: FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, submit };
}

function ServiceForm({ service, onDone }: { service?: Service; onDone: () => Promise<void> }) {
  const [name, setName] = useState(service?.name ?? '');
  const [duration, setDuration] = useState(String(service?.durationMin ?? 40));
  const [price, setPrice] = useState(service ? centsToMoney(service.priceCents) : '');
  const [cardPrice, setCardPrice] = useState(service?.cardPriceCents ? centsToMoney(service.cardPriceCents) : '');
  const [share, setShare] = useState(String(service?.commissionPct ?? DEFAULT_COMMISSION_PCT));
  const [active, setActive] = useState(service?.active ?? true);
  const [returnDays, setReturnDays] = useState(service?.returnDays ? String(service.returnDays) : '');
  const { busy, error, submit } = useSubmit(async () => {
    const body = {
      name,
      durationMin: Number(duration),
      priceCents: moneyToCents(price),
      cardPriceCents: moneyToCents(cardPrice) && moneyToCents(cardPrice) !== moneyToCents(price) ? moneyToCents(cardPrice) : null,
      commissionPct: Number(share),
      active,
      returnDays: returnDays ? Number(returnDays) : null,
    };
    if (service) await api(`/services/${service.id}`, { method: 'PATCH', body });
    else await api('/services', { method: 'POST', body });
    await onDone();
  });
  const priceCents = moneyToCents(price);
  const pro = Math.round((priceCents * Number(share || 0)) / 100);

  return (
    <form onSubmit={submit} className="card mb-6 p-5 md:p-6">
      <h2 className="mb-4 text-xl font-semibold">{service ? `Editar ${service.name}` : 'Novo serviço'}</h2>
      {error && <Alert>{error}</Alert>}
      <div className="grid gap-x-4 sm:grid-cols-2">
        <Field label="Nome do serviço" required value={name} onChange={(e) => setName(e.target.value)} />
        <Field
          label="Duração (minutos)"
          type="number"
          min={5}
          max={600}
          step={5}
          required
          value={duration}
          onChange={(e) => setDuration(e.target.value)}
        />
        <Field
          label="Preço no dinheiro/Pix (R$)"
          inputMode="numeric"
          placeholder="R$ 0,00"
          value={price}
          onChange={(e) => setPrice(maskMoney(e.target.value))}
        />
        <Field
          label="Preço no cartão (R$)"
          inputMode="numeric"
          placeholder="Mesmo valor"
          value={cardPrice}
          onChange={(e) => setCardPrice(maskMoney(e.target.value))}
          hint="Só se for diferente. As taxas das maquininhas ficam em Pagamentos."
        />
        <Field
          label="Retorno sugerido (dias)"
          type="number"
          min={1}
          max={730}
          placeholder="Sem retorno"
          value={returnDays}
          onChange={(e) => setReturnDays(e.target.value)}
          hint="Ex.: design a cada 20 dias. A cliente entra em Clientes › Retornos quando chega a hora de voltar."
        />
        <Field
          label="Parte da profissional (%)"
          type="number"
          min={0}
          max={100}
          required
          value={share}
          onChange={(e) => setShare(e.target.value)}
          hint={
            priceCents > 0
              ? `Profissional ${formatPrice(pro)} · studio ${formatPrice(priceCents - pro)}`
              : 'O restante fica com o studio.'
          }
        />
      </div>
      {service && (
        <div className="mb-5 flex items-center justify-between gap-4 rounded-xl bg-fundo px-4 py-3">
          <span className="text-sm">Serviço ativo (aparece na agenda)</span>
          <Switch checked={active} label="Serviço ativo" onChange={() => setActive(!active)} />
        </div>
      )}
      <Button type="submit" disabled={busy}>
        Salvar serviço
      </Button>
    </form>
  );
}

function ServicesTab({ catalog, reload }: TabProps) {
  const [editing, setEditing] = useState<Service | 'new' | null>(null);
  const done = async () => {
    setEditing(null);
    await reload();
  };
  return (
    <>
      {editing ? (
        <ServiceForm key={editing === 'new' ? 'new' : editing.id} service={editing === 'new' ? undefined : editing} onDone={done} />
      ) : (
        <Button className="mb-4" onClick={() => setEditing('new')}>
          Novo serviço
        </Button>
      )}
      {catalog.services.length === 0 ? (
        <p className="text-tinta/70">Nenhum serviço cadastrado ainda.</p>
      ) : (
        <ul className="list-card">
          {catalog.services.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <p className={`font-medium ${s.active ? '' : 'text-tinta/40 line-through'}`}>{s.name}</p>
                <p className="text-sm text-tinta/60">
                  {s.durationMin} min · {s.priceCents > 0 ? formatPrice(s.priceCents) : 'sob consulta'}
                  {s.cardPriceCents ? ` (${formatPrice(s.cardPriceCents)} no cartão)` : ''} · {s.commissionPct}% para a profissional
                  {s.returnDays ? ` · retorno em ${s.returnDays} dias` : ''}
                  {!s.active && ' · inativo'}
                </p>
              </div>
              <Button variant="ghost" className="shrink-0" onClick={() => setEditing(s)}>
                Editar
              </Button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function ProfessionalForm({
  professional,
  services,
  onDone,
}: {
  professional?: Professional;
  services: Service[];
  onDone: () => Promise<void>;
}) {
  const [name, setName] = useState(professional?.name ?? '');
  const [serviceIds, setServiceIds] = useState<string[]>(professional?.serviceIds ?? []);
  const [active, setActive] = useState(professional?.active ?? true);
  const [earns, setEarns] = useState(professional?.earnsCommission ?? true);
  // Login de acesso ligado à profissional (só a admin vê e muda).
  const { me } = useAuth();
  const isAdmin = me?.role === 'admin';
  const [userId, setUserId] = useState(professional?.userId ?? '');
  const [users, setUsers] = useState<UserSummary[]>([]);
  useEffect(() => {
    if (isAdmin && professional) api<UserSummary[]>('/users').then(setUsers).catch(() => {});
  }, [isAdmin, professional]);
  const { busy, error, submit } = useSubmit(async () => {
    const body = {
      name,
      serviceIds,
      active,
      earnsCommission: earns,
      ...(isAdmin && professional && userId !== (professional.userId ?? '') ? { userId: userId || null } : {}),
    };
    if (professional) await api(`/professionals/${professional.id}`, { method: 'PATCH', body });
    else await api('/professionals', { method: 'POST', body });
    await onDone();
  });
  const toggle = (id: string) =>
    setServiceIds(serviceIds.includes(id) ? serviceIds.filter((s) => s !== id) : [...serviceIds, id]);

  return (
    <form onSubmit={submit} className="card mb-6 p-5 md:p-6">
      <h2 className="mb-4 text-xl font-semibold">{professional ? `Editar ${professional.name}` : 'Nova profissional'}</h2>
      {error && <Alert>{error}</Alert>}
      {professional && <ProfessionalPhotoField professional={professional} onChanged={(p) => Object.assign(professional, p)} />}
      <Field label="Nome" required value={name} onChange={(e) => setName(e.target.value)} />
      {isAdmin && professional && (
        <div className="mb-4">
          <Select label="Login de acesso" value={userId} onChange={(e) => setUserId(e.target.value)}>
            <option value="">Nenhum (não usa o sistema)</option>
            {users
              .filter((u) => u.active || u.id === userId)
              .map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} · {u.email}
                </option>
              ))}
          </Select>
          <p className="-mt-2 text-xs text-tinta/45">Quando ela entra, a agenda e o início já abrem nela. Ela continua vendo a agenda de todas, para marcar encaixes.</p>
        </div>
      )}
      <fieldset className="mb-4">
        <legend className="mb-2 text-sm font-medium text-tinta/80">Serviços que faz</legend>
        {services.length === 0 ? (
          <p className="text-sm text-tinta/60">Cadastre os serviços primeiro, na aba Serviços.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {services.filter((s) => s.active || serviceIds.includes(s.id)).map((s) => (
              <label
                key={s.id}
                className={`cursor-pointer rounded-full px-3 py-1.5 text-sm ring-1 ${
                  serviceIds.includes(s.id) ? 'bg-bordo text-offwhite ring-bordo' : 'bg-white ring-linha'
                }`}
              >
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={serviceIds.includes(s.id)}
                  onChange={() => toggle(s.id)}
                />
                {s.name}
              </label>
            ))}
          </div>
        )}
      </fieldset>
      <div className="mb-5 list-card">
        <div className="flex items-center justify-between gap-4 px-4 py-3">
          <span>
            <span className="block text-sm">Recebe repasse dos atendimentos</span>
            <span className="block text-xs text-tinta/45">Desligue para a dona: o valor todo fica com o studio.</span>
          </span>
          <Switch checked={earns} label="Recebe repasse" onChange={() => setEarns(!earns)} />
        </div>
        {professional && (
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <span className="text-sm">Aparece na agenda</span>
            <Switch checked={active} label="Aparece na agenda" onChange={() => setActive(!active)} />
          </div>
        )}
      </div>
      <Button type="submit" disabled={busy}>
        Salvar profissional
      </Button>
    </form>
  );
}

function ProfessionalsTab({ catalog, reload }: TabProps) {
  const [editing, setEditing] = useState<Professional | 'new' | null>(null);
  const names = new Map(catalog.services.map((s) => [s.id, s.name]));
  const done = async () => {
    setEditing(null);
    await reload();
  };
  return (
    <>
      {editing ? (
        <ProfessionalForm
          key={editing === 'new' ? 'new' : editing.id}
          professional={editing === 'new' ? undefined : editing}
          services={catalog.services}
          onDone={done}
        />
      ) : (
        <Button className="mb-4" onClick={() => setEditing('new')}>
          Nova profissional
        </Button>
      )}
      {catalog.professionals.length === 0 ? (
        <p className="text-tinta/70">Nenhuma profissional cadastrada ainda.</p>
      ) : (
        <ul className="list-card">
          {catalog.professionals.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 p-4">
              <ProfessionalAvatar name={p.name} photoUrl={p.photoUrl} className="size-10 text-[13px]" />
              <div className="min-w-0 flex-1">
                <p className={`font-medium ${p.active ? '' : 'text-tinta/40 line-through'}`}>{p.name}</p>
                <p className="text-sm text-tinta/60">
                  {p.serviceIds.map((id) => names.get(id)).filter(Boolean).join(', ') || 'Nenhum serviço'}
                </p>
              </div>
              <Button variant="ghost" className="shrink-0" onClick={() => setEditing(p)}>
                Editar
              </Button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function HoursEditor({
  initial,
  label,
  onSave,
}: {
  initial: WeeklyHours[];
  label: string;
  onSave: (hours: WeeklyHours[]) => Promise<void>;
}) {
  const [rows, setRows] = useState(() =>
    WEEKDAY_LABELS.map((_, weekday) => {
      const found = initial.find((h) => h.weekday === weekday);
      return { weekday, on: Boolean(found), start: found?.start ?? '09:00', end: found?.end ?? '18:00' };
    }),
  );
  const [saved, setSaved] = useState(false);
  const { busy, error, submit } = useSubmit(async () => {
    await onSave(rows.filter((r) => r.on).map(({ weekday, start, end }) => ({ weekday, start, end })));
    setSaved(true);
  });
  const update = (weekday: number, patch: Partial<(typeof rows)[number]>) => {
    setSaved(false);
    setRows(rows.map((r) => (r.weekday === weekday ? { ...r, ...patch } : r)));
  };

  return (
    <form onSubmit={submit} className="card p-4 md:p-6">
      {error && <Alert>{error}</Alert>}
      <ul className="divide-y divide-linha">
        {rows.map((r) => (
          <li key={r.weekday} className="flex flex-wrap items-center gap-3 py-2">
            <label className="flex w-32 items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={r.on}
                onChange={(e) => update(r.weekday, { on: e.target.checked })}
              />
              {WEEKDAY_LABELS[r.weekday]}
            </label>
            {r.on ? (
              <div className="flex items-center gap-2 text-sm">
                <input
                  type="time"
                  aria-label={`${label}: início de ${WEEKDAY_LABELS[r.weekday]}`}
                  value={r.start}
                  onChange={(e) => update(r.weekday, { start: e.target.value })}
                  className="rounded-lg border border-linha px-2 py-1"
                />
                às
                <input
                  type="time"
                  aria-label={`${label}: fim de ${WEEKDAY_LABELS[r.weekday]}`}
                  value={r.end}
                  onChange={(e) => update(r.weekday, { end: e.target.value })}
                  className="rounded-lg border border-linha px-2 py-1"
                />
              </div>
            ) : (
              <span className="text-sm text-tinta/50">Fechado</span>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-4 flex items-center gap-3">
        <Button type="submit" disabled={busy}>
          Salvar horários
        </Button>
        {saved && <span role="status" className="text-sm text-tinta/60">Horários salvos.</span>}
      </div>
    </form>
  );
}

function HoursTab({ catalog, reload }: TabProps) {
  const [who, setWho] = useState<string>('studio');
  const professional = catalog.professionals.find((p) => p.id === who);
  const initial = who === 'studio' ? catalog.hours.studio : (catalog.hours.professionals[who] ?? []);
  const save = async (hours: WeeklyHours[]) => {
    const path = who === 'studio' ? '/hours/studio' : `/professionals/${who}/hours`;
    await api<HoursView>(path, { method: 'PUT', body: hours });
    await reload();
  };

  return (
    <>
      <div className="max-w-xs">
        <Select label="Horário de" value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="studio">Studio (funcionamento)</option>
          {catalog.professionals
            .filter((p) => p.active)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </Select>
      </div>
      <p className="mb-4 text-sm text-tinta/60">
        {who === 'studio'
          ? 'Dias e horários em que o studio abre.'
          : `Jornada da ${professional?.name}. Almoço e folgas são marcados como bloqueio na agenda.`}
      </p>
      <HoursEditor key={who} initial={initial} label={professional?.name ?? 'Studio'} onSave={save} />
    </>
  );
}
