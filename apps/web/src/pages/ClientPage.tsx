import {
  formatPrice,
  formatPhone,
  STATUS_LABELS,
  type Appointment,
  type Client,
  type StatusChange,
} from "@browtique/shared";
import {
  CalendarDays,
  ChevronDown,
  Cake,
  ClipboardList,
  MessageCircle,
  Pencil,
  Trash2,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { STATUS_DOT } from "../agenda";
import { ReferralsPanel } from "../components/ReferralsPanel";
import { api, errorMessage } from "../api";
import { useAuth } from "../auth";
import { formatNumericDate } from "../catalog";
import {
  ClientForm,
  formatBirthDate,
  formatCpf,
} from "../components/ClientForm";
import {
  Alert,
  BackLink,
  Button,
  Empty,
  Initials,
  SectionTitle,
} from "../components/ui";

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3.5">
      <span className="text-tinta/50">{label}</span>
      <span className="text-right font-medium">{children}</span>
    </div>
  );
}

const fmtWhen = (iso: string) =>
  new Date(iso)
    .toLocaleString("pt-BR", {
      timeZone: "America/Sao_Paulo",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
    .replace(",", " às");

/** "por Julya", "pela cliente, no WhatsApp" ou "pelo sistema". */
export function changeAuthor(c: StatusChange): string {
  if (c.source === "cliente") return "pela cliente, no WhatsApp";
  if (c.source === "equipe" && c.by) return `por ${c.by.split(" ")[0]}`;
  return "pelo sistema";
}

/** Linha do tempo de um horário: cada situação, quem mudou e quando. */
function Timeline({ appointmentId }: { appointmentId: string }) {
  const [items, setItems] = useState<StatusChange[] | null>(null);
  useEffect(() => {
    api<StatusChange[]>(`/appointments/${appointmentId}/status-history`)
      .then(setItems)
      .catch(() => setItems([]));
  }, [appointmentId]);
  if (items === null)
    return <p className="px-4 pb-3 text-sm text-tinta/50">Carregando…</p>;
  if (!items.length)
    return (
      <p className="px-4 pb-3 text-sm text-tinta/50">
        Sem registro de mudanças.
      </p>
    );
  return (
    <ol
      className="mx-4 mb-3 border-l-2 border-linha pl-4"
      aria-label="Linha do tempo do horário"
    >
      {items.map((c, i) => (
        <li key={i} className="relative py-1 text-sm">
          <span
            className={`absolute top-2.5 -left-[1.4rem] size-2.5 rounded-full ring-2 ring-white ${STATUS_DOT[c.status]}`}
            aria-hidden
          />
          <b className="font-medium">{STATUS_LABELS[c.status]}</b>{" "}
          <span className="text-tinta/60">
            {changeAuthor(c)} · {fmtWhen(c.at)}
          </span>
        </li>
      ))}
    </ol>
  );
}

const MONTHS = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];
const todayIso = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

function History({ clientId }: { clientId: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const [items, setItems] = useState<Appointment[] | null>(null);
  const thisYear = new Date().getFullYear();
  const [period, setPeriod] = useState<"tudo" | "ano" | "mes">("tudo");
  const [year, setYear] = useState(thisYear);
  const [month, setMonth] = useState(new Date().getMonth() + 1);

  useEffect(() => {
    api<Appointment[]>(`/clients/${clientId}/appointments`)
      .then(setItems)
      .catch(() => setItems([]));
  }, [clientId]);

  const lastByService = new Map<string, string>();
  for (const a of items ?? []) {
    if (a.status === "atendido" && !lastByService.has(a.service.name))
      lastByService.set(a.service.name, a.date);
  }

  // Resumo como no MinhaAgenda: última visita (há quantos dias) e quanto ela gastou no ano.
  const lastVisit =
    (items ?? []).find((a) => a.status === "atendido")?.date ?? null;
  const daysSince = lastVisit
    ? Math.round(
        (Date.parse(`${todayIso()}T12:00:00`) -
          Date.parse(`${lastVisit}T12:00:00`)) /
          86_400_000,
      )
    : null;
  const spentYear = (items ?? [])
    .filter(
      (a) => a.status === "atendido" && a.date.startsWith(String(thisYear)),
    )
    .reduce((sum, a) => sum + a.priceCents, 0);
  const years = [
    ...new Set((items ?? []).map((a) => Number(a.date.slice(0, 4)))),
  ].sort((a, b) => b - a);
  const shown = (items ?? []).filter((a) =>
    period === "tudo"
      ? true
      : period === "ano"
        ? a.date.startsWith(String(year))
        : a.date.startsWith(`${year}-${String(month).padStart(2, "0")}`),
  );

  const count = (st: Appointment["status"]) =>
    (items ?? []).filter((a) => a.status === st).length;
  const summary = items?.length
    ? [
        { label: "atendimentos", n: count("atendido"), cls: "text-tinta" },
        {
          label: count("faltou") === 1 ? "falta" : "faltas",
          n: count("faltou"),
          cls: count("faltou") ? "text-red-700" : "text-tinta",
        },
        {
          label: count("cancelado") === 1 ? "cancelamento" : "cancelamentos",
          n: count("cancelado"),
          cls: count("cancelado") ? "text-amber-700" : "text-tinta",
        },
      ]
    : [];

  return (
    <>
      <SectionTitle>Histórico</SectionTitle>
      {summary.length > 0 && (
        <div
          className="mb-2 grid grid-cols-2 gap-2"
          aria-label="Última visita e gasto no ano"
        >
          <div className="rounded-2xl bg-white px-4 py-2.5 ring-1 ring-linha">
            <p className="text-xs text-tinta/55">Último atendimento</p>
            <p className="font-semibold">
              {lastVisit ? formatNumericDate(lastVisit) : "—"}
              {daysSince !== null && daysSince >= 0 && (
                <span className="font-normal text-tinta/55">
                  {" "}
                  ·{" "}
                  {daysSince === 0
                    ? "hoje"
                    : daysSince === 1
                      ? "há 1 dia"
                      : `há ${daysSince} dias`}
                </span>
              )}
            </p>
          </div>
          <div className="rounded-2xl bg-white px-4 py-2.5 ring-1 ring-linha">
            <p className="text-xs text-tinta/55">Gasto em {thisYear}</p>
            <p className="font-semibold tabular-nums">
              {formatPrice(spentYear)}
            </p>
          </div>
        </div>
      )}
      {summary.length > 0 && (
        <div
          className="mb-3 grid grid-cols-3 gap-2"
          aria-label="Resumo dos horários"
        >
          {summary.map((x) => (
            <div
              key={x.label}
              className="rounded-2xl bg-white px-3 py-2.5 text-center ring-1 ring-linha"
            >
              <p className={`text-xl font-semibold tabular-nums ${x.cls}`}>
                {x.n}
              </p>
              <p className="text-xs text-tinta/55">{x.label}</p>
            </div>
          ))}
        </div>
      )}
      {lastByService.size > 0 && (
        <p className="mb-3 text-sm text-tinta/60">
          Último atendimento:{" "}
          {[...lastByService]
            .map(
              ([service, date]) => `${service} em ${formatNumericDate(date)}`,
            )
            .join(" · ")}
        </p>
      )}
      {(items?.length ?? 0) > 0 && (
        <div
          className="mb-3 flex flex-wrap items-center gap-2"
          aria-label="Período do histórico"
        >
          {(["tudo", "ano", "mes"] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              aria-pressed={period === p}
              className={`h-9 rounded-full px-3.5 text-sm font-medium transition ${
                period === p
                  ? "bg-bordo text-white"
                  : "bg-tinta/[0.06] text-tinta hover:bg-tinta/[0.1]"
              }`}
            >
              {p === "tudo" ? "Tudo" : p === "ano" ? "Anual" : "Mensal"}
            </button>
          ))}
          {period !== "tudo" && (
            <select
              aria-label="Ano"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              className="h-9 rounded-full border border-linha bg-white px-3 text-sm"
            >
              {(years.includes(thisYear) ? years : [thisYear, ...years]).map(
                (y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ),
              )}
            </select>
          )}
          {period === "mes" && (
            <select
              aria-label="Mês"
              value={month}
              onChange={(e) => setMonth(Number(e.target.value))}
              className="h-9 rounded-full border border-linha bg-white px-3 text-sm"
            >
              {MONTHS.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </select>
          )}
          {period !== "tudo" && (
            <span className="text-sm text-tinta/55">
              {shown.length === 1 ? "1 horário" : `${shown.length} horários`}
            </span>
          )}
        </div>
      )}
      {items === null ? (
        <p className="text-sm text-tinta/50">Carregando…</p>
      ) : items.length === 0 ? (
        <Empty icon={<CalendarDays className="size-7" strokeWidth={1.5} />}>
          Nenhum atendimento ainda.
        </Empty>
      ) : shown.length === 0 ? (
        <p className="text-sm text-tinta/50">Nenhum horário neste período.</p>
      ) : (
        <ul className="list-card">
          {shown.map((a) => (
            <li key={a.id}>
              <button
                type="button"
                onClick={() => setOpen(open === a.id ? null : a.id)}
                aria-expanded={open === a.id}
                className="flex w-full items-center gap-4 px-4 py-3 text-left transition hover:bg-tinta/[0.03]"
              >
                <div className="w-20 shrink-0 text-sm">
                  <p className="font-medium tabular-nums">
                    {formatNumericDate(a.date).slice(
                      0,
                      a.date.startsWith(String(thisYear)) ? 5 : 10,
                    )}
                  </p>
                  <p className="text-tinta/45 tabular-nums">{a.start}</p>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{a.service.name}</p>
                  <p className="truncate text-sm text-tinta/50">
                    com {a.professional.name}
                    {a.notes ? ` · 📝 ${a.notes}` : ""}
                  </p>
                </div>
                <span className="hidden text-sm text-tinta/60 tabular-nums sm:inline">
                  {a.priceCents > 0 ? formatPrice(a.priceCents) : ""}
                </span>
                <span className="flex items-center gap-1.5 text-sm text-tinta/60">
                  <span
                    className={`size-2 rounded-full ${STATUS_DOT[a.status]}`}
                    aria-hidden
                  />
                  {STATUS_LABELS[a.status]}
                </span>
                <ChevronDown
                  className={`size-4 shrink-0 text-tinta/40 transition ${open === a.id ? "rotate-180" : ""}`}
                  aria-hidden
                />
              </button>
              {open === a.id && <Timeline appointmentId={a.id} />}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

const pill =
  "inline-flex h-10 items-center gap-2 rounded-full bg-tinta/[0.06] px-4.5 text-sm font-medium text-tinta transition hover:bg-tinta/[0.1]";

export function ClientPage() {
  const { id = "" } = useParams();
  const { me } = useAuth();
  const [client, setClient] = useState<Client | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const [opening, setOpening] = useState(false);

  // Abre a conversa da cliente no WhatsApp; com "aniversario", já com a mensagem de parabéns escrita.
  async function openWhatsApp(birthday: boolean) {
    if (!client) return;
    setOpening(true);
    setError(null);
    try {
      const msg = birthday
        ? await api<{ phone: string; text: string }>(
            `/clients/${client.id}/birthday-message`,
          )
        : null;
      const conv = await api<{ id: string }>("/whatsapp/conversations", {
        method: "POST",
        body: { phone: msg?.phone ?? client.phone },
      });
      navigate(`/whatsapp/${conv.id}`, {
        state: msg ? { draft: msg.text } : null,
      });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setOpening(false);
    }
  }

  useEffect(() => {
    api<Client>(`/clients/${id}`)
      .then(setClient)
      .catch((err) => setError(errorMessage(err)));
  }, [id]);

  async function removeData() {
    if (!client) return;
    const ok = window.confirm(
      `Remover os dados de ${client.name}? Nome, telefone, nascimento, CPF, anamneses e fotos serão apagados. Isso não pode ser desfeito.`,
    );
    if (!ok) return;
    try {
      setClient(
        await api<Client>(`/clients/${id}/anonymize`, { method: "POST" }),
      );
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const back = <BackLink to="/clientes">Clientes</BackLink>;
  if (!client)
    return (
      <section>
        {back}
        {error ? (
          <Alert>{error}</Alert>
        ) : (
          <p className="text-tinta/50">Carregando…</p>
        )}
      </section>
    );

  return (
    <section className="max-w-2xl">
      {back}
      {error && <Alert>{error}</Alert>}

      {/* Cabeçalho no estilo do app Contatos */}
      <div className="mb-8 flex flex-col items-center text-center">
        <Initials
          name={client.name}
          className="size-24 text-[32px] shadow-card"
        />
        <h1 className="mt-4 text-[28px] font-semibold leading-tight">
          {client.name}
        </h1>
        {!client.anonymized && (
          <p className="text-tinta/50">{formatPhone(client.phone)}</p>
        )}
        {saved && !editing && (
          <p role="status" className="mt-2 text-sm text-tinta/60">
            Alterações salvas.
          </p>
        )}
        {!client.anonymized && !editing && (
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Button
              onClick={() => {
                setSaved(false);
                setEditing(true);
              }}
            >
              <Pencil className="size-4" strokeWidth={2} />
              Editar
            </Button>
            {me?.screens.includes("whatsapp") && (
              <button
                type="button"
                disabled={opening}
                onClick={() => void openWhatsApp(false)}
                className={pill}
              >
                <MessageCircle className="size-4" strokeWidth={2} />
                WhatsApp
              </button>
            )}
            {me?.screens.includes("whatsapp") &&
              client.birthDate &&
              (search.get("aniversario") === "1" ||
                Number(client.birthDate.slice(5, 7)) ===
                  new Date().getMonth() + 1) && (
                <button
                  type="button"
                  disabled={opening}
                  onClick={() => void openWhatsApp(true)}
                  className={`${pill} bg-amber-100 hover:bg-amber-200`}
                >
                  <Cake className="size-4" strokeWidth={2} />
                  Parabéns no WhatsApp
                </button>
              )}
            {me?.screens.includes("ficha_clinica") && (
              <Link to={`/ficha-clinica/${client.id}`} className={pill}>
                <ClipboardList className="size-4" strokeWidth={2} />
                Abrir ficha clínica
              </Link>
            )}
          </div>
        )}
      </div>

      {client.anonymized ? (
        <Empty>Os dados pessoais desta cliente foram removidos.</Empty>
      ) : editing ? (
        <ClientForm
          initial={client}
          currentId={client.id}
          submitLabel="Salvar"
          onCancel={() => setEditing(false)}
          onSubmit={async (values) => {
            setClient(
              await api<Client>(`/clients/${id}`, {
                method: "PATCH",
                body: values,
              }),
            );
            setEditing(false);
            setSaved(true);
          }}
        />
      ) : (
        <div className="list-card">
          <InfoRow label="Telefone">{formatPhone(client.phone)}</InfoRow>
          <InfoRow label="Nascimento">
            {formatBirthDate(client.birthDate) || (
              <span className="text-rosa">Falta cadastrar</span>
            )}
          </InfoRow>
          <InfoRow label="CPF">
            {formatCpf(client.cpf) || <span className="text-tinta/35">—</span>}
          </InfoRow>
          <InfoRow label="E-mail">
            {client.email || <span className="text-tinta/35">—</span>}
          </InfoRow>
          <InfoRow label="Cidade">
            {client.city || <span className="text-tinta/35">—</span>}
          </InfoRow>
          <InfoRow label="Endereço">
            {client.address || <span className="text-tinta/35">—</span>}
          </InfoRow>
          <InfoRow label="Observação">
            {client.notes ? (
              <span className="whitespace-pre-line">{client.notes}</span>
            ) : (
              <span className="text-tinta/35">—</span>
            )}
          </InfoRow>
          <InfoRow label="Segmentação">
            {client.leadSource || <span className="text-tinta/35">—</span>}
          </InfoRow>
          {client.referredBy && (
            <InfoRow label="Indicada por">
              <Link
                to={`/clientes/${client.referredBy.id}`}
                className="text-bordo hover:underline"
              >
                {client.referredBy.name}
              </Link>
            </InfoRow>
          )}
          <InfoRow label="Cor na agenda">
            {client.color ? (
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="size-3.5 rounded-full"
                  style={{ background: client.color.color }}
                  aria-hidden
                />
                {client.color.name}
              </span>
            ) : (
              <span className="text-tinta/35">—</span>
            )}
          </InfoRow>
        </div>
      )}

      <History clientId={client.id} />
      {!client.anonymized && me?.screens.includes("clientes") && (
        <ReferralsPanel clientId={client.id} clientName={client.name} />
      )}

      {me?.role === "admin" && !client.anonymized && (
        <div className="mt-12 border-t border-linha pt-6">
          <Button variant="quiet" onClick={() => void removeData()}>
            <Trash2 className="size-4" strokeWidth={2} />
            Remover dados (LGPD)
          </Button>
          <p className="mt-1 px-4 text-xs text-tinta/40">
            Apaga os dados pessoais, anamneses e fotos. Os atendimentos ficam no
            histórico do studio sem identificação.
          </p>
        </div>
      )}
    </section>
  );
}
