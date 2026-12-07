import { utcToSp, type Anamnesis, type ClinicalRecord } from '@browtique/shared';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { formatNumericDate } from '../catalog';
import { AnamnesisForm } from '../components/clinical/AnamnesisForm';
import { PhotoSection } from '../components/clinical/PhotoSection';
import { Alert, Button, PageTitle } from '../components/ui';

const when = (iso: string) => {
  const sp = utcToSp(iso);
  return `${formatNumericDate(sp.date)} às ${sp.time}`;
};

function AnamnesisView({ a }: { a: Anamnesis }) {
  return (
    <details className="rounded-xl bg-white ring-1 ring-linha open:ring-dourado">
      <summary className="cursor-pointer list-none p-4">
        <span className="font-medium">{when(a.createdAt)}</span>
        <span className="text-sm text-preto/60"> · preenchida por {a.filledBy || '—'}</span>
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
              <dt className="text-preto/60">{q.text}</dt>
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
    <Link to="/ficha-clinica" className="mb-4 inline-block text-sm text-bordo hover:underline">
      ← Ficha clínica
    </Link>
  );
  if (!record) return <section>{back}{error ? <Alert>{error}</Alert> : <p>Carregando…</p>}</section>;

  return (
    <section className="max-w-3xl">
      {back}
      <PageTitle>{record.client.name}</PageTitle>
      {me?.screens.includes('clientes') && (
        <Link to={`/clientes/${record.client.id}`} className="-mt-3 mb-6 inline-block text-sm text-bordo hover:underline">
          Ver cadastro e histórico
        </Link>
      )}
      {error && <Alert>{error}</Alert>}

      <div className="mb-8 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white p-4 ring-1 ring-linha">
        <div>
          <p className="font-medium">Autorização de uso de imagem</p>
          <p className="text-sm text-preto/60">
            {record.imageConsent
              ? `Autorizada em ${when(record.imageConsentAt!)}. As fotos podem ir para o Instagram.`
              : 'Sem autorização. As fotos não podem sair do sistema.'}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={record.imageConsent}
          aria-label="Autorização de uso de imagem"
          onClick={() => void toggleConsent()}
          className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
            record.imageConsent ? 'bg-bordo ring-1 ring-dourado' : 'bg-linha'
          }`}
        >
          <span
            className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
              record.imageConsent ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </div>

      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-2xl">Anamneses</h2>
        {!filling && <Button onClick={() => setFilling(true)}>Nova anamnese</Button>}
      </div>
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
        <p className="mb-8 text-sm text-preto/60">Nenhuma anamnese ainda.</p>
      ) : (
        <div className="mb-8 space-y-2">
          {record.anamneses.map((a) => (
            <AnamnesisView key={a.id} a={a} />
          ))}
        </div>
      )}

      <h2 className="mb-3 text-2xl">Fotos de antes e depois</h2>
      <PhotoSection
        clientId={record.client.id}
        photos={record.photos}
        onChange={(photos) => setRecord({ ...record, photos })}
      />
    </section>
  );
}
