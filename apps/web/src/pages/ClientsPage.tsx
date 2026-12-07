import { formatPhone, type Client, type ClientList } from '@browtique/shared';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { ClientForm } from '../components/ClientForm';
import { Alert, Button, PageTitle } from '../components/ui';

export function ClientsPage() {
  const { me } = useAuth();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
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
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageTitle>Clientes</PageTitle>
        <div className="flex gap-2">
          {me?.role === 'admin' && (
            <Link
              to="/clientes/importar"
              className="rounded-lg px-4 py-2 text-sm font-medium text-bordo ring-1 ring-linha hover:ring-dourado"
            >
              Importar planilha
            </Link>
          )}
          {!creating && <Button onClick={() => setCreating(true)}>Nova cliente</Button>}
        </div>
      </div>

      {creating && (
        <div className="mb-6">
          <ClientForm
            submitLabel="Cadastrar"
            onCancel={() => setCreating(false)}
            onSubmit={async (values) => {
              const client = await api<Client>('/clients', { method: 'POST', body: values });
              navigate(`/clientes/${client.id}`);
            }}
          />
        </div>
      )}

      <input
        type="search"
        aria-label="Buscar cliente"
        placeholder="Buscar por nome ou telefone"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        className="mb-4 w-full rounded-lg border border-linha bg-white px-4 py-3 outline-none focus:border-dourado focus:ring-2 focus:ring-dourado/30"
      />
      {error && <Alert>{error}</Alert>}

      {list && (
        <>
          <p className="mb-2 text-sm text-preto/60">
            {list.total === 1 ? '1 cliente' : `${list.total} clientes`}
          </p>
          {list.items.length > 0 && (
            <ul className="divide-y divide-linha rounded-xl bg-white ring-1 ring-linha">
              {list.items.map((c) => (
                <li key={c.id}>
                  <Link
                    to={`/clientes/${c.id}`}
                    className="flex flex-wrap items-center justify-between gap-2 p-4 hover:bg-offwhite"
                  >
                    <span className="font-medium">{c.name}</span>
                    <span className="text-sm text-preto/60">{formatPhone(c.phone)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {list.items.length < list.total && (
            <Button variant="ghost" className="mt-4" onClick={() => void loadMore()}>
              Carregar mais
            </Button>
          )}
        </>
      )}
    </section>
  );
}
