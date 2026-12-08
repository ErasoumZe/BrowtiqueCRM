import { describe, expect, it } from 'vitest';
import { cardMachineSchema, emptyRates, feeOf, formatRate, grossFor, parseRate, rateFor, type CardMachine } from './card-machines';

function machine(patch: Partial<CardMachine> = {}): CardMachine {
  const rates = emptyRates();
  rates.pix = 75;
  rates.debito.visa = 137;
  rates.debito.elo = 189;
  rates.credito.visa[0] = 315;
  rates.credito.visa[2] = 699;
  rates.credito.elo[0] = 399;
  return {
    id: 'm1',
    name: 'Stone do balcão',
    provider: 'stone',
    active: true,
    isDefault: true,
    maxInstallments: 12,
    sameForAllBrands: false,
    rates,
    ...patch,
  };
}

describe('taxas da maquininha', () => {
  it('acha a taxa por forma, bandeira e parcelas', () => {
    const m = machine();
    expect(rateFor(m, 'pix')).toBe(75);
    expect(rateFor(m, 'debito', 'elo')).toBe(189);
    expect(rateFor(m, 'credito', 'visa', 1)).toBe(315);
    expect(rateFor(m, 'credito', 'visa', 3)).toBe(699);
    expect(rateFor(m, 'credito', 'visa', 2)).toBeNull();
  });

  it('com a mesma taxa para todas as bandeiras usa a coluna única', () => {
    expect(rateFor(machine({ sameForAllBrands: true }), 'debito', 'elo')).toBe(137);
  });

  it('não passa do máximo de parcelas', () => {
    expect(rateFor(machine({ maxInstallments: 2 }), 'credito', 'visa', 3)).toBeNull();
  });

  it('calcula o que fica com a maquininha e quanto cobrar para repassar', () => {
    expect(feeOf(5000, 315)).toBe(158);
    const gross = grossFor(5000, 315);
    expect(gross).toBe(5163);
    expect(gross - feeOf(gross, 315)).toBeGreaterThanOrEqual(5000);
    expect(grossFor(5000, 0)).toBe(5000);
  });

  it('lê e mostra a taxa como a pessoa digita', () => {
    expect(parseRate('3,15')).toBe(315);
    expect(parseRate('3,15%')).toBe(315);
    expect(parseRate('0.75')).toBe(75);
    expect(parseRate('')).toBeNull();
    expect(parseRate('abc')).toBeUndefined();
    expect(formatRate(315)).toBe('3,15%');
  });

  it('valida o cadastro', () => {
    const ok = cardMachineSchema.safeParse({ name: 'Stone', provider: 'stone', rates: emptyRates() });
    expect(ok.success).toBe(true);
    const bad = cardMachineSchema.safeParse({ name: 'Stone', provider: 'stone', rates: { ...emptyRates(), pix: 5000 } });
    expect(bad.success).toBe(false);
  });
});
