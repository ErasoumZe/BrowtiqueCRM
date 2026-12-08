import {
  addDays,
  EXPENSE_CATEGORY_LABELS,
  formatCents,
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHODS,
  CARD_BRAND_LABELS,
  todaySp,
  type CashSummary,
  type Expense,
  type Payment,
} from '@browtique/shared';
import { ArrowDownLeft, ArrowUpRight, ChevronLeft, ChevronRight, CreditCard, Landmark, Minus, Percent, Plus, Trash2, Wallet } from 'lucide-react';
import { Link } from 'react-router';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { PendingCharges, PixSettingsDialog } from '../components/payments/PixUi';
import { formatLongDate, formatNumericDate } from '../catalog';
import { CommissionsView } from '../components/finance/CommissionsView';
import { ExpenseDialog, PaymentDialog } from '../components/finance/EntryDialogs';
import { Alert, Button, Empty, PageTitle, Segmented, SectionTitle } from '../components/ui';

type View = 'dia' | 'mes';

const monthFormat = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });

function monthRange(date: string) {
  const [y, m] = date.split('-').map(Number);
  const first = new Date(Date.UTC(y!, m! - 1, 1));
  const last = new Date(Date.UTC(y!, m!, 0));
  return { from: first.toISOString().slice(0, 10), to: last.toISOString().slice(0, 10), label: monthFormat.format(first) };
}

function shiftMonth(date: string, delta: number) {
  const [y, m] = date.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1 + delta, 1)).toISOString().slice(0, 10);
}

function Stat({ label, value, tone, icon }: { label: string; value: number; tone: 'in' | 'out' | 'total'; icon: ReactNode }) {
  return (
    <div className="card p-4 sm:p-5">
      <div className="flex items-center gap-2 text-[13px] leading-tight text-tinta/55 sm:text-sm">
        <span
          className={`flex size-7 shrink-0 items-center justify-center rounded-full ${
            tone === 'in' ? 'bg-rosa-claro/40 text-bordo' : tone === 'out' ? 'bg-tinta/[0.06] text-tinta/60' : 'bg-bordo text-white'
          }`}
        >
          {icon}
        </span>
        {label}
      </div>
      <p
        className={`mt-3 text-[22px] leading-none sm:text-[28px] font-semibold tracking-tight tabular-nums ${
          tone === 'total' && value < 0 ? 'text-bordo' : ''
        }`}
      >
        {formatCents(value)}
      </p>
    </div>
  );
}

