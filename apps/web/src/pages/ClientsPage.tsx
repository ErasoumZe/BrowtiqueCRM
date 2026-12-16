import {
  formatPhone,
  type Client,
  type ClientList,
  type ClientSegment,
  type SegmentItem,
} from "@browtique/shared";
import { ReferralReportView } from "../components/ReferralReportView";
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from 'react-router';
import { api, errorMessage } from "../api";
import { useAuth } from "../auth";
import { ClientForm } from "../components/ClientForm";
import {
  Alert,
  Button,
  Empty,
  ListRow,
  PageTitle,
  SearchField,
} from "../components/ui";
import { Download, Plus, Upload, Users } from "lucide-react";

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
type Tab = "todas" | ClientSegment | "indicacoes";
const TABS: { key: Tab; label: string }[] = [
  { key: "todas", label: "Todas" },
  { key: "retornos", label: "Retornos" },
  { key: "sumidas", label: "Sumidas" },
  { key: "aniversariantes", label: "Aniversariantes" },
  { key: "indicacoes", label: "Indicações" },
];
const br = (iso: string) => iso.split("-").reverse().join("/");
const daysAgo = (iso: string) => {
  const today = new Date().toLocaleDateString("en-CA", {
    timeZone: "America/Sao_Paulo",
  });
  return Math.round(
    (Date.parse(`${today}T12:00:00`) - Date.parse(`${iso}T12:00:00`)) /
      86_400_000,
  );
};

/** Listas prontas, como no MinhaAgenda: Retornos, Sumidas e Aniversariantes. */
function SegmentList({ kind }: { kind: ClientSegment }) {
  const [days, setDays] = useState(90);
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [items, setItems] = useState<SegmentItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setItems(null);
    const qs =
      kind === "sumidas"
        ? `?days=${days}`
        : kind === "aniversariantes"
          ? `?month=${month}`
          : "";
    api<SegmentItem[]>(`/clients/segment/${kind}${qs}`)
      .then(setItems)
      .catch((err) => setError(errorMessage(err)));
  }, [kind, days, month]);

  const intro: Record<ClientSegment, string> = {
    retornos:
      "Clientes na hora de voltar (ou que voltam em até 7 dias), pelo retorno sugerido de cada serviço, e que ainda não marcaram. O retorno se define em Serviços.",
    sumidas: "Clientes que não vêm há algum tempo e não têm horário marcado.",
    aniversariantes:
      'Clientes que fazem aniversário no mês. Toque na cliente e em "Parabéns no WhatsApp": a conversa abre com a mensagem de aniversário já escrita (o texto se muda em Automações › Aniversário).',
  };
  const detail = (it: SegmentItem) => {
    const phone = formatPhone(it.client.phone);
    if (kind === "retornos" && it.dueDate) {
      const late = daysAgo(it.dueDate);
      return `${phone} · ${it.service}: ${late > 0 ? `voltar desde ${br(it.dueDate)}` : `voltar até ${br(it.dueDate)}`}`;
    }
    if (kind === "aniversariantes" && it.client.birthDate) {
      const [y, m, d] = it.client.birthDate.split("-");
      const age = new Date().getFullYear() - Number(y);
      return `${phone} · dia ${d}/${m} · faz ${age} anos`;
    }
    return `${phone}${it.lastVisit ? ` · última visita ${br(it.lastVisit)} (há ${daysAgo(it.lastVisit)} dias)` : ""}`;
  };

  return (
    <>
      <p className="mb-3 text-sm text-tinta/60">{intro[kind]}</p>
      {kind === "sumidas" && (
        <label className="mb-3 inline-flex items-center gap-2 text-sm">
          Sem vir há mais de
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className="h-9 rounded-full border border-linha bg-white px-3"
          >
            {[30, 60, 90, 180, 365].map((d) => (
              <option key={d} value={d}>
                {d} dias
              </option>
            ))}
          </select>
        </label>
      )}
      {kind === "aniversariantes" && (
        <label className="mb-3 inline-flex items-center gap-2 text-sm">
          Mês
          <select
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
            className="h-9 rounded-full border border-linha bg-white px-3"
          >
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </select>
        </label>
      )}
      {error && <Alert>{error}</Alert>}
      {items === null ? (
        <p className="text-sm text-tinta/50">Carregando…</p>
      ) : items.length === 0 ? (
        <Empty icon={<Users className="size-8" strokeWidth={1.5} />}>
          Ninguém nesta lista agora.
        </Empty>
      ) : (
        <>
          <p className="mb-2 text-sm text-tinta/55">
            {items.length === 1 ? "1 cliente" : `${items.length} clientes`}
          </p>
          <ul className="list-card">
            {items.map((it) => (
              <ListRow
                key={it.client.id}
                to={`/clientes/${it.client.id}${kind === "aniversariantes" ? "?aniversario=1" : ""}`}
                title={it.client.name}
                detail={detail(it)}
              />
            ))}
          </ul>
        </>
      )}
    </>
  );
}

