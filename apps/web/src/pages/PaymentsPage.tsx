import {
  CARD_BRAND_LABELS,
  CARD_BRANDS,
  CARD_PROVIDER_LABELS,
  CARD_PROVIDERS,
  emptyRates,
  feeOf,
  formatCents,
  formatRate,
  grossFor,
  MAX_INSTALLMENTS,
  parseRate,
  rateFor,
  type CardBrand,
  type CardMachine,
  type CardMachineInput,
  type CardProvider,
  type CardRates,
  type MachineMethod,
  type Service,
} from '@browtique/shared';
import { Calculator, CreditCard, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { api, errorMessage } from '../api';
import { useCatalog } from '../catalog';
import { Select } from '../components/Modal';
import { MoneyField } from '../components/finance/EntryDialogs';
import { CardBrandLogo, PixLogo, ProviderLogo } from '../components/payments/BrandLogos';
import { BrandPicker } from '../components/payments/CardFields';
import { Alert, Button, Empty, Field, PageTitle, SectionTitle, Switch } from '../components/ui';
import { centsToMoney, maskMoney, moneyToCents } from '../masks';

// ——— Editor de taxas ———————————————————————————————————————————————

/** As taxas viram texto ("3,15") para editar; chave: "pix", "debito.visa", "credito.visa.0". */
type RateText = Record<string, string>;

const show = (bp: number | null) => (bp === null ? '' : (bp / 100).toFixed(2).replace('.', ','));

function ratesToText(rates: CardRates): RateText {
  const t: RateText = { pix: show(rates.pix) };
  for (const b of CARD_BRANDS) {
    t[`debito.${b}`] = show(rates.debito[b]);
    rates.credito[b].forEach((v, i) => (t[`credito.${b}.${i}`] = show(v)));
  }
  return t;
}

/** Texto → taxas. Com "mesma taxa", a coluna da Visa vale para todas. Devolve a primeira célula inválida. */
function textToRates(t: RateText, same: boolean): { rates: CardRates } | { invalid: string } {
  const rates = emptyRates();
  const read = (key: string) => {
    const v = parseRate(t[key] ?? '');
    if (v === undefined) throw key;
    return v;
  };
  try {
    rates.pix = read('pix');
    for (const b of CARD_BRANDS) {
      const from = same ? 'visa' : b;
      rates.debito[b] = read(`debito.${from}`);
      for (let i = 0; i < MAX_INSTALLMENTS; i++) rates.credito[b][i] = read(`credito.${from}.${i}`);
    }
  } catch (key) {
    return { invalid: String(key) };
  }
  return { rates };
}

function RateInput({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const invalid = parseRate(value) === undefined;
  return (
    <div className="relative">
      <input
        aria-label={label}
        inputMode="decimal"
        placeholder="—"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^\d,.]/g, '').slice(0, 5))}
        className={`h-9 w-full rounded-lg border bg-white pr-6 pl-2.5 text-right text-sm tabular-nums outline-none transition placeholder:text-tinta/25 focus:border-rosa focus:ring-4 focus:ring-rosa/15 ${
          invalid ? 'border-bordo text-bordo' : 'border-linha'
        }`}
      />
      <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-xs text-tinta/35">%</span>
    </div>
  );
}

