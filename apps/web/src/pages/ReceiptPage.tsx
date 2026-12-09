import { formatCents, formatPhone, STATUS_LABELS, type Appointment } from '@browtique/shared';
import { Printer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Navigate, useParams, useSearchParams } from 'react-router';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { Logo } from '../brand/Logo';
import { formatLongDate } from '../catalog';
import { Button } from '../components/ui';

/** Endereço que vai no recibo (o mesmo da resposta rápida "Endereço"). */
const STUDIO = {
  name: 'Browtique — Sobrancelhas & Estética',
  address: 'Rua Halfeld, 525, loja 116 — Galeria Comercial Solar',
};

/** Recibo do atendimento (como o "Gerar recibo" da agenda antiga): imprimir ou salvar em PDF pelo navegador. */
export function ReceiptPage() {
  const { me, loading } = useAuth();
  const { id } = useParams();
  const [params] = useSearchParams();
  const [a, setA] = useState<Appointment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const date = params.get('d') ?? '';

  useEffect(() => {
    if (!me || !date) return;
    api<Appointment[]>(`/appointments?from=${date}&to=${date}`)
      .then((list) => {
        const found = list.find((x) => x.id === id);
        if (found) setA(found);
        else setError('Atendimento não encontrado.');
      })
      .catch((err) => setError(errorMessage(err)));
  }, [me, date, id]);

  if (loading) return null;
  if (!me) return <Navigate to="/login" replace />;

  const today = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'long' }).format(new Date());
  const paid = a ? Math.min(a.paidCents, a.priceCents || a.paidCents) : 0;

  return (
    <main className="min-h-dvh bg-fundo px-4 py-8 print:bg-white print:p-0">
      <div className="mx-auto mb-4 flex max-w-xl justify-end print:hidden">
        <Button onClick={() => window.print()} disabled={!a}>
          <Printer className="size-4" /> Imprimir ou salvar PDF
        </Button>
      </div>
      <article className="mx-auto max-w-xl rounded-3xl bg-white p-8 shadow-card ring-1 ring-linha/70 print:max-w-none print:rounded-none print:shadow-none print:ring-0">
        <header className="mb-8 flex items-start justify-between gap-4 border-b border-linha pb-6">
          <div>
            <Logo className="h-7 text-bordo" />
            <p className="mt-2 text-sm text-tinta/60">{STUDIO.name}</p>
            <p className="text-sm text-tinta/60">{STUDIO.address}</p>
          </div>
          <div className="text-right">
            <h1 className="text-2xl font-semibold">Recibo</h1>
            {a && <p className="text-xs text-tinta/45">nº {a.id.slice(0, 8).toUpperCase()}</p>}
          </div>
        </header>

        {error && <p className="text-bordo">{error}</p>}
        {!a && !error && <p className="text-tinta/50">Carregando…</p>}
        {a && (
          <>
            <p className="mb-6 text-[15px] leading-relaxed">
              Recebemos de <strong>{a.client.name}</strong> ({formatPhone(a.client.phone)}) a quantia de{' '}
              <strong>{formatCents(paid)}</strong> referente ao atendimento abaixo.
            </p>
            <dl className="mb-8 divide-y divide-linha/70 rounded-2xl ring-1 ring-linha/70">
              {(
                [
                  ['Serviço', a.service.name],
                  ['Profissional', a.professional.name],
                  ['Data', `${formatLongDate(a.date)}, ${a.start} às ${a.end}`],
                  ['Valor do serviço', a.fullPriceCents > 0 ? formatCents(a.fullPriceCents) : 'Sob consulta'],
                  ...(a.discountPct > 0 ? [['Desconto', `${a.discountPct}% (${formatCents(a.fullPriceCents - a.priceCents)})`]] : []),
                  ['Valor do atendimento', a.priceCents > 0 ? formatCents(a.priceCents) : '—'],
                  ['Valor pago', formatCents(a.paidCents)],
                  ['Situação', STATUS_LABELS[a.status]],
                ] as [string, string][]
              ).map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 px-4 py-2.5 text-sm">
                  <dt className="text-tinta/55">{k}</dt>
                  <dd className="text-right font-medium">{v}</dd>
                </div>
              ))}
            </dl>
            <p className="mb-14 text-sm text-tinta/60">{today}.</p>
            <div className="mx-auto w-64 border-t border-tinta/40 pt-2 text-center text-sm text-tinta/60">{STUDIO.name.split(' — ')[0]}</div>
          </>
        )}
      </article>
    </main>
  );
}
