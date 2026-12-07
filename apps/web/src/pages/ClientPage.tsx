import { formatPhone, STATUS_LABELS, type Appointment, type Client } from '@browtique/shared';
import { formatNumericDate } from '../catalog';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { ClientForm, formatBirthDate, formatCpf } from '../components/ClientForm';
import { Alert, Button, PageTitle } from '../components/ui';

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
      <h2 className="mt-10 mb-2 text-2xl">Histórico</h2>
      {lastByService.size > 0 && (
        <p className="mb-3 text-sm text-preto/70">
          Último atendimento:{' '}
          {[...lastByService].map(([service, date]) => `${service} em ${formatNumericDate(date)}`).join(' · ')}
        </p>
      )}
      {items === null ? (
        <p className="text-sm text-preto/60">Carregando…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-preto/60">Nenhum atendimento ainda.</p>
      ) : (
        <ul className="divide-y divide-linha rounded-xl bg-white ring-1 ring-linha">
          {items.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
              <span>
                <span className="font-medium">
                  {formatNumericDate(a.date)} · {a.start}
                </span>{' '}
                · {a.service.name} com {a.professional.name}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-xs ${
                  a.status === 'faltou' ? 'bg-bordo/10 text-bordo' : 'bg-linha/60 text-preto/70'
                }`}
              >
                {STATUS_LABELS[a.status]}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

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
      `Remover os dados de ${client.name}? Nome, telefone e CPF serão apagados e isso não pode ser desfeito.`,
    );
    if (!ok) return;
    try {
      setClient(await api<Client>(`/clients/${id}/anonymize`, { method: 'POST' }));
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const back = (
    <Link to="/clientes" className="mb-4 inline-block text-sm text-bordo hover:underline">
      ← Clientes
    </Link>
  );

  if (!client) return <section>{back}{error ? <Alert>{error}</Alert> : <p>Carregando…</p>}</section>;

  return (
    <section className="max-w-3xl">
      {back}
      <PageTitle>{client.name}</PageTitle>
      {error && <Alert>{error}</Alert>}
      {saved && !editing && (
        <p role="status" className="mb-4 text-sm text-preto/70">
          Alterações salvas.
        </p>
      )}

      {client.anonymized ? (
        <p className="text-preto/70">Os dados pessoais desta cliente foram removidos.</p>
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
        <div className="rounded-xl bg-white p-4 ring-1 ring-linha md:p-6">
          <dl className="grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-xs uppercase tracking-wide text-preto/50">Telefone</dt>
              <dd className="mt-1">{formatPhone(client.phone)}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-preto/50">Nascimento</dt>
              <dd className="mt-1">
                {formatBirthDate(client.birthDate) || (
                  <span className="text-bordo">Falta cadastrar. Clique em Editar.</span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-preto/50">CPF</dt>
              <dd className="mt-1">{formatCpf(client.cpf) || '—'}</dd>
            </div>
          </dl>
          <div className="mt-6 flex flex-wrap gap-2">
            <Button onClick={() => { setSaved(false); setEditing(true); }}>Editar</Button>
            {me?.screens.includes('ficha_clinica') && (
              <Link
                to={`/ficha-clinica/${client.id}`}
                className="rounded-lg px-4 py-2 text-sm font-medium text-bordo ring-1 ring-linha hover:ring-dourado"
              >
                Abrir ficha clínica
              </Link>
            )}
            {me?.role === 'admin' && (
              <Button variant="ghost" onClick={() => void removeData()}>
                Remover dados (LGPD)
              </Button>
            )}
          </div>
        </div>
      )}

      <History clientId={client.id} />
    </section>
  );
}
