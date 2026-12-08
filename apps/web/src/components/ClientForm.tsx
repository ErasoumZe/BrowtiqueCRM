import { formatPhone, LEAD_SOURCES, type Client } from '@browtique/shared';
import { useState, type FormEvent } from 'react';
import { api, errorMessage } from '../api';
import { brDateToIso, isoToBrDate, maskBrDate, maskCpf, maskPhone } from '../masks';
import { Select } from './Modal';
import { Alert, Button, Field } from './ui';

export interface ClientFormValues {
  name: string;
  phone: string;
  birthDate: string;
  cpf: string;
  email: string;
  city: string;
  leadSource: string;
}

export const formatCpf = (cpf: string | null) =>
  cpf ? cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') : '';

/** "10/05/1990 · 36 anos" */
export function formatBirthDate(birthDate: string | null): string {
  if (!birthDate) return '';
  const [y, m, d] = birthDate.split('-').map(Number);
  const now = new Date();
  let age = now.getFullYear() - y!;
  if (now.getMonth() + 1 < m! || (now.getMonth() + 1 === m && now.getDate() < d!)) age--;
  return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y} · ${age} anos`;
}

export function ClientForm({
  initial,
  currentId,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial?: Client;
  currentId?: string;
  submitLabel: string;
  onSubmit: (values: ClientFormValues) => Promise<void>;
  onCancel?: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [phone, setPhone] = useState(initial ? formatPhone(initial.phone) : '');
  const [birthDate, setBirthDate] = useState(isoToBrDate(initial?.birthDate ?? null));
  const [cpf, setCpf] = useState(formatCpf(initial?.cpf ?? null));
  const [email, setEmail] = useState(initial?.email ?? '');
  const [city, setCity] = useState(initial?.city ?? '');
  const [leadSource, setLeadSource] = useState(initial?.leadSource ?? '');
  const [similar, setSimilar] = useState<Client[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function checkSimilar() {
    if (name.trim().length < 3 || name === initial?.name) return setSimilar([]);
    try {
      const found = await api<Client[]>(`/clients/similar?name=${encodeURIComponent(name)}`);
      setSimilar(found.filter((c) => c.id !== currentId));
    } catch {
      setSimilar([]);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit({ name, phone, birthDate: brDateToIso(birthDate), cpf, email, city, leadSource });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card p-4 md:p-6">
      {error && <Alert>{error}</Alert>}
      <div className="grid gap-x-4 sm:grid-cols-2">
        <Field
          label="Nome"
          required
          autoComplete="off"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => void checkSimilar()}
        />
        <Field
          label="Telefone (WhatsApp)"
          type="tel"
          inputMode="tel"
          required
          placeholder="(32) 99999-9999"
          value={phone}
          onChange={(e) => setPhone(maskPhone(e.target.value))}
        />
        <Field
          label="Data de nascimento"
          inputMode="numeric"
          required
          placeholder="dd/mm/aaaa"
          maxLength={10}
          value={birthDate}
          onChange={(e) => setBirthDate(maskBrDate(e.target.value))}
        />
        <Field
          label="CPF (opcional)"
          inputMode="numeric"
          placeholder="000.000.000-00"
          maxLength={14}
          value={cpf}
          onChange={(e) => setCpf(maskCpf(e.target.value))}
        />
        <Field label="E-mail (opcional)" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Field label="Cidade (opcional)" autoComplete="off" value={city} onChange={(e) => setCity(e.target.value)} />
        <Select label="Como conheceu o studio (opcional)" value={leadSource} onChange={(e) => setLeadSource(e.target.value)}>
          <option value="">Não informado</option>
          {[...LEAD_SOURCES, ...(leadSource && !(LEAD_SOURCES as readonly string[]).includes(leadSource) ? [leadSource] : [])].map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </Select>
      </div>
      {similar.length > 0 && (
        <div role="status" className="mb-4 rounded-lg bg-rosa/15 px-3 py-2 text-sm text-tinta">
          <p className="font-medium">Já existe cliente com nome parecido:</p>
          <ul className="mt-1">
            {similar.map((c) => (
              <li key={c.id}>
                {c.name} · {formatPhone(c.phone)}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-tinta/70">Confira se não é a mesma pessoa antes de salvar.</p>
        </div>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? 'Salvando…' : submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancelar
          </Button>
        )}
      </div>
    </form>
  );
}
