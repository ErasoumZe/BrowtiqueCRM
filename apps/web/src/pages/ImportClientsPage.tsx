import type { ImportPreview, ImportRows } from '@browtique/shared';
import { useState, type ChangeEvent } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../api';
import { Alert, Button, PageTitle } from '../components/ui';
import { guessColumns, readSpreadsheet, toImportRows, type Cell, type ColumnMap } from '../sheet';

const FIELDS: { key: keyof ColumnMap; label: string; optional?: boolean }[] = [
  { key: 'name', label: 'Nome' },
  { key: 'phone', label: 'Telefone' },
  { key: 'cpf', label: 'CPF', optional: true },
];

export function ImportClientsPage() {
  const [fileName, setFileName] = useState('');
  const [sheet, setSheet] = useState<Cell[][] | null>(null);
  const [map, setMap] = useState<ColumnMap>({ name: -1, phone: -1, cpf: -1 });
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [done, setDone] = useState<ImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const header = sheet?.[0] ?? [];
  const rows = (): ImportRows['rows'] => (sheet ? toImportRows(sheet, map) : []);

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setPreview(null);
    setDone(null);
    setError(null);
    if (!file) return;
    try {
      const data = await readSpreadsheet(file);
      if (data.length < 2) throw new Error('vazia');
      setFileName(file.name);
      setSheet(data);
      setMap(guessColumns(data[0] ?? []));
    } catch {
      setSheet(null);
      setError('Não consegui ler esta planilha. Use um arquivo .xlsx ou .csv com cabeçalho.');
    }
  }

  async function send(path: string, then: (p: ImportPreview) => void) {
    setBusy(true);
    setError(null);
    try {
      then(await api<ImportPreview>(path, { method: 'POST', body: { rows: rows() } }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <section className="max-w-2xl">
        <PageTitle>Importação concluída</PageTitle>
        <p className="mb-6">
          {done.toCreate} clientes novas cadastradas e {done.toMerge} já existentes atualizadas.
        </p>
        <Link to="/clientes" className="text-bordo hover:underline">
          Ver clientes
        </Link>
      </section>
    );
  }

  return (
    <section className="max-w-3xl">
      <Link to="/clientes" className="mb-4 inline-block text-sm text-bordo hover:underline">
        ← Clientes
      </Link>
      <PageTitle>Importar planilha</PageTitle>
      <p className="mb-4 text-sm text-preto/70">
        Use a planilha exportada do WaSeller (.xlsx ou .csv). Clientes com o mesmo telefone não são
        duplicadas.
      </p>
      {error && <Alert>{error}</Alert>}

      <label className="mb-6 block rounded-xl border border-dashed border-dourado bg-white p-6 text-center text-sm">
        <span className="font-medium text-bordo">{fileName || 'Escolher arquivo'}</span>
        <input type="file" accept=".xlsx,.csv" onChange={(e) => void onFile(e)} className="sr-only" />
      </label>

      {sheet && (
        <div className="mb-6 rounded-xl bg-white p-4 ring-1 ring-linha md:p-6">
          <h2 className="mb-3 text-xl">Colunas</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            {FIELDS.map((f) => (
              <label key={f.key} className="block text-sm">
                <span className="mb-1 block font-medium text-preto/80">{f.label}</span>
                <select
                  value={map[f.key]}
                  onChange={(e) => {
                    setPreview(null);
                    setMap({ ...map, [f.key]: Number(e.target.value) });
                  }}
                  className="w-full rounded-lg border border-linha bg-white px-3 py-2"
                >
                  <option value={-1}>{f.optional ? 'Não importar' : 'Escolha a coluna'}</option>
                  {header.map((h, i) => (
                    <option key={i} value={i}>
                      {String(h ?? `Coluna ${i + 1}`)}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <p className="mt-3 text-sm text-preto/60">{sheet.length - 1} linhas na planilha.</p>
          <Button
            className="mt-4"
            disabled={busy || map.name < 0 || map.phone < 0}
            onClick={() => void send('/clients/import/preview', setPreview)}
          >
            Ver resumo
          </Button>
        </div>
      )}

      {preview && (
        <div className="rounded-xl bg-white p-4 ring-1 ring-dourado md:p-6">
          <h2 className="mb-3 text-xl">Resumo</h2>
          <ul className="space-y-1 text-sm">
            <li>
              <strong>{preview.toCreate}</strong> clientes novas
            </li>
            <li>
              <strong>{preview.toMerge}</strong> já cadastradas (serão juntadas pelo telefone)
            </li>
            <li>
              <strong>{preview.duplicatesInFile}</strong> repetidas na própria planilha
            </li>
            <li>
              <strong>{preview.invalid.length}</strong> linhas com problema
            </li>
          </ul>
          {preview.invalid.length > 0 && (
            <ul className="mt-3 max-h-48 overflow-auto rounded bg-offwhite p-3 text-xs text-preto/70">
              {preview.invalid.map((i) => (
                <li key={i.line}>
                  Linha {i.line}: {i.reason}
                </li>
              ))}
            </ul>
          )}
          <Button
            className="mt-4"
            disabled={busy || preview.toCreate + preview.toMerge === 0}
            onClick={() => void send('/clients/import', setDone)}
          >
            {busy ? 'Importando…' : 'Confirmar importação'}
          </Button>
        </div>
      )}
    </section>
  );
}
