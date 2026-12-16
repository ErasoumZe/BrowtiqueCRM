import type { ReferralSummary } from "@browtique/shared";
import { Gift, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { api, errorMessage } from "../api";
import { useCatalog } from "../catalog";
import { Modal } from "./Modal";
import { Alert, Button, Field, SectionTitle } from "./ui";

const br = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const todaySp = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

/** Ficha da cliente: vouchers que ela recebeu para distribuir e as clientes que ela indicou. */
export function ReferralsPanel({
  clientId,
  clientName,
}: {
  clientId: string;
  clientName: string;
}) {
  const [data, setData] = useState<ReferralSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [giving, setGiving] = useState(false);

  const load = useCallback(() => {
    api<ReferralSummary>(`/clients/${clientId}/referrals`)
      .then(setData)
      .catch((err) => setError(errorMessage(err)));
  }, [clientId]);
  useEffect(load, [load]);

  async function remove(id: string, qty: number) {
    if (
      !window.confirm(
        `Tirar esta entrega de ${qty} voucher${qty === 1 ? "" : "s"}? Use quando foi lançada errado.`,
      )
    )
      return;
    try {
      setData(
        await api<ReferralSummary>(`/vouchers/${id}`, { method: "DELETE" }),
      );
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const first = clientName.split(" ")[0];
  return (
    <>
      <div className="mt-8 mb-3 flex items-center justify-between gap-3">
        <SectionTitle>Indicações</SectionTitle>
        <Button variant="ghost" onClick={() => setGiving(true)}>
          <Plus className="size-4" strokeWidth={2.4} /> Entregar vouchers
        </Button>
      </div>
      {error && <Alert>{error}</Alert>}
      {data && (
        <>
          <div
            className="mb-3 grid grid-cols-3 gap-2"
            aria-label="Resumo das indicações"
          >
            {[
              {
                n: data.vouchers,
                label:
                  data.vouchers === 1
                    ? "voucher entregue"
                    : "vouchers entregues",
              },
              {
                n: data.registered,
                label:
                  data.registered === 1
                    ? "indicada cadastrada"
                    : "indicadas cadastradas",
              },
              { n: data.came, label: "já vieram" },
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

          {data.referred.length > 0 && (
            <ul
              className="mb-3 list-card"
              aria-label={`Clientes que ${first} indicou`}
            >
              {data.referred.map((r) => (
                <li key={r.id}>
                  <Link
                    to={`/clientes/${r.id}`}
                    className="flex items-center gap-3 px-4 py-2.5 transition hover:bg-fundo"
                  >
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {r.name}
                    </span>
                    <span className="text-sm text-tinta/55">
                      {r.leadSource ?? ""}
                    </span>
                    <span
                      className={`text-sm ${r.firstVisit ? "text-emerald-700" : "text-tinta/50"}`}
                    >
                      {r.firstVisit
                        ? `veio em ${br(r.firstVisit)}`
                        : "ainda não veio"}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}

          {data.handouts.length > 0 && (
            <details className="mb-2">
              <summary className="cursor-pointer text-sm font-medium text-tinta/70">
                Entregas de vouchers ({data.handouts.length})
              </summary>
              <ul className="mt-2 list-card">
                {data.handouts.map((h) => (
                  <li
                    key={h.id}
                    className="flex items-center gap-3 px-4 py-2.5 text-sm"
                  >
                    <Gift className="size-4 text-rosa" />
                    <span className="flex-1">
                      <b>{h.quantity}</b>{" "}
                      {h.quantity === 1 ? "voucher" : "vouchers"} em{" "}
                      {br(h.givenOn)}
                      {h.professional ? ` · por ${h.professional.name}` : ""}
                    </span>
                    <button
                      type="button"
                      onClick={() => void remove(h.id, h.quantity)}
                      aria-label="Tirar esta entrega"
                      className="rounded-full p-1.5 text-tinta/40 hover:bg-bordo/[0.06] hover:text-bordo"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {data.vouchers === 0 && data.registered === 0 && (
            <p className="text-sm text-tinta/50">
              Nenhum voucher entregue nem indicação ainda. Quando uma cliente
              nova chegar indicada por {first}, marque a segmentação Indicação
              ou Voucher e escolha {first} em "Quem indicou".
            </p>
          )}
        </>
      )}
      {giving && (
        <GiveVouchers
          clientId={clientId}
          clientName={clientName}
          onClose={() => setGiving(false)}
          onSaved={(s) => {
            setData(s);
            setGiving(false);
          }}
        />
      )}
    </>
  );
}

function GiveVouchers({
  clientId,
  clientName,
  onClose,
  onSaved,
}: {
  clientId: string;
  clientName: string;
  onClose: () => void;
  onSaved: (s: ReferralSummary) => void;
}) {
  const { catalog } = useCatalog();
  const [professionalId, setProfessionalId] = useState("");
  const [quantity, setQuantity] = useState("5");
  const [givenOn, setGivenOn] = useState(todaySp());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!professionalId) return setError("Escolha quem entregou.");
    setBusy(true);
    setError(null);
    try {
      onSaved(
        await api<ReferralSummary>(`/clients/${clientId}/vouchers`, {
          method: "POST",
          body: { professionalId, quantity: Number(quantity), givenOn },
        }),
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Vouchers para ${clientName.split(" ")[0]}`}
      onClose={onClose}
    >
      <form onSubmit={submit}>
        {error && <Alert>{error}</Alert>}
        <label className="mb-4 block">
          <span className="mb-1.5 block text-sm font-medium text-tinta/80">
            Quem entregou
          </span>
          <select
            value={professionalId}
            onChange={(e) => setProfessionalId(e.target.value)}
            className="h-11 w-full rounded-xl border border-linha bg-white px-3 text-[15px]"
          >
            <option value="">Escolha</option>
            {(catalog?.professionals ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-x-3">
          <Field
            label="Quantidade"
            type="number"
            min={1}
            max={100}
            required
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
          <Field
            label="Data"
            type="date"
            required
            value={givenOn}
            onChange={(e) => setGivenOn(e.target.value)}
          />
        </div>
        <Button type="submit" disabled={busy} className="mt-2 w-full">
          {busy ? "Salvando…" : "Registrar entrega"}
        </Button>
      </form>
    </Modal>
  );
}
