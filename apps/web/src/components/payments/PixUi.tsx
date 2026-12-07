import {
  formatCents,
  formatPhone,
  PIX_KEY_LABELS,
  PIX_KEY_TYPES,
  type Charge,
  type ChargeOptions,
  type PixKeyType,
  type PixSettings,
} from '@browtique/shared';
import { Check, Copy, Landmark, X } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../../api';
import { useAuth } from '../../auth';
import { centsToMoney, maskCpf, maskPhone, moneyToCents } from '../../masks';
import { MoneyField } from '../finance/EntryDialogs';
import { Modal, Select } from '../Modal';
import { Alert, Button, Field, Switch } from '../ui';

const maskKey = (type: PixKeyType, v: string) => (type === 'telefone' ? maskPhone(v) : type === 'cpf' ? maskCpf(v) : v);

/** Chave Pix do studio (só a administradora). */
export function PixSettingsDialog({ onClose }: { onClose: () => void }) {
  const [keyType, setKeyType] = useState<PixKeyType>('telefone');
  const [key, setKey] = useState('');
  const [receiverName, setReceiverName] = useState('');
  const [city, setCity] = useState('Juiz de Fora');
  const [sendConfirmation, setSendConfirmation] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    api<PixSettings | null>('/settings/pix').then((s) => {
      if (!s) return;
      setKeyType(s.keyType);
      setKey(s.keyType === 'telefone' ? formatPhone(s.key) : s.key);
      setReceiverName(s.receiverName);
      setCity(s.city);
      setSendConfirmation(s.sendConfirmation);
    }, () => {});
  }, []);

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api('/settings/pix', { method: 'PUT', body: { keyType, key, receiverName, city, sendConfirmation } });
      setSaved(true);
      setTimeout(onClose, 700);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Modal title="Chave Pix do studio" onClose={onClose}>
      <form onSubmit={save}>
        <Alert tone="info">
          É para esta chave que vão os Pix cobrados pelo WhatsApp. O código "copia e cola" é gerado aqui mesmo, sem taxa.
        </Alert>
        {error && <Alert>{error}</Alert>}
        <Select label="Tipo de chave" value={keyType} onChange={(e) => setKeyType(e.target.value as PixKeyType)}>
          {PIX_KEY_TYPES.map((t) => (
            <option key={t} value={t}>
              {PIX_KEY_LABELS[t]}
            </option>
          ))}
        </Select>
        <Field label="Chave" required value={key} onChange={(e) => setKey(maskKey(keyType, e.target.value))} />
        <Field
          label="Nome do recebedor"
          required
          hint="Como aparece no app do banco da cliente (até 25 letras)"
          value={receiverName}
          onChange={(e) => setReceiverName(e.target.value)}
        />
        <Field label="Cidade" required value={city} onChange={(e) => setCity(e.target.value)} />
        <div className="mb-5 flex items-center justify-between rounded-xl bg-fundo px-4 py-3">
          <span className="text-sm">Avisar a cliente quando o pagamento for confirmado</span>
          <Switch checked={sendConfirmation} label="Avisar a cliente" onChange={() => setSendConfirmation(!sendConfirmation)} />
        </div>
        <Button type="submit" size="lg" className="w-full">
          {saved ? 'Salvo ✓' : 'Salvar chave Pix'}
        </Button>
      </form>
    </Modal>
  );
}

const brDate = (iso: string) => iso.split('-').reverse().slice(0, 2).join('/');

