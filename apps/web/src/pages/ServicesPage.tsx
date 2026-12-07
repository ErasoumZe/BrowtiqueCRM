import {
  formatPrice,
  parsePriceToCents,
  WEEKDAY_LABELS,
  type HoursView,
  type Professional,
  type Service,
  type WeeklyHours,
} from '@browtique/shared';
import { useState, type FormEvent } from 'react';
import { api, ApiError, errorMessage } from '../api';
import { useCatalog, type Catalog } from '../catalog';
import { Select } from '../components/Modal';
import { Alert, Button, Field, PageTitle } from '../components/ui';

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
      <PageTitle>Serviços e horários</PageTitle>
      <div role="tablist" className="mb-6 flex gap-1 rounded-xl bg-white p-1 ring-1 ring-linha">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`flex-1 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
              tab === t.id ? 'bg-bordo text-offwhite' : 'text-preto/70 hover:bg-linha/50'
            }`}
          >
            {t.label}
          </button>
        ))}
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
  const [price, setPrice] = useState(service ? (service.priceCents / 100).toFixed(2).replace('.', ',') : '');
  const [active, setActive] = useState(service?.active ?? true);
  const { busy, error, submit } = useSubmit(async () => {
    const priceCents = parsePriceToCents(price || '0');
    if (priceCents === null) throw new ApiError(400, 'validation', 'Preço inválido.');
    const body = { name, durationMin: Number(duration), priceCents, active };
    if (service) await api(`/services/${service.id}`, { method: 'PATCH', body });
    else await api('/services', { method: 'POST', body });
    await onDone();
  });

  return (
    <form onSubmit={submit} className="mb-6 rounded-xl bg-white p-4 ring-1 ring-dourado md:p-6">
      <h2 className="mb-3 text-xl">{service ? `Editar ${service.name}` : 'Novo serviço'}</h2>
      {error && <Alert>{error}</Alert>}
      <div className="grid gap-x-4 sm:grid-cols-3">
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
          label="Preço (R$)"
          inputMode="decimal"
          placeholder="0,00"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
        />
      </div>
      {service && (
        <label className="mb-4 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          Serviço ativo (aparece na agenda)
        </label>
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
        <p className="text-preto/70">Nenhum serviço cadastrado ainda.</p>
      ) : (
        <ul className="divide-y divide-linha rounded-xl bg-white ring-1 ring-linha">
          {catalog.services.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <p className={`font-medium ${s.active ? '' : 'text-preto/40 line-through'}`}>{s.name}</p>
                <p className="text-sm text-preto/60">
                  {s.durationMin} min · {formatPrice(s.priceCents)}
                  {!s.active && ' · inativo'}
                </p>
              </div>
              <Button variant="ghost" onClick={() => setEditing(s)}>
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
  const { busy, error, submit } = useSubmit(async () => {
    const body = { name, serviceIds, active };
    if (professional) await api(`/professionals/${professional.id}`, { method: 'PATCH', body });
    else await api('/professionals', { method: 'POST', body });
    await onDone();
  });
  const toggle = (id: string) =>
    setServiceIds(serviceIds.includes(id) ? serviceIds.filter((s) => s !== id) : [...serviceIds, id]);

  return (
    <form onSubmit={submit} className="mb-6 rounded-xl bg-white p-4 ring-1 ring-dourado md:p-6">
      <h2 className="mb-3 text-xl">{professional ? `Editar ${professional.name}` : 'Nova profissional'}</h2>
      {error && <Alert>{error}</Alert>}
      <Field label="Nome" required value={name} onChange={(e) => setName(e.target.value)} />
      <fieldset className="mb-4">
        <legend className="mb-2 text-sm font-medium text-preto/80">Serviços que faz</legend>
        {services.length === 0 ? (
          <p className="text-sm text-preto/60">Cadastre os serviços primeiro, na aba Serviços.</p>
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
      {professional && (
        <label className="mb-4 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          Aparece na agenda
        </label>
      )}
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
        <p className="text-preto/70">Nenhuma profissional cadastrada ainda.</p>
      ) : (
        <ul className="divide-y divide-linha rounded-xl bg-white ring-1 ring-linha">
          {catalog.professionals.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <p className={`font-medium ${p.active ? '' : 'text-preto/40 line-through'}`}>{p.name}</p>
                <p className="text-sm text-preto/60">
                  {p.serviceIds.map((id) => names.get(id)).filter(Boolean).join(', ') || 'Nenhum serviço'}
                </p>
              </div>
              <Button variant="ghost" onClick={() => setEditing(p)}>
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
    <form onSubmit={submit} className="rounded-xl bg-white p-4 ring-1 ring-linha md:p-6">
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
              <span className="text-sm text-preto/50">Fechado</span>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-4 flex items-center gap-3">
        <Button type="submit" disabled={busy}>
          Salvar horários
        </Button>
        {saved && <span role="status" className="text-sm text-preto/60">Horários salvos.</span>}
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
      <p className="mb-4 text-sm text-preto/60">
        {who === 'studio'
          ? 'Dias e horários em que o studio abre.'
          : `Jornada da ${professional?.name}. Almoço e folgas são marcados como bloqueio na agenda.`}
      </p>
      <HoursEditor key={who} initial={initial} label={professional?.name ?? 'Studio'} onSave={save} />
    </>
  );
}
