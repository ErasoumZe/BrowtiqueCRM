import {
  CARD_BRAND_LABELS,
  CARD_BRANDS,
  feeOf,
  formatCents,
  formatRate,
  rateFor,
  type CardBrand,
  type CardMachine,
  type PaymentMethod,
} from '@browtique/shared';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../../api';
import { useAuth } from '../../auth';
import { Select } from '../Modal';
import { CardBrandLogo } from './BrandLogos';

export interface CardChoice {
  machineId: string | null;
  cardBrand: CardBrand | null;
  installments: number | null;
}

export const NO_CARD: CardChoice = { machineId: null, cardBrand: null, installments: null };

/** Maquininhas ativas (a principal primeiro). */
export function useMachines(): CardMachine[] | null {
  const [machines, setMachines] = useState<CardMachine[] | null>(null);
  useEffect(() => {
    api<CardMachine[]>('/card-machines')
      .then((list) => setMachines(list.filter((m) => m.active)))
      .catch(() => setMachines([]));
  }, []);
  return machines;
}

/** Escolha que vai junto do recebimento (o que é null não é enviado). */
export function cardBody(method: PaymentMethod, choice: CardChoice) {
  if (method === 'dinheiro' || !choice.machineId) return {};
  return {
    machineId: choice.machineId,
    cardBrand: method === 'pix' ? null : choice.cardBrand,
    installments: method === 'credito' ? (choice.installments ?? 1) : null,
  };
}

/** Bandeiras em botões com a logo. */
export function BrandPicker({ value, onChange }: { value: CardBrand | null; onChange: (b: CardBrand) => void }) {
  return (
    <div role="radiogroup" aria-label="Bandeira" className="flex flex-wrap gap-2">
      {CARD_BRANDS.map((b) => (
        <button
          key={b}
          type="button"
          role="radio"
          aria-checked={value === b}
          aria-label={CARD_BRAND_LABELS[b]}
          title={CARD_BRAND_LABELS[b]}
          onClick={() => onChange(b)}
          className={`rounded-[10px] p-0.5 transition duration-200 ease-apple ${
            value === b ? 'ring-2 ring-bordo ring-offset-1' : 'opacity-55 hover:opacity-100'
          }`}
        >
          <CardBrandLogo brand={b} className="h-8 w-[51px]" />
        </button>
      ))}
    </div>
  );
}

/**
 * Maquininha, bandeira e parcelas de um recebimento, com a taxa calculada na hora.
 * Dinheiro não mostra nada; Pix pergunta se caiu direto na conta ou na maquininha.
 */
export function CardFields({
  method,
  amountCents,
  value,
  onChange,
  machines,
}: {
  method: PaymentMethod;
  amountCents: number;
  value: CardChoice;
  onChange: (next: CardChoice) => void;
  machines: CardMachine[] | null;
}) {
  const { me } = useAuth();
  const isCard = method === 'debito' || method === 'credito';

  // Cartão começa na maquininha principal; Pix começa "direto na conta".
  useEffect(() => {
    if (!machines) return;
    if (isCard) {
      if (!value.machineId && machines[0]) {
        onChange({ machineId: machines[0].id, cardBrand: value.cardBrand ?? 'visa', installments: 1 });
      }
    } else if (value.machineId) {
      onChange(NO_CARD);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [method, machines]);

  if (method === 'dinheiro' || !machines) return null;
  if (machines.length === 0) {
    if (!isCard) return null;
    return (
      <p className="mb-4 -mt-1 text-xs text-tinta/50">
        Sem maquininha cadastrada, a taxa não é descontada.{' '}
        {me?.role === 'admin' && (
          <Link to="/pagamentos" className="font-medium text-bordo underline-offset-2 hover:underline">
            Cadastrar maquininha
          </Link>
        )}
      </p>
    );
  }

  const machine = machines.find((m) => m.id === value.machineId) ?? null;
  const pixMachines = machines.filter((m) => m.rates.pix !== null);
  if (method === 'pix' && pixMachines.length === 0) return null;

  const rate = machine ? rateFor(machine, method === 'pix' ? 'pix' : method, value.cardBrand ?? 'visa', value.installments ?? 1) : null;
  const fee = rate !== null && amountCents > 0 ? feeOf(amountCents, rate) : 0;

  return (
    <div className="mb-4 rounded-2xl bg-fundo/70 p-3.5 ring-1 ring-linha/60">
      <div className="grid gap-x-3 sm:grid-cols-2">
        <Select
          label={method === 'pix' ? 'Onde caiu o Pix' : 'Maquininha'}
          value={value.machineId ?? ''}
          onChange={(e) => onChange({ ...value, machineId: e.target.value || null })}
        >
          {method === 'pix' && <option value="">Direto na conta (sem taxa)</option>}
          {(method === 'pix' ? pixMachines : machines).map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </Select>
        {method === 'credito' && machine && (
          <Select
            label="Parcelas"
            value={String(value.installments ?? 1)}
            onChange={(e) => onChange({ ...value, installments: Number(e.target.value) })}
          >
            {Array.from({ length: machine.maxInstallments }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n === 1 ? 'À vista' : `${n}x${amountCents > 0 ? ` de ${formatCents(Math.ceil(amountCents / n))}` : ''}`}
              </option>
            ))}
          </Select>
        )}
      </div>
      {isCard && machine && (
        <div className="mb-3">
          <p className="mb-1.5 text-[13px] font-medium text-tinta/70">Bandeira</p>
          <BrandPicker value={value.cardBrand} onChange={(b) => onChange({ ...value, cardBrand: b })} />
        </div>
      )}
      {machine && (
        <p className="text-sm text-tinta/60">
          {rate === null ? (
            <>Taxa não cadastrada para esta opção: nada é descontado.</>
          ) : (
            <>
              Taxa {formatRate(rate)} · {formatCents(fee)} ·{' '}
              <span className="font-semibold text-tinta">cai {formatCents(Math.max(0, amountCents - fee))}</span>
            </>
          )}
        </p>
      )}
    </div>
  );
}
