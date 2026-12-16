import { formatPhone, isReferralSource, type Client, type ClientList } from '@browtique/shared';
import { UserPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, errorMessage } from '../../api';
import { maskBrDate, maskPhone } from '../../masks';
import { Field, Initials } from '../ui';
import { ColorPicker, LeadSourceSelect } from '../ClientOptions';
import { ReferrerPicker, type Referrer } from '../ReferrerPicker';

export type ClientChoice =
  | { kind: 'existing'; client: Pick<Client, 'id' | 'name' | 'phone' | 'color' | 'leadSource'> }
  /** birthDate fica como digitado (dd/mm/aaaa); quem envia converte. */
  | { kind: 'new'; name: string; phone: string; birthDate: string; leadSource: string; colorId: string | null; referredBy: Referrer };

const linkButton = 'text-sm font-medium text-bordo transition hover:text-bordo-escuro';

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
      <div className="mb-5 rounded-2xl bg-fundo p-3">
        <div className="mb-3 flex items-center gap-3">
          <Initials name={value.client.name} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{value.client.name}</p>
            <p className="text-sm text-tinta/50">
              {formatPhone(value.client.phone)}
              {value.client.leadSource ? ` · ${value.client.leadSource}` : ''}
            </p>
          </div>
          <button type="button" className={linkButton} onClick={() => onChange(null)}>
            Trocar
          </button>
        </div>
        {/* A cor fica no cadastro da cliente: trocar aqui já salva. */}
        <ExistingColor client={value.client} onSaved={(client) => onChange({ kind: 'existing', client })} />
      </div>
    );
  }

  if (value?.kind === 'new') {
    return (
      <div className="mb-5 rounded-2xl bg-fundo p-4">
        <div className="mb-3 flex items-center justify-between">
          <p className="font-medium">Cliente nova</p>
          <button type="button" className={linkButton} onClick={() => onChange(null)}>
            Buscar cadastrada
          </button>
        </div>
        <Field
          label="Nome da cliente"
          required
          value={value.name}
          onChange={(e) => onChange({ ...value, name: e.target.value })}
        />
        <div className="grid gap-x-3 sm:grid-cols-2">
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
        <LeadSourceSelect value={value.leadSource} onChange={(leadSource) => onChange({ ...value, leadSource })} />
        {isReferralSource(value.leadSource) && (
          <ReferrerPicker value={value.referredBy} onChange={(referredBy) => onChange({ ...value, referredBy })} />
        )}
        <ColorPicker defaultNew value={value.colorId} onChange={(colorId) => onChange({ ...value, colorId })} />
      </div>
    );
  }

  return (
    <div className="mb-5">
      <Field label="Cliente" placeholder="Buscar por nome ou telefone" value={q} onChange={(e) => setQ(e.target.value)} />
      {results.length > 0 && (
        <ul className="-mt-2 mb-3 list-card">
          {results.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition hover:bg-fundo"
                onClick={() => onChange({ kind: 'existing', client: c })}
              >
                <Initials name={c.name} className="size-8 text-xs" />
                <span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>
                <span className="text-sm text-tinta/50">{formatPhone(c.phone)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        className={`inline-flex items-center gap-1.5 ${linkButton}`}
        onClick={() =>
          onChange({
            kind: 'new',
            // O que foi digitado na busca vira nome ou telefone, conforme for.
            name: /\d/.test(q) ? '' : q,
            phone: /\d/.test(q) ? maskPhone(q) : '',
            birthDate: '',
            leadSource: '',
            colorId: null,
            referredBy: null,
          })
        }
      >
        <UserPlus className="size-4" strokeWidth={2} />
        Cadastrar cliente nova
      </button>
    </div>
  );
}

/** Cor da cliente já cadastrada: escolher salva no cadastro dela (vale para os próximos horários também). */
function ExistingColor({
  client,
  onSaved,
}: {
  client: Pick<Client, 'id' | 'name' | 'phone' | 'color' | 'leadSource'>;
  onSaved: (c: Pick<Client, 'id' | 'name' | 'phone' | 'color' | 'leadSource'>) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <ColorPicker
        value={client.color?.id ?? null}
        onChange={async (colorId) => {
          setError(null);
          try {
            const updated = await api<Client>(`/clients/${client.id}`, { method: 'PATCH', body: { colorId } });
            onSaved(updated);
          } catch (err) {
            setError(errorMessage(err));
          }
        }}
      />
      {error && <p className="-mt-2 mb-2 text-sm text-bordo">{error}</p>}
    </>
  );
}