function EntryRow({
  title,
  detail,
  amount,
  negative,
  onDelete,
}: {
  title: string;
  detail: string;
  amount: number;
  negative?: boolean;
  onDelete?: () => void;
}) {
  return (
    <li className="group flex items-center gap-3.5 px-4 py-3">
      <span
        className={`flex size-9 shrink-0 items-center justify-center rounded-full ${
          negative ? 'bg-tinta/[0.06] text-tinta/50' : 'bg-rosa-claro/40 text-bordo'
        }`}
      >
        {negative ? <ArrowUpRight className="size-4" /> : <ArrowDownLeft className="size-4" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{title}</span>
        <span className="block truncate text-sm text-tinta/50">{detail}</span>
      </span>
      <span className={`font-semibold tabular-nums ${negative ? 'text-tinta/70' : 'text-bordo'}`}>
        {negative ? '−' : '+'} {formatCents(amount)}
      </span>
      {onDelete && (
        <button
          type="button"
          onClick={onDelete}
          aria-label={`Excluir ${title}`}
          className="rounded-full p-1.5 text-tinta/25 opacity-0 transition group-hover:opacity-100 hover:bg-bordo/[0.06] hover:text-bordo focus:opacity-100"
        >
          <Trash2 className="size-4" />
        </button>
      )}
    </li>
  );
}

export function CashPage() {
  const { me } = useAuth();
  const [view, setView] = useState<View>('dia');
  const [date, setDate] = useState(todaySp);
  const [summary, setSummary] = useState<CashSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'payment' | 'expense' | null>(null);
  const [section, setSection] = useState<'movimento' | 'repasses'>('movimento');
  // ?pix=1 abre direto o cadastro da chave (atalho vindo do WhatsApp).
  const [pixOpen, setPixOpen] = useState(() => new URLSearchParams(window.location.search).has('pix'));

  const range = view === 'dia' ? { from: date, to: date, label: formatLongDate(date) } : monthRange(date);

  const load = useCallback(async () => {
    try {
      setSummary(await api<CashSummary>(`/finance/summary?from=${range.from}&to=${range.to}`));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [range.from, range.to]);

  useEffect(() => {
    void load();
  }, [load]);

  const step = (delta: number) => setDate(view === 'dia' ? addDays(date, delta) : shiftMonth(date, delta));

  async function remove(kind: 'payments' | 'expenses', entry: Payment | Expense) {
    if (!window.confirm(`Excluir "${entry.description}" (${formatCents(entry.amountCents)})?`)) return;
    try {
      await api(`/finance/${kind}/${entry.id}`, { method: 'DELETE' });
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const isAdmin = me?.role === 'admin';
  const paymentDetail = (p: Payment) =>
    [
      view === 'mes' ? formatNumericDate(p.date).slice(0, 5) : null,
      p.client?.name,
      p.appointment ? `${p.appointment.start} com ${p.appointment.professional}` : null,
      PAYMENT_METHOD_LABELS[p.method] + (p.installments && p.installments > 1 ? ` ${p.installments}x` : ''),
      p.cardBrand ? CARD_BRAND_LABELS[p.cardBrand] : null,
      p.machine?.name,
      p.feeCents > 0 ? `taxa ${formatCents(p.feeCents)}` : null,
    ]
      .filter(Boolean)
      .join(' · ');

  const maxMethod = Math.max(1, ...Object.values(summary?.incomeByMethod ?? { pix: 0 }));

  return (
    <section className="max-w-4xl">
      <PageTitle
        subtitle={<span className="inline-block first-letter:uppercase">{range.label}</span>}
        actions={
          <>
            {isAdmin && (
              <Link
                to="/pagamentos"
                className="inline-flex h-10 items-center gap-2 rounded-full bg-tinta/[0.06] px-4.5 text-sm font-medium transition hover:bg-tinta/[0.1]"
              >
                <CreditCard className="size-4" strokeWidth={2} />
                Maquininhas e taxas
              </Link>
            )}
            {isAdmin && (
              <Button variant="ghost" onClick={() => setPixOpen(true)}>
                <Landmark className="size-4" strokeWidth={2} />
                Chave Pix
              </Button>
            )}
            <Button variant="ghost" onClick={() => setDialog('expense')}>
              <Minus className="size-4" strokeWidth={2.4} />
              Nova despesa
            </Button>
            <Button onClick={() => setDialog('payment')}>
              <Plus className="size-4" strokeWidth={2.4} />
              Novo recebimento
            </Button>
          </>
        }
      >
        Caixa
      </PageTitle>

      <PendingCharges onChanged={() => void load()} />

      <div className="mb-5">
        <Segmented
          label="Seção do caixa"
          value={section}
          onChange={(next) => {
            setSection(next);
            // Repasses são acertados por mês.
            if (next === 'repasses') setView('mes');
          }}
          options={[
            { value: 'movimento', label: 'Movimento' },
            { value: 'repasses', label: 'Repasses' },
          ]}
        />
      </div>

      <div className="mb-6 flex flex-wrap items-center gap-2">
        <div className="flex h-10 items-center rounded-full bg-white shadow-card ring-1 ring-linha/80">
          <button type="button" aria-label="Anterior" onClick={() => step(-1)} className="flex size-10 items-center justify-center rounded-full text-tinta/60 hover:text-bordo">
            <ChevronLeft className="size-[18px]" />
          </button>
          <span className="min-w-28 px-1 text-center text-sm font-medium tabular-nums first-letter:uppercase">
            {view === 'dia' ? formatNumericDate(date) : range.label}
          </span>
          <button type="button" aria-label="Próximo" onClick={() => step(1)} className="flex size-10 items-center justify-center rounded-full text-tinta/60 hover:text-bordo">
            <ChevronRight className="size-[18px]" />
          </button>
        </div>
        <Button variant="ghost" onClick={() => setDate(todaySp())}>
          Hoje
        </Button>
        {section === 'movimento' && (
        <Segmented
          label="Período"
          value={view}
          onChange={setView}
          options={[
            { value: 'dia', label: 'Dia' },
            { value: 'mes', label: 'Mês' },
          ]}
        />
        )}
      </div>

      {error && <Alert>{error}</Alert>}

      {section === 'repasses' && <CommissionsView from={range.from} to={range.to} />}

      {section === 'movimento' && summary && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <Stat label="Entradas" value={summary.incomeCents} tone="in" icon={<ArrowDownLeft className="size-4" />} />
            <Stat label="Taxas das maquininhas" value={summary.feeCents} tone="out" icon={<Percent className="size-4" />} />
            <Stat label="Saídas" value={summary.expenseCents} tone="out" icon={<ArrowUpRight className="size-4" />} />
            <Stat label="Saldo" value={summary.balanceCents} tone="total" icon={<Wallet className="size-4" />} />
          </div>

          <div className="card mt-4 grid grid-cols-2 gap-4 p-4 sm:grid-cols-4 sm:p-5">
            {PAYMENT_METHODS.map((m) => (
              <div key={m}>
                <p className="text-sm text-tinta/50">{PAYMENT_METHOD_LABELS[m]}</p>
                <p className="mt-0.5 font-semibold tabular-nums">{formatCents(summary.incomeByMethod[m])}</p>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-tinta/[0.06]">
                  <div
                    className="h-full rounded-full bg-rosa transition-all duration-500 ease-apple"
                    style={{ width: `${(summary.incomeByMethod[m] / maxMethod) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          <SectionTitle>Entradas</SectionTitle>
          {summary.payments.length === 0 ? (
            <Empty icon={<ArrowDownLeft className="size-7" strokeWidth={1.5} />}>Nenhum recebimento no período.</Empty>
          ) : (
            <ul className="list-card">
              {[...summary.payments].reverse().map((p) => (
                <EntryRow
                  key={p.id}
                  title={p.description}
                  detail={paymentDetail(p)}
                  amount={p.amountCents}
                  onDelete={isAdmin ? () => void remove('payments', p) : undefined}
                />
              ))}
            </ul>
          )}

          <SectionTitle>Saídas</SectionTitle>
          {summary.expenses.length === 0 ? (
            <Empty icon={<ArrowUpRight className="size-7" strokeWidth={1.5} />}>Nenhuma despesa no período.</Empty>
          ) : (
            <ul className="list-card">
              {[...summary.expenses].reverse().map((e) => (
                <EntryRow
                  key={e.id}
                  negative
                  title={e.description}
                  detail={[
                    view === 'mes' ? formatNumericDate(e.date).slice(0, 5) : null,
                    EXPENSE_CATEGORY_LABELS[e.category],
                    PAYMENT_METHOD_LABELS[e.method],
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  amount={e.amountCents}
                  onDelete={isAdmin ? () => void remove('expenses', e) : undefined}
                />
              ))}
            </ul>
          )}
        </>
      )}

      {dialog === 'payment' && (
        <PaymentDialog
          date={view === 'dia' ? date : todaySp()}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            void load();
          }}
        />
      )}
      {dialog === 'expense' && (
        <ExpenseDialog
          date={view === 'dia' ? date : todaySp()}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            void load();
          }}
        />
      )}
      {pixOpen && <PixSettingsDialog onClose={() => setPixOpen(false)} />}
    </section>
  );
}