/** Cobrar pelo chat: escolhe o atendimento (ou serviço/valor) e manda QR Code + copia e cola. */
export function ChargeDialog({ conversationId, onClose, onSent }: { conversationId: string; onClose: () => void; onSent: () => void }) {
  const { me } = useAuth();
  const [options, setOptions] = useState<ChargeOptions | null>(null);
  const [choice, setChoice] = useState<string>('outro');
  const [serviceId, setServiceId] = useState('');
  const [description, setDescription] = useState('');
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<ChargeOptions>(`/whatsapp/conversations/${conversationId}/charge-options`).then(
      (o) => {
        setOptions(o);
        const first = o.appointments[0];
        if (first) pickAppointment(first.id, o);
      },
      (err) => setError(errorMessage(err)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId]);

  function pickAppointment(id: string, o = options) {
    setChoice(id);
    const a = o?.appointments.find((x) => x.id === id);
    if (!a) return;
    setDescription(a.service);
    setValue(centsToMoney(a.priceCents - a.paidCents));
  }
  function pickService(id: string) {
    setServiceId(id);
    const s = options?.services.find((x) => x.id === id);
    if (!s) return;
    setDescription(s.name);
    setValue(centsToMoney(s.priceCents));
  }

  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/whatsapp/conversations/${conversationId}/charges`, {
        method: 'POST',
        body: { amountCents: moneyToCents(value), description, appointmentId: choice === 'outro' ? null : choice },
      });
      onSent();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Cobrar com Pix" onClose={onClose}>
      {!options && !error && <p className="py-8 text-center text-sm text-tinta/45">Carregando…</p>}
      {error && <Alert>{error}</Alert>}
      {options && !options.pixConfigured && (
        <div>
          <Alert tone="info">Falta cadastrar a chave Pix do studio para gerar a cobrança.</Alert>
          {me?.role === 'admin' ? (
            <Link to="/caixa?pix=1" className="block rounded-full bg-bordo py-3 text-center font-medium text-white">
              Cadastrar chave Pix
            </Link>
          ) : (
            <p className="text-sm text-tinta/60">Peça para a administradora cadastrar em Caixa › Chave Pix.</p>
          )}
        </div>
      )}
      {options?.pixConfigured && (
        <form onSubmit={send}>
          {options.appointments.length > 0 && (
            <fieldset className="mb-4">
              <legend className="mb-1.5 text-[13px] font-medium text-tinta/70">O que está sendo cobrado</legend>
              <div className="list-card">
                {options.appointments.map((a) => (
                  <label key={a.id} className="flex cursor-pointer items-center gap-3 px-4 py-3">
                    <input type="radio" name="charge-target" checked={choice === a.id} onChange={() => pickAppointment(a.id)} className="accent-bordo" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{a.service}</span>
                      <span className="block text-sm text-tinta/50">
                        {brDate(a.date)} às {a.start} com {a.professional}
                        {a.paidCents > 0 && ` · já pago ${formatCents(a.paidCents)}`}
                      </span>
                    </span>
                    <span className="text-sm font-medium tabular-nums">{formatCents(a.priceCents - a.paidCents)}</span>
                  </label>
                ))}
                <label className="flex cursor-pointer items-center gap-3 px-4 py-3">
                  <input type="radio" name="charge-target" checked={choice === 'outro'} onChange={() => setChoice('outro')} className="accent-bordo" />
                  <span>Outro valor (sinal, produto, pacote…)</span>
                </label>
              </div>
            </fieldset>
          )}
          {choice === 'outro' && options.services.length > 0 && (
            <Select label="Serviço (preenche nome e valor)" value={serviceId} onChange={(e) => pickService(e.target.value)}>
              <option value="">—</option>
              {options.services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {formatCents(s.priceCents)}
                </option>
              ))}
            </Select>
          )}
          <Field label="Descrição" required placeholder="Ex.: Sinal da micropigmentação" value={description} onChange={(e) => setDescription(e.target.value)} />
          <MoneyField label="Valor" value={value} onChange={setValue} />
          <p className="mb-5 text-xs text-tinta/50">
            A cliente recebe o QR Code com o valor e, logo depois, o código Pix copia e cola. Quando o dinheiro cair na conta, toque em
            "Recebido" na conversa: o caixa é lançado sozinho.
          </p>
          <Button type="submit" size="lg" className="w-full" disabled={busy || !value}>
            <Landmark className="size-4" /> Enviar cobrança {value && `de ${value}`}
          </Button>
        </form>
      )}
    </Modal>
  );
}

/** Cobranças aguardando pagamento (na conversa ou no caixa), com "Recebido" e "Cancelar". */
export function PendingCharges({
  conversationId,
  compact = false,
  refreshKey = 0,
  onChanged,
}: {
  /** Sem conversa: lista todas as pendentes (caixa). */
  conversationId?: string;
  compact?: boolean;
  refreshKey?: number;
  onChanged?: () => void;
}) {
  const [charges, setCharges] = useState<Charge[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const list = conversationId
        ? (await api<Charge[]>(`/whatsapp/conversations/${conversationId}/charges`)).filter((c) => c.status === 'pendente')
        : await api<Charge[]>('/charges');
      setCharges(list);
    } catch {
      setCharges([]);
    }
  }, [conversationId]);
  useEffect(() => void load(), [load, refreshKey]);

  async function act(c: Charge, action: 'paid' | 'cancel') {
    if (action === 'paid' && !window.confirm(`Confirmar que ${formatCents(c.amountCents)} caiu na conta? Vai ser lançado no caixa.`)) return;
    if (action === 'cancel' && !window.confirm('Cancelar esta cobrança?')) return;
    setError(null);
    try {
      await api(`/charges/${c.id}/${action}`, { method: 'POST' });
      await load();
      onChanged?.();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  if (charges.length === 0) return error ? <Alert>{error}</Alert> : null;
  return (
    <div className={compact ? 'border-t border-linha/70 bg-[#fdf6e3] px-3 py-2' : 'mb-6'}>
      {error && <Alert>{error}</Alert>}
      {!compact && <h2 className="mb-2 text-sm font-semibold text-tinta/60">Pix aguardando pagamento</h2>}
      <ul className={compact ? 'space-y-1.5' : 'list-card'}>
        {charges.map((c) => (
          <li key={c.id} className={`flex flex-wrap items-center gap-2 text-sm ${compact ? '' : 'px-4 py-3'}`}>
            <Landmark className="size-4 shrink-0 text-[#8a6d1f]" aria-hidden />
            <span className="min-w-0 flex-1">
              <strong className="font-semibold tabular-nums">{formatCents(c.amountCents)}</strong> · {c.description}
              <span className="text-tinta/50">
                {' '}
                · aguardando{!conversationId && ` · ${formatPhone(c.phone)}`}
              </span>
            </span>
            <button
              type="button"
              title="Copiar código Pix"
              aria-label="Copiar código Pix"
              onClick={() => {
                void navigator.clipboard?.writeText(c.brCode);
                setCopied(c.id);
                setTimeout(() => setCopied(null), 1500);
              }}
              className="rounded-full p-1.5 text-tinta/50 hover:bg-white"
            >
              {copied === c.id ? <Check className="size-4 text-[#2f5d45]" /> : <Copy className="size-4" />}
            </button>
            <button
              type="button"
              onClick={() => void act(c, 'paid')}
              className="inline-flex items-center gap-1 rounded-full bg-[#4f8a6b] px-3 py-1 text-[13px] font-medium text-white hover:bg-[#3f7559]"
            >
              <Check className="size-3.5" /> Recebido
            </button>
            <button type="button" aria-label="Cancelar cobrança" onClick={() => void act(c, 'cancel')} className="rounded-full p-1.5 text-tinta/45 hover:bg-white hover:text-bordo">
              <X className="size-4" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
