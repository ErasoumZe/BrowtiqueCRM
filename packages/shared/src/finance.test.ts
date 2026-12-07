import { describe, expect, it } from 'vitest';
import { expenseInputSchema, formatCents, paymentInputSchema } from './finance';
import { SCREEN_LABELS, SCREENS } from './screens';

describe('tela Caixa', () => {
  it('existe na lista de permissões', () => {
    expect(SCREENS).toContain('financeiro');
    expect(SCREEN_LABELS.financeiro).toBe('Caixa');
  });
});

describe('paymentInputSchema', () => {
  it('aceita recebimento avulso com descrição', () => {
    const r = paymentInputSchema.parse({
      amountCents: 6000,
      method: 'pix',
      date: '2026-12-08',
      description: 'Venda de sérum',
    });
    expect(r).toMatchObject({ amountCents: 6000, method: 'pix' });
  });

  it('exige descrição quando não é de um atendimento', () => {
    const r = paymentInputSchema.safeParse({ amountCents: 6000, method: 'pix', date: '2026-12-08' });
    expect(r.error?.issues[0]?.message).toBe('Descreva o recebimento.');
  });

  it('recusa valor zero e forma desconhecida', () => {
    expect(
      paymentInputSchema.safeParse({ amountCents: 0, method: 'pix', date: '2026-12-08', description: 'x x' }).error
        ?.issues[0]?.message,
    ).toBe('Informe um valor maior que zero.');
    expect(
      paymentInputSchema.safeParse({ amountCents: 100, method: 'cheque', date: '2026-12-08', description: 'x x' })
        .success,
    ).toBe(false);
  });
});

describe('expenseInputSchema', () => {
  it('valida categoria e descrição', () => {
    expect(
      expenseInputSchema.safeParse({
        description: 'Aluguel de dezembro',
        category: 'aluguel',
        amountCents: 250000,
        method: 'pix',
        date: '2026-12-05',
      }).success,
    ).toBe(true);
    expect(
      expenseInputSchema.safeParse({ description: 'X', category: 'viagem', amountCents: 1, method: 'pix', date: '2026-12-05' })
        .success,
    ).toBe(false);
  });
});

describe('formatCents', () => {
  it('formata em reais', () => {
    expect(formatCents(125050)).toBe('R$ 1.250,50');
    expect(formatCents(-3000)).toBe('-R$ 30,00');
  });
});
