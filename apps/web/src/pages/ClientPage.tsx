import { formatPhone, STATUS_LABELS, type Appointment, type Client } from '@browtique/shared';
import { CalendarDays, ClipboardList, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { STATUS_DOT } from '../agenda';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { formatNumericDate } from '../catalog';
import { ClientForm, formatBirthDate, formatCpf } from '../components/ClientForm';
import { Alert, BackLink, Button, Empty, Initials, SectionTitle } from '../components/ui';

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3.5">
      <span className="text-tinta/50">{label}</span>
      <span className="text-right font-medium">{children}</span>
    </div>
  );
}

function History({ clientId }: { clientId: string }) {
  const [items, setItems] = useState<Appointment[] | null>(null);

  useEffect(() => {
    api<Appointment[]>(`/clients/${clientId}/appointments`)
      .then(setItems)
      .catch(() => setItems([]));
  }, [clientId]);

  const lastByService = new Map<string, string>();
  for (const a of items ?? []) {
    if (a.status === 'atendido' && !lastByService.has(a.service.name)) lastByService.set(a.service.name, a.date);
  }

  return (
    <>
      <SectionTitle>Histórico</SectionTitle>
      {lastByService.size > 0 && (
        <p className="mb-3 text-sm text-tinta/60">
          Último atendimento:{' '}
          {[...lastByService].map(([service, date]) => `${service} em ${formatNumericDate(date)}`).join(' · ')}
        </p>
      )}
      {items === null ? (
        <p className="text-sm text-tinta/50">Carregando…</p>
      ) : items.length === 0 ? (
        <Empty icon={<CalendarDays className="size-7" strokeWidth={1.5} />}>Nenhum atendimento ainda.</Empty>
      ) : (
        <ul className="list-card">
          {items.map((a) => (
            <li key={a.id} className="flex items-center gap-4 px-4 py-3">
              <div className="w-20 shrink-0 text-sm">
                <p className="font-medium tabular-nums">{formatNumericDate(a.date).slice(0, 5)}</p>
                <p className="text-tinta/45 tabular-nums">{a.start}</p>
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{a.service.name}</p>
                <p className="truncate text-sm text-tinta/50">
                  com {a.professional.name}
                  {a.notes ? ` · 📝 ${a.notes}` : ''}
                </p>
              </div>
              <span className="flex items-center gap-1.5 text-sm text-tinta/60">
                <span className={`size-2 rounded-full ${STATUS_DOT[a.status]}`} aria-hidden />
                {STATUS_LABELS[a.status]}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

const pill =
  'inline-flex h-10 items-center gap-2 rounded-full bg-tinta/[0.06] px-4.5 text-sm font-medium text-tinta transition hover:bg-tinta/[0.1]';

export function ClientPage() {
  const { id = '' } = useParams();
  const { me } = useAuth();
  const [client, setClient] = useState<Client | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);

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
      setClient(await api<Client>(`/clients/${id}/anonymize`, { method: 'POST' }));
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const back = <BackLink to="/clientes">Clientes</BackLink>;
  if (!client) return <section>{back}{error ? <Alert>{error}</Alert> : <p className="text-tinta/50">Carregando…</p>}</section>;

  return (
    <section className="max-w-2xl">
      {back}
      {error && <Alert>{error}</Alert>}

      {/* Cabeçalho no estilo do app Contatos */}
      <div className="mb-8 flex flex-col items-center text-center">
        <Initials name={client.name} className="size-24 text-[32px] shadow-card" />
        <h1 className="mt-4 text-[28px] font-semibold leading-tight">{client.name}</h1>
        {!client.anonymized && <p className="text-tinta/50">{formatPhone(client.phone)}</p>}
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
            {me?.screens.includes('ficha_clinica') && (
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
            setClient(await api<Client>(`/clients/${id}`, { method: 'PATCH', body: values }));
            setEditing(false);
            setSaved(true);
          }}
        />
      ) : (
        <div className="list-card">
          <InfoRow label="Telefone">{formatPhone(client.phone)}</InfoRow>
          <InfoRow label="Nascimento">
            {formatBirthDate(client.birthDate) || <span className="text-rosa">Falta cadastrar</span>}
          </InfoRow>
          <InfoRow label="CPF">{formatCpf(client.cpf) || <span className="text-tinta/35">—</span>}</InfoRow>
          <InfoRow label="E-mail">{client.email || <span className="text-tinta/35">—</span>}</InfoRow>
          <InfoRow label="Cidade">{client.city || <span className="text-tinta/35">—</span>}</InfoRow>
          <InfoRow label="Segmentação">{client.leadSource || <span className="text-tinta/35">—</span>}</InfoRow>
          <InfoRow label="Cor na agenda">
            {client.color ? (
              <span className="inline-flex items-center gap-1.5">
                <span className="size-3.5 rounded-full" style={{ background: client.color.color }} aria-hidden />
                {client.color.name}
              </span>
            ) : (
              <span className="text-tinta/35">—</span>
            )}
          </InfoRow>
        </div>
      )}

      <History clientId={client.id} />

      {me?.role === 'admin' && !client.anonymized && (
        <div className="mt-12 border-t border-linha pt-6">
          <Button variant="quiet" onClick={() => void removeData()}>
            <Trash2 className="size-4" strokeWidth={2} />
            Remover dados (LGPD)
          </Button>
          <p className="mt-1 px-4 text-xs text-tinta/40">
            Apaga os dados pessoais, anamneses e fotos. Os atendimentos ficam no histórico do studio sem identificação.
          </p>
        </div>
      )}
    </section>
  );
}