export function ClientsPage() {
  const [search] = useSearchParams();
  const [tab, setTab] = useState<Tab>(() => {
    const aba = search.get('aba');
    return TABS.some((t) => t.key === aba) ? (aba as Tab) : 'todas';
  });
  const { me } = useAuth();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [list, setList] = useState<ClientList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      api<ClientList>(`/clients?q=${encodeURIComponent(q)}`)
        .then((data) => {
          setList(data);
          setError(null);
        })
        .catch((err) => setError(errorMessage(err)));
    }, 300);
    return () => clearTimeout(timer);
  }, [q]);

  async function loadMore() {
    if (!list) return;
    try {
      const more = await api<ClientList>(
        `/clients?q=${encodeURIComponent(q)}&offset=${list.items.length}`,
      );
      setList({ items: [...list.items, ...more.items], total: more.total });
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <section className="max-w-4xl">
      <PageTitle
        subtitle={
          list
            ? list.total === 1
              ? "1 cliente"
              : `${list.total} clientes`
            : undefined
        }
        actions={
          <>
            {me?.role === "admin" && (
              <Link
                to="/clientes/importar"
                className="inline-flex h-10 items-center gap-2 rounded-full bg-tinta/[0.06] px-4.5 text-sm font-medium transition hover:bg-tinta/[0.1]"
              >
                <Upload className="size-4" strokeWidth={2} />
                Importar planilha
              </Link>
            )}
            {me?.role === "admin" && (
              <a
                href="/api/export/clients.csv"
                download
                className="inline-flex h-10 items-center gap-2 rounded-full bg-tinta/[0.06] px-4.5 text-sm font-medium transition hover:bg-tinta/[0.1]"
              >
                <Download className="size-4" strokeWidth={2} />
                Exportar planilha
              </a>
            )}
            {!creating && (
              <Button onClick={() => setCreating(true)}>
                <Plus className="size-4" strokeWidth={2.4} />
                Nova cliente
              </Button>
            )}
          </>
        }
      >
        Clientes
      </PageTitle>

      {creating && (
        <div className="mb-6">
          <ClientForm
            submitLabel="Cadastrar"
            onCancel={() => setCreating(false)}
            onSubmit={async (values) => {
              const client = await api<Client>("/clients", {
                method: "POST",
                body: values,
              });
              navigate(`/clientes/${client.id}`);
            }}
          />
        </div>
      )}

      <div
        className="mb-4 flex gap-1 overflow-x-auto rounded-full bg-tinta/[0.05] p-1"
        role="tablist"
        aria-label="Listas de clientes"
      >
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`h-9 shrink-0 rounded-full px-4 text-sm font-medium transition ${
              tab === t.key
                ? "bg-white text-tinta shadow-sm"
                : "text-tinta/60 hover:text-tinta"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "indicacoes" ? (
        <ReferralReportView />
      ) : tab !== "todas" ? (
        <SegmentList kind={tab} />
      ) : (
        <>
          <SearchField
            aria-label="Buscar cliente"
            placeholder="Buscar por nome ou telefone"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {error && <Alert>{error}</Alert>}

          {list && (
            <>
              {list.items.length === 0 ? (
                <Empty icon={<Users className="size-8" strokeWidth={1.5} />}>
                  {q
                    ? "Nenhuma cliente encontrada."
                    : "Nenhuma cliente cadastrada ainda."}
                </Empty>
              ) : (
                <ul className="list-card">
                  {list.items.map((c) => (
                    <ListRow
                      key={c.id}
                      to={`/clientes/${c.id}`}
                      title={c.name}
                      detail={formatPhone(c.phone)}
                    />
                  ))}
                </ul>
              )}
              {list.items.length < list.total && (
                <Button
                  variant="ghost"
                  className="mt-4"
                  onClick={() => void loadMore()}
                >
                  Carregar mais
                </Button>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
