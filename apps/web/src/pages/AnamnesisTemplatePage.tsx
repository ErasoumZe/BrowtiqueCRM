import {
  QUESTION_TYPE_LABELS,
  QUESTION_TYPES,
  type AnamnesisTemplate,
  type Question,
  type QuestionType,
} from '@browtique/shared';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../api';
import { Alert, Button, PageTitle } from '../components/ui';

const newId = () => `q_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export function AnamnesisTemplatePage() {
  const [template, setTemplate] = useState<AnamnesisTemplate | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<AnamnesisTemplate>('/anamnesis/template')
      .then((t) => {
        setTemplate(t);
        setQuestions(t.questions);
      })
      .catch((err) => setError(errorMessage(err)));
  }, []);

  const update = (i: number, patch: Partial<Question>) => {
    setSaved(null);
    setQuestions(questions.map((q, j) => (j === i ? { ...q, ...patch } : q)));
  };
  const move = (i: number, dir: -1 | 1) => {
    const next = [...questions];
    const [item] = next.splice(i, 1);
    next.splice(i + dir, 0, item!);
    setQuestions(next);
    setSaved(null);
  };

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const t = await api<AnamnesisTemplate>('/anamnesis/template', { method: 'PUT', body: { questions } });
      setTemplate(t);
      setSaved(t.version);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="max-w-3xl">
      <Link to="/ficha-clinica" className="mb-4 inline-block text-sm text-bordo hover:underline">
        ← Ficha clínica
      </Link>
      <PageTitle>Perguntas da anamnese</PageTitle>
      <p className="mb-6 text-sm text-preto/70">
        Ao salvar, as próximas anamneses usam as perguntas novas. As já preenchidas continuam com as
        perguntas da época{template ? ` (versão atual: ${template.version})` : ''}.
      </p>
      {error && <Alert>{error}</Alert>}
      <ol className="mb-4 space-y-3">
        {questions.map((q, i) => (
          <li key={q.id} className="rounded-xl bg-white p-4 ring-1 ring-linha">
            <div className="flex flex-wrap items-start gap-3">
              <span className="pt-2 text-sm text-preto/50">{i + 1}.</span>
              <textarea
                aria-label={`Pergunta ${i + 1}`}
                rows={2}
                value={q.text}
                onChange={(e) => update(i, { text: e.target.value })}
                className="min-w-0 flex-1 rounded-lg border border-linha px-3 py-2 text-sm outline-none focus:border-dourado"
              />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 pl-6 text-sm">
              <select
                aria-label={`Tipo da pergunta ${i + 1}`}
                value={q.type}
                onChange={(e) => update(i, { type: e.target.value as QuestionType })}
                className="rounded-lg border border-linha bg-white px-2 py-1"
              >
                {QUESTION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {QUESTION_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
              <button type="button" disabled={i === 0} onClick={() => move(i, -1)} className="px-2 text-preto/60 disabled:opacity-30" aria-label="Subir">
                ↑
              </button>
              <button
                type="button"
                disabled={i === questions.length - 1}
                onClick={() => move(i, 1)}
                className="px-2 text-preto/60 disabled:opacity-30"
                aria-label="Descer"
              >
                ↓
              </button>
              <button
                type="button"
                onClick={() => setQuestions(questions.filter((_, j) => j !== i))}
                className="ml-auto text-bordo hover:underline"
              >
                Remover
              </button>
            </div>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="ghost"
          onClick={() => setQuestions([...questions, { id: newId(), text: '', type: 'sim_nao' }])}
        >
          + Pergunta
        </Button>
        <Button disabled={busy || questions.length === 0} onClick={() => void save()}>
          Salvar nova versão
        </Button>
        {saved && (
          <span role="status" className="text-sm text-preto/60">
            Versão {saved} salva.
          </span>
        )}
      </div>
    </section>
  );
}
