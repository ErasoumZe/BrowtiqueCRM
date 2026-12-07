import { formatPhone, type ClientList } from '@browtique/shared';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { Alert, PageTitle } from '../components/ui';

export function ClinicalSearchPage() {
  const { me } = useAuth();
  const [q, setQ] = useState('');
  const [list, setList] = useState<ClientList | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (q.trim().length < 2) {
      setList(null);
      return;
    }
    const timer = setTimeout(() => {
      api<ClientList>(`/clients?q=${encodeURIComponent(q)}`)
        .then(setList)
        .catch((err) => setError(errorMessage(err)));
    }, 300);
    return () => clearTimeout(timer);
  }, [q]);

  return (
    <section className="max-w-3xl">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageTitle>Ficha clínica</PageTitle>
        {me?.role === 'admin' && (
          <Link
            to="/ficha-clinica/perguntas"
            className="rounded-lg px-4 py-2 text-sm font-medium text-bordo ring-1 ring-linha hover:ring-dourado"
          >
            Editar perguntas da anamnese
          </Link>
        )}
      </div>
      <input
        type="search"
        aria-label="Buscar cliente"
        placeholder="Digite o nome ou telefone da cliente"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        className="mb-4 w-full rounded-lg border border-linha bg-white px-4 py-3 outline-none focus:border-dourado focus:ring-2 focus:ring-dourado/30"
      />
      {error && <Alert>{error}</Alert>}
      {list && list.items.length === 0 && <p className="text-preto/60">Nenhuma cliente encontrada.</p>}
      {list && list.items.length > 0 && (
        <ul className="divide-y divide-linha rounded-xl bg-white ring-1 ring-linha">
          {list.items.map((c) => (
            <li key={c.id}>
              <Link
                to={`/ficha-clinica/${c.id}`}
                className="flex flex-wrap items-center justify-between gap-2 p-4 hover:bg-offwhite"
              >
                <span className="font-medium">{c.name}</span>
                <span className="text-sm text-preto/60">{formatPhone(c.phone)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
