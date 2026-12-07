import { utcToSp, type Anamnesis, type ClinicalRecord } from '@browtique/shared';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { formatNumericDate } from '../catalog';
import { AnamnesisForm } from '../components/clinical/AnamnesisForm';
import { PhotoSection } from '../components/clinical/PhotoSection';
import { Alert, Button, PageTitle, SectionTitle, Switch, BackLink } from '../components/ui';
import { Plus } from 'lucide-react';

const when = (iso: string) => {
  const sp = utcToSp(iso);
  return `${formatNumericDate(sp.date)} às ${sp.time}`;
};

function AnamnesisView({ a }: { a: Anamnesis }) {
  return (
    <details className="card open:ring-rosa">
      <summary className="cursor-pointer list-none p-4">
        <span className="font-medium">{when(a.createdAt)}</span>
        <span className="text-sm text-tinta/60"> · preenchida por {a.filledBy || '—'}</span>
        {a.answers.some((x) => x.yes) && (
          <span className="ml-2 rounded-full bg-bordo/10 px-2 py-0.5 text-xs text-bordo">tem respostas "sim"</span>
        )}
      </summary>
      <dl className="space-y-3 border-t border-linha p-4 text-sm">
        {a.questions.map((q) => {
          const ans = a.answers.find((x) => x.questionId === q.id);
          let value = '—';
          if (q.type === 'sim_nao' && ans?.yes !== undefined) value = ans.yes ? 'Sim' : 'Não';
          if (q.type === 'confirmacao') value = ans?.confirmed ? 'Confirmado pela cliente' : 'Não confirmado';
          return (
            <div key={q.id}>
              <dt className="text-tinta/60">{q.text}</dt>
              <dd className={`font-medium ${ans?.yes ? 'text-bordo' : ''}`}>
                {q.type === 'texto' ? ans?.details || '—' : value}
                {q.type === 'sim_nao' && ans?.details && <span className="font-normal"> · {ans.details}</span>}
              </dd>
            </div>
          );
        })}
      </dl>
    </details>
  );
}

export function ClinicalPage() {
  const { id = '' } = useParams();
  const { me } = useAuth();
  const [record, setRecord] = useState<ClinicalRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filling, setFilling] = useState(false);

  useEffect(() => {
    api<ClinicalRecord>(`/clients/${id}/clinical`)
      .then(setRecord)
      .catch((err) => setError(errorMessage(err)));
  }, [id]);

  async function toggleConsent() {
    if (!record) return;
    try {
      const consent = await api<Pick<ClinicalRecord, 'imageConsent' | 'imageConsentAt'>>(
        `/clients/${id}/image-consent`,
        { method: 'PUT', body: { consent: !record.imageConsent } },
      );
      setRecord({ ...record, ...consent });
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const back = (
    <BackLink to="/ficha-clinica">Ficha clínica</BackLink>
  );
  if (!record) return <section>{back}{error ? <Alert>{error}</Alert> : <p>Carregando…</p>}</section>;

  return (
    <section className="max-w-3xl">
      {back}
      <PageTitle
        subtitle={
          me?.screens.includes('clientes') ? (
            <Link to={`/clientes/${record.client.id}`} className="text-bordo hover:underline">
              Ver cadastro e histórico
            </Link>
          ) : undefined
        }
      >
        {record.client.name}
      </PageTitle>
      {error && <Alert>{error}</Alert>}

      <div className="card mb-10 flex items-center justify-between gap-4 p-5">
        <div>
          <p className="font-medium">Autorização de uso de imagem</p>
          <p className="text-sm text-tinta/50">
            {record.imageConsent
              ? `Autorizada em ${when(record.imageConsentAt!)}. As fotos podem ir para o Instagram.`
              : 'Sem autorização. As fotos não podem sair do sistema.'}
          </p>
        </div>
        <Switch
          checked={record.imageConsent}
          label="Autorização de uso de imagem"
          onChange={() => void toggleConsent()}
        />
      </div>

      <SectionTitle
        actions={
          !filling && (
            <Button onClick={() => setFilling(true)}>
              <Plus className="size-4" strokeWidth={2.4} />
              Nova anamnese
            </Button>
          )
        }
      >
        Anamneses
      </SectionTitle>
      {filling && (
        <AnamnesisForm
          clientId={record.client.id}
          onCancel={() => setFilling(false)}
          onSaved={(a) => {
            setRecord({ ...record, anamneses: [a, ...record.anamneses] });
            setFilling(false);
          }}
        />
      )}
      {record.anamneses.length === 0 && !filling ? (
        <p className="mb-8 text-sm text-tinta/60">Nenhuma anamnese ainda.</p>
      ) : (
        <div className="mb-8 space-y-2">
          {record.anamneses.map((a) => (
            <AnamnesisView key={a.id} a={a} />
          ))}
        </div>
      )}

      <SectionTitle>Fotos de antes e depois</SectionTitle>
      <PhotoSection
        clientId={record.client.id}
        photos={record.photos}
        onChange={(photos) => setRecord({ ...record, photos })}
      />
    </section>
  );
}
