import type { Anamnesis, AnamnesisTemplate, Answer } from '@browtique/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage } from '../../api';
import { Alert, Button } from '../ui';

export function AnamnesisForm({
  clientId,
  onSaved,
  onCancel,
}: {
  clientId: string;
  onSaved: (a: Anamnesis) => void;
  onCancel: () => void;
}) {
  const [template, setTemplate] = useState<AnamnesisTemplate | null>(null);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<AnamnesisTemplate>('/anamnesis/template')
      .then(setTemplate)
      .catch((err) => setError(errorMessage(err)));
  }, []);

  const set = (questionId: string, patch: Partial<Answer>) =>
    setAnswers({ ...answers, [questionId]: { ...answers[questionId], ...patch, questionId } });

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!template) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await api<Anamnesis>(`/clients/${clientId}/anamneses`, {
        method: 'POST',
        body: { templateVersion: template.version, answers: Object.values(answers) },
      });
      onSaved(saved);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (!template) return error ? <Alert>{error}</Alert> : <p className="text-preto/60">Carregando…</p>;

  return (
    <form onSubmit={submit} className="mb-6 rounded-xl bg-white p-4 ring-1 ring-dourado md:p-6">
      <h3 className="mb-4 font-serif text-2xl">Nova anamnese</h3>
      <ol className="space-y-5">
        {template.questions.map((q, i) => {
          const a = answers[q.id];
          return (
            <li key={q.id}>
              {q.type === 'confirmacao' ? (
                <label className="flex items-start gap-3 rounded-lg bg-offwhite p-3 text-sm font-medium">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-5 w-5 accent-bordo"
                    checked={a?.confirmed === true}
                    onChange={(e) => set(q.id, { confirmed: e.target.checked })}
                  />
                  {q.text}
                </label>
              ) : (
                <fieldset>
                  <legend className="mb-2 text-sm font-medium">
                    {i + 1}. {q.text}
                  </legend>
                  {q.type === 'sim_nao' && (
                    <div className="mb-2 flex gap-2">
                      {[
                        { label: 'Não', value: false },
                        { label: 'Sim', value: true },
                      ].map((opt) => (
                        <label
                          key={opt.label}
                          className={`cursor-pointer rounded-full px-4 py-1.5 text-sm ring-1 ${
                            a?.yes === opt.value ? 'bg-bordo text-offwhite ring-bordo' : 'bg-white ring-linha'
                          }`}
                        >
                          <input
                            type="radio"
                            className="sr-only"
                            name={q.id}
                            checked={a?.yes === opt.value}
                            onChange={() => set(q.id, { yes: opt.value })}
                          />
                          {opt.label}
                        </label>
                      ))}
                    </div>
                  )}
                  {(q.type === 'texto' || a?.yes === true) && (
                    <textarea
                      aria-label={q.type === 'texto' ? q.text : `Detalhe: ${q.text}`}
                      placeholder={q.type === 'texto' ? '' : 'Qual? Desde quando?'}
                      rows={2}
                      value={a?.details ?? ''}
                      onChange={(e) => set(q.id, { details: e.target.value })}
                      className="w-full rounded-lg border border-linha px-3 py-2 text-sm outline-none focus:border-dourado focus:ring-2 focus:ring-dourado/30"
                    />
                  )}
                </fieldset>
              )}
            </li>
          );
        })}
      </ol>
      {error && (
        <div className="mt-4">
          <Alert>{error}</Alert>
        </div>
      )}
      <div className="mt-5 flex gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? 'Salvando…' : 'Salvar anamnese'}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
      <p className="mt-3 text-xs text-preto/50">Depois de salva, a anamnese não pode ser alterada.</p>
    </form>
  );
}
