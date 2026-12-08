import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHODS,
  type ExpenseCategory,
  type PaymentMethod,
} from '@browtique/shared';
import { useState, type FormEvent } from 'react';
import { api, errorMessage } from '../../api';
import { maskMoney, moneyToCents } from '../../masks';
import { Modal, Select } from '../Modal';
import { Alert, Button, Field, Segmented } from '../ui';
import { CardFields, cardBody, NO_CARD, useMachines, type CardChoice } from '../payments/CardFields';

export function MethodPicker({ value, onChange }: { value: PaymentMethod; onChange: (m: PaymentMethod) => void }) {
  return (
    <div className="mb-4">
      <p className="mb-1.5 text-[13px] font-medium text-tinta/70">Forma de pagamento</p>
      <Segmented
        label="Forma de pagamento"
        value={value}
        onChange={onChange}
        options={PAYMENT_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] }))}
      />
    </div>
  );
}

export function MoneyField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field
      label={label}
      inputMode="numeric"
      placeholder="R$ 0,00"
      required
      value={value}
      onChange={(e) => onChange(maskMoney(e.target.value))}
    />
  );
}

function useSave(action: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, submit };
}

export function PaymentDialog({ date, onClose, onSaved }: { date: string; onClose: () => void; onSaved: () => void }) {
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('pix');
  const [day, setDay] = useState(date);
  const [card, setCard] = useState<CardChoice>(NO_CARD);
  const machines = useMachines();
  const { busy, error, submit } = useSave(async () => {
    await api('/finance/payments', {
      method: 'POST',
      body: { description, amountCents: moneyToCents(amount), method, date: day, ...cardBody(method, card) },
    });
    onSaved();
  });
  return (
    <Modal title="Novo recebimento" onClose={onClose}>
      <form onSubmit={submit}>
        {error && <Alert>{error}</Alert>}
        <Field
          label="Descrição"
          placeholder="Venda de sérum, henna avulsa…"
          required
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <div className="grid gap-x-3 sm:grid-cols-2">
          <MoneyField label="Valor" value={amount} onChange={setAmount} />
          <Field label="Data" type="date" required value={day} onChange={(e) => setDay(e.target.value)} />
        </div>
        <MethodPicker value={method} onChange={setMethod} />
        <CardFields method={method} amountCents={moneyToCents(amount)} value={card} onChange={setCard} machines={machines} />
        <Button type="submit" size="lg" disabled={busy} className="mt-2 w-full">
          Registrar recebimento
        </Button>
        <p className="mt-3 text-center text-xs text-tinta/40">
          Recebimento de um atendimento? Registre pela agenda, no próprio horário.
        </p>
      </form>
    </Modal>
  );
}

export function ExpenseDialog({ date, onClose, onSaved }: { date: string; onClose: () => void; onSaved: () => void }) {
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('produtos');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('pix');
  const [day, setDay] = useState(date);
  const { busy, error, submit } = useSave(async () => {
    await api('/finance/expenses', {
      method: 'POST',
      body: { description, category, amountCents: moneyToCents(amount), method, date: day },
    });
    onSaved();
  });
  return (
    <Modal title="Nova despesa" onClose={onClose}>
      <form onSubmit={submit}>
        {error && <Alert>{error}</Alert>}
        <Field
          label="Descrição"
          placeholder="Linha, pinças, conta de luz…"
          required
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <div className="grid gap-x-3 sm:grid-cols-2">
          <Select label="Categoria" value={category} onChange={(e) => setCategory(e.target.value as ExpenseCategory)}>
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {EXPENSE_CATEGORY_LABELS[c]}
              </option>
            ))}
          </Select>
          <MoneyField label="Valor" value={amount} onChange={setAmount} />
        </div>
        <Field label="Data" type="date" required value={day} onChange={(e) => setDay(e.target.value)} />
        <MethodPicker value={method} onChange={setMethod} />
        <Button type="submit" size="lg" disabled={busy} className="mt-2 w-full">
          Registrar despesa
        </Button>
      </form>
    </Modal>
  );
}