function MachineEditor({ machine, onDone, onCancel }: { machine?: CardMachine; onDone: () => void; onCancel: () => void }) {
  const [provider, setProvider] = useState<CardProvider>(machine?.provider ?? 'stone');
  const [name, setName] = useState(machine?.name ?? CARD_PROVIDER_LABELS.stone);
  const [nameTouched, setNameTouched] = useState(Boolean(machine));
  const [maxInstallments, setMaxInstallments] = useState(machine?.maxInstallments ?? MAX_INSTALLMENTS);
  const [isDefault, setIsDefault] = useState(machine?.isDefault ?? false);
  const [active, setActive] = useState(machine?.active ?? true);
  const [same, setSame] = useState(machine?.sameForAllBrands ?? true);
  const [text, setText] = useState<RateText>(() => ratesToText(machine?.rates ?? emptyRates()));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const set = (key: string, v: string) => setText((t) => ({ ...t, [key]: v }));
  const columns: (CardBrand | 'todas')[] = same ? ['todas'] : [...CARD_BRANDS];
  const key = (col: CardBrand | 'todas') => (col === 'todas' ? 'visa' : col);

  function toggleSame() {
    // Separando por bandeira: todas começam com as taxas que já estavam preenchidas.
    if (same) {
      setText((t) => {
        const next = { ...t };
        for (const b of CARD_BRANDS) {
          next[`debito.${b}`] = t['debito.visa'] ?? '';
          for (let i = 0; i < MAX_INSTALLMENTS; i++) next[`credito.${b}.${i}`] = t[`credito.visa.${i}`] ?? '';
        }
        return next;
      });
    }
    setSame(!same);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const parsed = textToRates(text, same);
    if ('invalid' in parsed) {
      setError('Tem uma taxa que não é um número. Use o formato 3,15 (até 30%).');
      return;
    }
    const body: CardMachineInput = { name, provider, active, isDefault, maxInstallments, sameForAllBrands: same, rates: parsed.rates };
    setBusy(true);
    setError(null);
    try {
      if (machine) await api(`/card-machines/${machine.id}`, { method: 'PUT', body });
      else await api('/card-machines', { method: 'POST', body });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const rows: { label: ReactNode; field: (col: CardBrand | 'todas') => string }[] = [
    { label: 'Débito', field: (c) => `debito.${key(c)}` },
    ...Array.from({ length: maxInstallments }, (_, i) => ({
      label: i === 0 ? 'Crédito à vista' : `Crédito ${i + 1}x`,
      field: (c: CardBrand | 'todas') => `credito.${key(c)}.${i}`,
    })),
  ];

  return (
    <form onSubmit={submit} className="card mb-8 p-5 md:p-7">
      <h2 className="mb-1 text-xl font-semibold">{machine ? `Editar ${machine.name}` : 'Nova maquininha'}</h2>
      <p className="mb-5 text-sm text-tinta/55">Copie as taxas do aplicativo ou do contrato da maquininha. Deixe em branco o que ela não aceita.</p>
      {error && <Alert>{error}</Alert>}

      <p className="mb-2 text-[13px] font-medium text-tinta/70">Empresa</p>
      <div role="radiogroup" aria-label="Empresa da maquininha" className="mb-5 flex flex-wrap gap-2.5">
        {CARD_PROVIDERS.map((p) => (
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={provider === p}
            onClick={() => {
              setProvider(p);
              if (!nameTouched) setName(p === 'outra' ? '' : CARD_PROVIDER_LABELS[p]);
            }}
            className={`flex flex-col items-center gap-1 rounded-xl p-1.5 transition duration-200 ease-apple ${
              provider === p ? 'bg-rosa-claro/30 ring-2 ring-bordo' : 'hover:bg-tinta/[0.04]'
            }`}
          >
            <ProviderLogo provider={p} className="h-10 w-16" />
            <span className="text-[11px] text-tinta/60">{CARD_PROVIDER_LABELS[p]}</span>
          </button>
        ))}
      </div>

      <div className="grid gap-x-4 sm:grid-cols-2">
        <Field
          label="Nome (como vocês chamam)"
          placeholder="Stone do balcão"
          required
          value={name}
          onChange={(e) => {
            setNameTouched(true);
            setName(e.target.value);
          }}
        />
        <Select label="Parcela em até" value={String(maxInstallments)} onChange={(e) => setMaxInstallments(Number(e.target.value))}>
          {Array.from({ length: MAX_INSTALLMENTS }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {n === 1 ? 'Só à vista' : `${n}x`}
            </option>
          ))}
        </Select>
      </div>

      <div className="mb-5 grid gap-2 sm:grid-cols-3">
        <Toggle label="Maquininha principal" hint="Já vem escolhida no caixa" checked={isDefault} onChange={() => setIsDefault(!isDefault)} />
        <Toggle label="Mesma taxa em todas as bandeiras" checked={same} onChange={toggleSame} />
        {machine && <Toggle label="Em uso" checked={active} onChange={() => setActive(!active)} />}
      </div>

      <div className="mb-4 flex items-center gap-3 rounded-xl bg-fundo px-4 py-3">
        <PixLogo className="h-8 w-[51px]" />
        <span className="flex-1 text-sm">Pix na maquininha</span>
        <div className="w-24">
          <RateInput label="Taxa do Pix na maquininha" value={text.pix ?? ''} onChange={(v) => set('pix', v)} />
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl ring-1 ring-linha/70">
        <table className="w-full min-w-max border-collapse text-sm">
          <thead>
            <tr className="bg-fundo">
              <th className="sticky left-0 bg-fundo px-3 py-2.5 text-left font-medium text-tinta/60">Forma</th>
              {columns.map((c) => (
                <th key={c} className="px-2 py-2.5 font-medium">
                  {c === 'todas' ? (
                    <div className="flex items-center justify-center gap-1">
                      {CARD_BRANDS.map((b) => (
                        <CardBrandLogo key={b} brand={b} className="h-5 w-8" />
                      ))}
                    </div>
                  ) : (
                    <div className="flex justify-center">
                      <CardBrandLogo brand={c} className="h-6 w-[38px]" />
                    </div>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i} className="border-t border-linha/60">
                <td className="sticky left-0 bg-white px-3 py-1.5 whitespace-nowrap text-tinta/80">{row.label}</td>
                {columns.map((c) => (
                  <td key={c} className={`px-2 py-1.5 ${same ? 'w-40' : 'w-24'}`}>
                    <RateInput
                      label={`${row.label} ${c === 'todas' ? 'todas as bandeiras' : CARD_BRAND_LABELS[c]}`}
                      value={text[row.field(c)] ?? ''}
                      onChange={(v) => set(row.field(c), v)}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-6 flex gap-2">
        <Button type="submit" disabled={busy}>
          Salvar maquininha
        </Button>
        <Button type="button" variant="quiet" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl bg-fundo px-4 py-3">
      <span className="text-sm leading-tight">
        {label}
        {hint && <span className="block text-xs text-tinta/45">{hint}</span>}
      </span>
      <Switch checked={checked} label={label} onChange={onChange} />
    </div>
  );
}

// ——— Lista de maquininhas ——————————————————————————————————————————

function MachineCard({ machine, onEdit, onDelete }: { machine: CardMachine; onEdit: () => void; onDelete: () => void }) {
  const credit = rateFor(machine, 'credito', 'visa', 1);
  const debit = rateFor(machine, 'debito', 'visa');
  const lastInstallment = rateFor(machine, 'credito', 'visa', machine.maxInstallments);
  const accepted = CARD_BRANDS.filter((b) => rateFor(machine, 'debito', b) !== null || rateFor(machine, 'credito', b, 1) !== null);
  return (
    <li className={`card flex flex-col p-5 ${machine.active ? '' : 'opacity-55'}`}>
      <div className="flex items-start gap-3.5">
        <ProviderLogo provider={machine.provider} className="h-12 w-[77px] shrink-0 drop-shadow-sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{machine.name}</p>
          <p className="text-sm text-tinta/50">
            {CARD_PROVIDER_LABELS[machine.provider]}
            {!machine.active && ' · fora de uso'}
          </p>
          {machine.isDefault && (
            <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-rosa-claro/40 px-2 py-0.5 text-[11px] font-medium text-bordo">
              <Star className="size-3" fill="currentColor" /> Principal
            </span>
          )}
        </div>
      </div>
      <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
        {[
          ['Débito', debit],
          ['Crédito', credit],
          [`${machine.maxInstallments}x`, machine.maxInstallments > 1 ? lastInstallment : null],
        ].map(([label, bp]) => (
          <div key={label as string} className="rounded-xl bg-fundo px-2 py-2">
            <dt className="text-[11px] text-tinta/50">{label}</dt>
            <dd className="font-semibold tabular-nums">{bp === null ? '—' : formatRate(bp as number)}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 flex items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1">
          {(accepted.length ? accepted : []).map((b) => (
            <CardBrandLogo key={b} brand={b} className="h-5 w-8" />
          ))}
          {machine.rates.pix !== null && <PixLogo className="h-5 w-8" />}
          {accepted.length === 0 && machine.rates.pix === null && <span className="text-xs text-tinta/45">Taxas ainda não preenchidas</span>}
        </div>
        <div className="flex shrink-0 gap-1">
          <button type="button" onClick={onEdit} aria-label={`Editar ${machine.name}`} className="rounded-full p-2 text-tinta/50 hover:bg-tinta/[0.06] hover:text-bordo">
            <Pencil className="size-4" />
          </button>
          <button type="button" onClick={onDelete} aria-label={`Excluir ${machine.name}`} className="rounded-full p-2 text-tinta/40 hover:bg-bordo/[0.06] hover:text-bordo">
            <Trash2 className="size-4" />
          </button>
        </div>
      </div>
    </li>
  );
}

// ——— Simulador ———————————————————————————————————————————————————

function Simulator({ machines, services }: { machines: CardMachine[]; services: Service[] }) {
  const [amount, setAmount] = useState(() => centsToMoney(services.find((s) => s.priceCents > 0)?.priceCents ?? 5000));
  const [machineId, setMachineId] = useState(machines[0]?.id ?? '');
  const [brand, setBrand] = useState<CardBrand>('visa');
  const machine = machines.find((m) => m.id === machineId) ?? machines[0];
  const cents = moneyToCents(amount);
  if (!machine) return null;

  const rows: { label: string; method: MachineMethod; installments: number }[] = [
    ...(machine.rates.pix !== null ? [{ label: 'Pix na maquininha', method: 'pix' as const, installments: 1 }] : []),
    { label: 'Débito', method: 'debito', installments: 1 },
    ...Array.from({ length: machine.maxInstallments }, (_, i) => ({
      label: i === 0 ? 'Crédito à vista' : `Crédito ${i + 1}x`,
      method: 'credito' as const,
      installments: i + 1,
    })),
  ];

  return (
    <div className="card p-5 md:p-6">
      <div className="grid gap-x-4 sm:grid-cols-2">
        <MoneyField label="Valor do serviço" value={amount} onChange={setAmount} />
        <Select label="Maquininha" value={machine.id} onChange={(e) => setMachineId(e.target.value)}>
          {machines.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </Select>
      </div>
      {services.some((s) => s.priceCents > 0) && (
        <div className="-mt-1 mb-4 flex flex-wrap gap-1.5">
          {services
            .filter((s) => s.priceCents > 0 && s.active)
            .map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setAmount(centsToMoney(s.priceCents))}
                className="rounded-full bg-tinta/[0.05] px-3 py-1 text-xs text-tinta/70 transition hover:bg-rosa-claro/40 hover:text-bordo"
              >
                {s.name} · {formatCents(s.priceCents)}
              </button>
            ))}
        </div>
      )}
      {!machine.sameForAllBrands && (
        <div className="mb-4">
          <p className="mb-1.5 text-[13px] font-medium text-tinta/70">Bandeira</p>
          <BrandPicker value={brand} onChange={setBrand} />
        </div>
      )}
      <div className="overflow-x-auto rounded-xl ring-1 ring-linha/70">
        <table className="w-full min-w-[520px] text-sm">
          <thead>
            <tr className="bg-fundo text-left text-tinta/60">
              <th className="px-3 py-2.5 font-medium">Forma</th>
              <th className="px-3 py-2.5 text-right font-medium">Taxa</th>
              <th className="px-3 py-2.5 text-right font-medium">Fica com a maquininha</th>
              <th className="px-3 py-2.5 text-right font-medium">Cai na conta</th>
              <th className="px-3 py-2.5 text-right font-medium">Para receber {formatCents(cents)}, cobre</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-t border-linha/60">
              <td className="px-3 py-2">Dinheiro ou Pix na conta</td>
              <td className="px-3 py-2 text-right text-tinta/40">—</td>
              <td className="px-3 py-2 text-right text-tinta/40">—</td>
              <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatCents(cents)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{formatCents(cents)}</td>
            </tr>
            {rows.map((r) => {
              const bp = rateFor(machine, r.method, brand, r.installments);
              const fee = bp === null ? null : feeOf(cents, bp);
              const gross = bp === null ? null : grossFor(cents, bp);
              return (
                <tr key={r.label} className="border-t border-linha/60">
                  <td className="px-3 py-2 whitespace-nowrap">{r.label}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{bp === null ? <span className="text-tinta/35">não cadastrada</span> : formatRate(bp)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-tinta/60">{fee === null ? '' : `− ${formatCents(fee)}`}</td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">{fee === null ? '' : formatCents(cents - fee)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {gross === null ? '' : (
                      <>
                        {formatCents(gross)}
                        {r.installments > 1 && (
                          <span className="block text-xs text-tinta/45">
                            {r.installments}x de {formatCents(Math.ceil(gross / r.installments))}
                          </span>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ——— Valor no cartão por serviço ————————————————————————————————————

function CardPriceRow({ service, machine, onSaved }: { service: Service; machine: CardMachine | undefined; onSaved: () => void }) {
  const [value, setValue] = useState(service.cardPriceCents ? centsToMoney(service.cardPriceCents) : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bp = machine ? rateFor(machine, 'credito', 'visa', 1) : null;
  const suggestion = bp !== null && service.priceCents > 0 ? grossFor(service.priceCents, bp) : null;
  const cents = moneyToCents(value);
  const dirty = (service.cardPriceCents ?? 0) !== cents;

  async function save(next: number | null) {
    setBusy(true);
    setError(null);
    try {
      await api(`/services/${service.id}`, { method: 'PATCH', body: { cardPriceCents: next && next !== service.priceCents ? next : null } });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{service.name}</p>
        <p className="text-sm text-tinta/50">
          Dinheiro/Pix: {service.priceCents > 0 ? formatCents(service.priceCents) : 'sob consulta'}
          {suggestion !== null && suggestion !== cents && (
            <>
              {' · '}
              <button type="button" onClick={() => setValue(centsToMoney(suggestion))} className="font-medium text-bordo hover:underline">
                sugestão {formatCents(suggestion)}
              </button>
              <span className="text-tinta/40"> (repassa a taxa do crédito à vista)</span>
            </>
          )}
        </p>
        {error && <p className="mt-1 text-sm text-bordo">{error}</p>}
      </div>
      <div className="flex shrink-0 gap-2">
        <input
          aria-label={`Valor no cartão de ${service.name}`}
          inputMode="numeric"
          placeholder="Mesmo valor"
          value={value}
          onChange={(e) => setValue(maskMoney(e.target.value))}
          className="h-10 min-w-0 flex-1 rounded-xl border border-linha bg-white px-3 text-right text-[15px] tabular-nums outline-none transition placeholder:text-tinta/35 focus:border-rosa focus:ring-4 focus:ring-rosa/15 sm:w-36 sm:flex-none"
        />
        <Button variant={dirty ? 'primary' : 'ghost'} disabled={busy || !dirty} onClick={() => void save(cents || null)}>
          Salvar
        </Button>
      </div>
    </li>
  );
}

// ——— Página ————————————————————————————————————————————————————

export function PaymentsPage() {
  const [machines, setMachines] = useState<CardMachine[] | null>(null);
  const [editing, setEditing] = useState<CardMachine | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { catalog, reload } = useCatalog();

  const load = useCallback(async () => {
    try {
      setMachines(await api<CardMachine[]>('/card-machines'));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function remove(m: CardMachine) {
    if (!window.confirm(`Excluir a maquininha "${m.name}"? Os recebimentos antigos continuam com a taxa que tinham.`)) return;
    try {
      await api(`/card-machines/${m.id}`, { method: 'DELETE' });
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const active = useMemo(() => (machines ?? []).filter((m) => m.active), [machines]);
  const services = (catalog?.services ?? []).filter((s) => s.active);

  return (
    <section className="max-w-5xl">
      <PageTitle
        subtitle="Maquininhas, taxas de cada bandeira e quanto fica de cada forma de pagamento."
        actions={
          !editing && (
            <Button onClick={() => setEditing('new')}>
              <Plus className="size-4" strokeWidth={2.4} />
              Nova maquininha
            </Button>
          )
        }
      >
        Pagamentos
      </PageTitle>
      {error && <Alert>{error}</Alert>}

      {editing && (
        <MachineEditor
          key={editing === 'new' ? 'new' : editing.id}
          machine={editing === 'new' ? undefined : editing}
          onCancel={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            void load();
          }}
        />
      )}

      <SectionTitle>Maquininhas</SectionTitle>
      {machines && machines.length === 0 ? (
        <Empty icon={<CreditCard className="size-7" strokeWidth={1.5} />}>
          Nenhuma maquininha ainda. Cadastre a do studio com as taxas e o caixa passa a descontar sozinho.
        </Empty>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(machines ?? []).map((m) => (
            <MachineCard key={m.id} machine={m} onEdit={() => setEditing(m)} onDelete={() => void remove(m)} />
          ))}
        </ul>
      )}

      {active.length > 0 && (
        <>
          <SectionTitle>
            <span className="inline-flex items-center gap-2">
              <Calculator className="size-5 text-bordo" /> Quanto fica
            </span>
          </SectionTitle>
          <Simulator machines={active} services={services} />
        </>
      )}

      <SectionTitle>Valor no cartão</SectionTitle>
      <p className="-mt-1 mb-3 text-sm text-tinta/55">
        Quando o cartão custa mais que o dinheiro/Pix (ex.: R$ 50 no dinheiro, R$ 52 no cartão). Em branco, é o mesmo valor. A agenda já
        sugere esse valor quando a forma de pagamento é cartão.
      </p>
      {services.length === 0 ? (
        <p className="text-tinta/60">Nenhum serviço ativo.</p>
      ) : (
        <ul className="list-card">
          {services.map((s) => (
            <CardPriceRow key={`${s.id}-${s.cardPriceCents ?? 0}`} service={s} machine={active[0]} onSaved={() => void reload()} />
          ))}
        </ul>
      )}
    </section>
  );
}
