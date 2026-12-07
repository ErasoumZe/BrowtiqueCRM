import { formatPhone, type Client } from '@browtique/shared';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { ClientForm, formatCpf } from '../components/ClientForm';
import { Alert, Button, PageTitle } from '../components/ui';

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
              <dt className="text-xs uppercase tracking-wide text-preto/50">CPF</dt>
              <dd className="mt-1">{formatCpf(client.cpf) || '—'}</dd>
            </div>
          </dl>
          <div className="mt-6 flex flex-wrap gap-2">
            <Button onClick={() => { setSaved(false); setEditing(true); }}>Editar</Button>
            {me?.role === 'admin' && (
              <Button variant="ghost" onClick={() => void removeData()}>
                Remover dados (LGPD)
              </Button>
            )}
          </div>
        </div>
      )}

      <h2 className="mt-10 mb-2 text-2xl">Histórico</h2>
      <p className="text-sm text-preto/60">Os atendimentos aparecem aqui quando a agenda chegar.</p>
    </section>
  );
}
