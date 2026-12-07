import { formatPhone, type ClientList } from '@browtique/shared';
import { ClipboardList, Settings2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { Alert, Empty, ListRow, PageTitle, SearchField } from '../components/ui';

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
      <PageTitle
        subtitle="Anamnese, fotos de antes e depois e autorização de imagem"
        actions={
          me?.role === 'admin' && (
            <Link
              to="/ficha-clinica/perguntas"
              className="inline-flex h-10 items-center gap-2 rounded-full bg-tinta/[0.06] px-4.5 text-sm font-medium transition hover:bg-tinta/[0.1]"
            >
              <Settings2 className="size-4" strokeWidth={2} />
              Perguntas da anamnese
            </Link>
          )
        }
      >
        Ficha clínica
      </PageTitle>
      <SearchField
        aria-label="Buscar cliente"
        placeholder="Digite o nome ou telefone da cliente"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        autoFocus
      />
      {error && <Alert>{error}</Alert>}
      {!list && (
        <Empty icon={<ClipboardList className="size-8" strokeWidth={1.5} />}>
          Busque a cliente para abrir a ficha. Cada acesso fica registrado.
        </Empty>
      )}
      {list && list.items.length === 0 && <Empty>Nenhuma cliente encontrada.</Empty>}
      {list && list.items.length > 0 && (
        <ul className="list-card">
          {list.items.map((c) => (
            <ListRow key={c.id} to={`/ficha-clinica/${c.id}`} title={c.name} detail={formatPhone(c.phone)} />
          ))}
        </ul>
      )}
    </section>
  );
}
