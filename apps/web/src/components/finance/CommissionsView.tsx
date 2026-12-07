import { formatCents, todaySp, type CommissionReport, type CommissionRow, type PaymentMethod } from '@browtique/shared';
import { Check, ChevronDown, HandCoins } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from '../../api';
import { useAuth } from '../../auth';
import { formatNumericDate } from '../../catalog';
import { Modal } from '../Modal';
import { Alert, Button, Empty, Initials } from '../ui';
import { MethodPicker } from './EntryDialogs';

function PayoutDialog({
  row,
  from,
  to,
  onClose,
  onDone,
}: {
  row: CommissionRow;
  from: string;
  to: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const due = row.commissionCents - row.settledCents;
  const [method, setMethod] = useState<PaymentMethod>('pix');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const today = todaySp();

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await api('/finance/payouts', {
        method: 'POST',
        body: { professionalId: row.professional.id, from, to, method, date: today < to ? today : to },
      });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`Repasse da ${row.professional.name}`} onClose={onClose}>
      {error && <Alert>{error}</Alert>}
      <div className="mb-5 rounded-2xl bg-fundo p-5 text-center">
        <p className="text-sm text-tinta/55">Valor a repassar</p>
        <p className="mt-1 text-[34px] leading-none font-semibold tracking-tight text-bordo tabular-nums">{formatCents(due)}</p>
        {row.settledCents > 0 && (
          <p className="mt-2 text-xs text-tinta/45">Já repassado neste período: {formatCents(row.settledCents)}</p>
        )}
      </div>
      <MethodPicker value={method} onChange={setMethod} />
      <p className="mb-5 text-sm text-tinta/55">
        O valor entra como despesa (Pessoal) no Caixa. Lançou errado? Exclua a despesa no Caixa e o acerto é desfeito.
      </p>
      <Button size="lg" className="w-full" disabled={busy} onClick={() => void confirm()}>
        Lançar repasse
      </Button>
    </Modal>
  );
}

/**
 * Repasses do período: do valor recebido em cada atendimento, a parte da profissional
 * (% do serviço, gravada na hora do pagamento) e a parte que fica com o studio.
 */
export function CommissionsView({ from, to }: { from: string; to: string }) {
  const { me } = useAuth();
  const [report, setReport] = useState<CommissionReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paying, setPaying] = useState<CommissionRow | null>(null);

  const load = useCallback(() => {
    api<CommissionReport>(`/finance/commissions?from=${from}&to=${to}`)
      .then((r) => {
        setReport(r);
        setError(null);
      })
      .catch((err) => setError(errorMessage(err)));
  }, [from, to]);

  useEffect(() => {
    load();
  }, [load]);

  if (error) return <Alert>{error}</Alert>;
  if (!report) return <p className="text-tinta/50">Carregando…</p>;
  if (report.rows.length === 0) {
    return (
      <Empty icon={<HandCoins className="size-8" strokeWidth={1.5} />}>
        Nenhum atendimento pago com repasse neste período. Os repasses aparecem quando o pagamento é
        registrado no horário da agenda.
      </Empty>
    );
  }

  const received = report.rows.reduce((s, r) => s + r.receivedCents, 0);

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="card p-5">
          <p className="text-sm text-tinta/55">Recebido em atendimentos</p>
          <p className="mt-3 text-[28px] leading-none font-semibold tracking-tight tabular-nums">{formatCents(received)}</p>
        </div>
        <div className="card p-5">
          <p className="text-sm text-tinta/55">Parte das profissionais</p>
          <p className="mt-3 text-[28px] leading-none font-semibold tracking-tight tabular-nums text-bordo">
            {formatCents(report.totalCommissionCents)}
          </p>
        </div>
        <div className="card p-5">
          <p className="text-sm text-tinta/55">Parte do studio</p>
          <p className="mt-3 text-[28px] leading-none font-semibold tracking-tight tabular-nums">
            {formatCents(received - report.totalCommissionCents)}
          </p>
        </div>
      </div>

      <div className="mt-8 space-y-3">
        {report.rows.map((row) => {
          const due = row.commissionCents - row.settledCents;
          return (
            <details key={row.professional.id} className="group list-card">
              <summary className="flex cursor-pointer list-none items-center gap-3.5 px-4 py-3.5">
                <Initials name={row.professional.name} />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{row.professional.name}</span>
                  <span className="block text-sm text-tinta/50">
                    {row.items.length} {row.items.length === 1 ? 'atendimento' : 'atendimentos'} · recebido{' '}
                    {formatCents(row.receivedCents)}
                  </span>
                </span>
                <span className="text-right">
                  {due > 0 ? (
                    <>
                      <span className="block text-xs text-tinta/45">a repassar</span>
                      <span className="block font-semibold text-bordo tabular-nums">{formatCents(due)}</span>
                    </>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-sm font-medium text-tinta/60">
                      <Check className="size-4 text-bordo" strokeWidth={2.4} /> Repassado {formatCents(row.settledCents)}
                    </span>
                  )}
                </span>
                <ChevronDown className="size-[18px] text-tinta/30 transition group-open:rotate-180" />
              </summary>
              <ul className="divide-y divide-linha/80 border-t border-linha/80 bg-fundo/50">
                {row.items.map((i) => (
                  <li key={i.paymentId} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                    <span className="w-12 shrink-0 tabular-nums text-tinta/50">{formatNumericDate(i.date).slice(0, 5)}</span>
                    <span className="min-w-0 flex-1 truncate">
                      {i.service}
                      {i.client && <span className="text-tinta/45"> · {i.client}</span>}
                    </span>
                    <span className="tabular-nums text-tinta/50">
                      {formatCents(i.receivedCents)} × {i.pct}%
                    </span>
                    <span className="w-24 text-right font-medium tabular-nums">{formatCents(i.commissionCents)}</span>
                  </li>
                ))}
                {me?.role === 'admin' && due > 0 && (
                  <li className="flex items-center justify-between gap-3 px-4 py-3">
                    <span className="text-sm text-tinta/55">
                      {row.settledCents > 0 ? `Já repassado ${formatCents(row.settledCents)}. ` : ''}Falta {formatCents(due)}.
                    </span>
                    <Button onClick={() => setPaying(row)}>Lançar repasse</Button>
                  </li>
                )}
              </ul>
            </details>
          );
        })}
      </div>

      {paying && (
        <PayoutDialog
          row={paying}
          from={from}
          to={to}
          onClose={() => setPaying(null)}
          onDone={() => {
            setPaying(null);
            load();
          }}
        />
      )}
    </>
  );
}
