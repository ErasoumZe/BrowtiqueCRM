import { formatPhone, type Client, isReferralSource } from "@browtique/shared";
import { ReferrerPicker, type Referrer } from "./ReferrerPicker";
import { useState, type FormEvent } from "react";
import { api, errorMessage } from "../api";
import {
  brDateToIso,
  isoToBrDate,
  maskBrDate,
  maskCpf,
  maskPhone,
} from "../masks";
import { ColorPicker, LeadSourceSelect } from "./ClientOptions";
import { Alert, Button, Field } from "./ui";

export interface ClientFormValues {
  name: string;
  phone: string;
  birthDate: string;
  cpf: string;
  email: string;
  city: string;
  address: string;
  notes: string;
  leadSource: string;
  colorId: string | null;
  referredById: string | null;
}

export const formatCpf = (cpf: string | null) =>
  cpf ? cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4") : "";

/** "10/05/1990 · 36 anos" */
export function formatBirthDate(birthDate: string | null): string {
  if (!birthDate) return "";
  const [y, m, d] = birthDate.split("-").map(Number);
  const now = new Date();
  let age = now.getFullYear() - y!;
  if (
    now.getMonth() + 1 < m! ||
    (now.getMonth() + 1 === m && now.getDate() < d!)
  )
    age--;
  return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y} · ${age} anos`;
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
  const [name, setName] = useState(initial?.name ?? "");
  const [phone, setPhone] = useState(initial ? formatPhone(initial.phone) : "");
  const [birthDate, setBirthDate] = useState(
    isoToBrDate(initial?.birthDate ?? null),
  );
  const [cpf, setCpf] = useState(formatCpf(initial?.cpf ?? null));
  const [email, setEmail] = useState(initial?.email ?? "");
  const [city, setCity] = useState(initial?.city ?? "");
  const [address, setAddress] = useState(initial?.address ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [leadSource, setLeadSource] = useState(initial?.leadSource ?? "");
  const [referredBy, setReferredBy] = useState<Referrer>(
    initial?.referredBy ?? null,
  );
  const [colorId, setColorId] = useState<string | null>(
    initial?.color?.id ?? null,
  );
  const [similar, setSimilar] = useState<Client[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function checkSimilar() {
    if (name.trim().length < 3 || name === initial?.name) return setSimilar([]);
    try {
      const found = await api<Client[]>(
        `/clients/similar?name=${encodeURIComponent(name)}`,
      );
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
      await onSubmit({
        name,
        phone,
        birthDate: brDateToIso(birthDate),
        cpf,
        email,
        city,
        address,
        notes,
        leadSource,
        colorId,
        referredById: isReferralSource(leadSource)
          ? (referredBy?.id ?? null)
          : null,
      });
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
        <Field
          label="E-mail (opcional)"
          type="email"
          autoComplete="off"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Field
          label="Cidade (opcional)"
          autoComplete="off"
          value={city}
          onChange={(e) => setCity(e.target.value)}
        />
        <Field
          label="Endereço (opcional)"
          autoComplete="off"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
        />
        <LeadSourceSelect
          label="Segmentação (opcional)"
          value={leadSource}
          onChange={setLeadSource}
        />
        {isReferralSource(leadSource) && (
          <div className="sm:col-span-2">
            <ReferrerPicker
              value={referredBy}
              onChange={setReferredBy}
              excludeId={initial?.id}
            />
          </div>
        )}
      </div>
      <label className="mb-4 block">
        <span className="mb-1.5 block text-sm font-medium text-tinta/80">
          Observação (opcional)
        </span>
        <textarea
          value={notes}
          maxLength={1000}
          rows={2}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Preferências, como gosta de ser atendida, horários que prefere…"
          className="w-full rounded-xl border border-linha bg-white px-3.5 py-2.5 text-[15px] outline-none focus:border-rosa"
        />
      </label>
      <ColorPicker
        defaultNew={!initial}
        value={colorId}
        onChange={setColorId}
      />
      {similar.length > 0 && (
        <div
          role="status"
          className="mb-4 rounded-lg bg-rosa/15 px-3 py-2 text-sm text-tinta"
        >
          <p className="font-medium">Já existe cliente com nome parecido:</p>
          <ul className="mt-1">
            {similar.map((c) => (
              <li key={c.id}>
                {c.name} · {formatPhone(c.phone)}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-tinta/70">
            Confira se não é a mesma pessoa antes de salvar.
          </p>
        </div>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? "Salvando…" : submitLabel}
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
