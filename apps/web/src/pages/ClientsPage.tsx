import { formatPhone, type Client, type ClientList } from '@browtique/shared';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { ClientForm } from '../components/ClientForm';
import { Alert, Button, Empty, ListRow, PageTitle, SearchField } from '../components/ui';
import { Download, Plus, Upload, Users } from 'lucide-react';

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
      <PageTitle
        subtitle={list ? (list.total === 1 ? '1 cliente' : `${list.total} clientes`) : undefined}
        actions={
          <>
            {me?.role === 'admin' && (
              <Link
                to="/clientes/importar"
                className="inline-flex h-10 items-center gap-2 rounded-full bg-tinta/[0.06] px-4.5 text-sm font-medium transition hover:bg-tinta/[0.1]"
              >
                <Upload className="size-4" strokeWidth={2} />
                Importar planilha
              </Link>
            )}
            {me?.role === 'admin' && (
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
              const client = await api<Client>('/clients', { method: 'POST', body: values });
              navigate(`/clientes/${client.id}`);
            }}
          />
        </div>
      )}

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
              {q ? 'Nenhuma cliente encontrada.' : 'Nenhuma cliente cadastrada ainda.'}
            </Empty>
          ) : (
            <ul className="list-card">
              {list.items.map((c) => (
                <ListRow key={c.id} to={`/clientes/${c.id}`} title={c.name} detail={formatPhone(c.phone)} />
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
