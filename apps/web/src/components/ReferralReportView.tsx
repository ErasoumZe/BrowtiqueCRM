import { formatPhone, type ReferralReport } from "@browtique/shared";
import { Users } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { api, errorMessage } from "../api";
import { Alert, Empty } from "./ui";

type Period = "mes" | "mes-passado" | "ano" | "tudo";
const PERIODS: { key: Period; label: string }[] = [
  { key: "mes", label: "Este mês" },
  { key: "mes-passado", label: "Mês passado" },
  { key: "ano", label: "Este ano" },
  { key: "tudo", label: "Tudo" },
];

function range(p: Period): { from: string; to: string } {
  const today = new Date().toLocaleDateString("en-CA", {
    timeZone: "America/Sao_Paulo",
  });
  const [y, m] = today.split("-").map(Number) as [number, number];
  const pad = (n: number) => String(n).padStart(2, "0");
  const lastDay = (yy: number, mm: number) =>
    new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  if (p === "mes") return { from: `${y}-${pad(m)}-01`, to: today };
  if (p === "mes-passado") {
    const py = m === 1 ? y - 1 : y;
    const pm = m === 1 ? 12 : m - 1;
    return {
      from: `${py}-${pad(pm)}-01`,
      to: `${py}-${pad(pm)}-${pad(lastDay(py, pm))}`,
    };
  }
  if (p === "ano") return { from: `${y}-01-01`, to: today };
  return { from: "2000-01-01", to: today };
}

/** Clientes › Indicações: quem mais indica, quantas vieram e vouchers por profissional, no período. */
export function ReferralReportView() {
  const [period, setPeriod] = useState<Period>("mes");
  const [data, setData] = useState<ReferralReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setData(null);
    const { from, to } = range(period);
    api<ReferralReport>(`/referrals?from=${from}&to=${to}`)
      .then(setData)
      .catch((err) => setError(errorMessage(err)));
  }, [period]);

  const rate =
    data && data.totals.registered > 0
      ? Math.round((data.totals.came / data.totals.registered) * 100)
      : null;

  return (
    <>
      <p className="mb-3 text-sm text-tinta/60">
        Vouchers entregues às clientes e as indicações que elas trouxeram. A
        entrega se registra na ficha da cliente (Entregar vouchers); a
        indicação, no cadastro da cliente nova, com a segmentação Indicação ou
        Voucher e "Quem indicou".
      </p>
      <div className="mb-4 flex flex-wrap gap-1.5" aria-label="Período">
        {PERIODS.map((p) => (
          <button
            key={p.key}
            type="button"
            aria-pressed={period === p.key}
            onClick={() => setPeriod(p.key)}
            className={`h-9 rounded-full px-3.5 text-sm font-medium transition ${
              period === p.key
                ? "bg-bordo text-white"
                : "bg-tinta/[0.06] text-tinta hover:bg-tinta/[0.1]"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>
      {error && <Alert>{error}</Alert>}
      {!data ? (
        <p className="text-sm text-tinta/50">Carregando…</p>
      ) : (
        <>
          <div
            className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-4"
            aria-label="Totais do período"
          >
            {[
              { n: String(data.totals.vouchers), label: "vouchers entregues" },
              {
                n: String(data.totals.registered),
                label: "indicadas cadastradas",
              },
              { n: String(data.totals.came), label: "indicadas que vieram" },
              { n: rate === null ? "—" : `${rate}%`, label: "vieram de fato" },
            ].map((x) => (
              <div
                key={x.label}
                className="rounded-2xl bg-white px-3 py-2.5 text-center ring-1 ring-linha"
              >
                <p className="text-xl font-semibold tabular-nums">{x.n}</p>
                <p className="text-xs text-tinta/55">{x.label}</p>
              </div>
            ))}
          </div>

          <h2 className="mb-2 font-semibold">Clientes que mais indicam</h2>
          {data.ranking.length === 0 ? (
            <Empty icon={<Users className="size-8" strokeWidth={1.5} />}>
              Nenhum voucher nem indicação neste período.
            </Empty>
          ) : (
            <div className="mb-6 overflow-x-auto rounded-2xl bg-white ring-1 ring-linha">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-tinta/55">
                    <th className="px-4 py-2.5 font-medium">Cliente</th>
                    <th className="px-3 py-2.5 text-right font-medium">
                      Vouchers
                    </th>
                    <th className="px-3 py-2.5 text-right font-medium">
                      Cadastradas
                    </th>
                    <th className="px-4 py-2.5 text-right font-medium">
                      Vieram
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.ranking.map((r) => (
                    <tr key={r.client.id} className="border-t border-linha">
                      <td className="px-4 py-2.5">
                        <Link
                          to={`/clientes/${r.client.id}`}
                          className="font-medium hover:text-bordo"
                        >
                          {r.client.name}
                        </Link>
                        <span className="block text-xs text-tinta/45">
                          {formatPhone(r.client.phone)}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {r.vouchers}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {r.registered}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                        {r.came}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h2 className="mb-2 font-semibold">
            Vouchers entregues por profissional
          </h2>
          {data.byProfessional.length === 0 ? (
            <p className="text-sm text-tinta/50">
              Nenhum voucher entregue neste período.
            </p>
          ) : (
            <ul className="list-card" aria-label="Vouchers por profissional">
              {data.byProfessional.map((b) => (
                <li
                  key={b.professional?.id ?? "sem"}
                  className="flex items-center justify-between px-4 py-2.5 text-sm"
                >
                  <span className="font-medium">
                    {b.professional?.name ?? "Sem profissional"}
                  </span>
                  <span className="tabular-nums">{b.vouchers}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}
