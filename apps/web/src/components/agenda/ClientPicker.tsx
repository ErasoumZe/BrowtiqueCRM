import { formatPhone, type Client, type ClientList } from '@browtique/shared';
import { useEffect, useState } from 'react';
import { api } from '../../api';
import { maskBrDate, maskPhone } from '../../masks';
import { Field } from '../ui';

export type ClientChoice =
  | { kind: 'existing'; client: Pick<Client, 'id' | 'name' | 'phone'> }
  /** birthDate fica como digitado (dd/mm/aaaa); quem envia converte. */
  | { kind: 'new'; name: string; phone: string; birthDate: string };

export function ClientPicker({
  value,
  onChange,
}: {
  value: ClientChoice | null;
  onChange: (value: ClientChoice | null) => void;
}) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Client[]>([]);

  useEffect(() => {
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    const timer = setTimeout(() => {
      api<ClientList>(`/clients?q=${encodeURIComponent(q)}`)
        .then((list) => setResults(list.items.slice(0, 6)))
        .catch(() => setResults([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [q]);

  if (value?.kind === 'existing') {
    return (
      <div className="mb-4 flex items-center justify-between rounded-lg bg-white px-3 py-2 ring-1 ring-dourado">
        <div>
          <p className="text-xs uppercase tracking-wide text-preto/50">Cliente</p>
          <p className="font-medium">{value.client.name}</p>
          <p className="text-sm text-preto/60">{formatPhone(value.client.phone)}</p>
        </div>
        <button type="button" className="text-sm text-bordo hover:underline" onClick={() => onChange(null)}>
          Trocar
        </button>
      </div>
    );
  }

  if (value?.kind === 'new') {
    return (
      <div className="mb-2 rounded-lg bg-white p-3 ring-1 ring-linha">
        <div className="mb-2 flex items-center justify-between">
          <p className="text-sm font-medium">Cliente nova</p>
          <button type="button" className="text-sm text-bordo hover:underline" onClick={() => onChange(null)}>
            Buscar cadastrada
          </button>
        </div>
        <Field label="Nome da cliente" required value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value })} />
        <Field
          label="Telefone da cliente"
          type="tel"
          required
          placeholder="(32) 99999-9999"
          value={value.phone}
          onChange={(e) => onChange({ ...value, phone: maskPhone(e.target.value) })}
        />
        <Field
          label="Nascimento da cliente"
          inputMode="numeric"
          required
          placeholder="dd/mm/aaaa"
          maxLength={10}
          value={value.birthDate}
          onChange={(e) => onChange({ ...value, birthDate: maskBrDate(e.target.value) })}
        />
      </div>
    );
  }

  return (
    <div className="mb-4">
      <Field label="Cliente" placeholder="Buscar por nome ou telefone" value={q} onChange={(e) => setQ(e.target.value)} />
      {results.length > 0 && (
        <ul className="-mt-2 mb-2 divide-y divide-linha rounded-lg bg-white ring-1 ring-linha">
          {results.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className="flex w-full justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-offwhite"
                onClick={() => onChange({ kind: 'existing', client: c })}
              >
                <span className="font-medium">{c.name}</span>
                <span className="text-preto/60">{formatPhone(c.phone)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        className="text-sm text-bordo hover:underline"
        onClick={() =>
          onChange({
            kind: 'new',
            // O que foi digitado na busca vira nome ou telefone, conforme for.
            name: /\d/.test(q) ? '' : q,
            phone: /\d/.test(q) ? maskPhone(q) : '',
            birthDate: '',
          })
        }
      >
        + Cadastrar cliente nova
      </button>
    </div>
  );
}
