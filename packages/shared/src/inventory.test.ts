import { describe, expect, it } from 'vitest';
import { payoutInputSchema } from './finance';
import { isLowStock, saleInputSchema, stockMoveSchema } from './inventory';
import { SCREEN_LABELS, SCREENS } from './screens';

const id = '3f1c2a4e-8b6d-4c2a-9f1e-2b3c4d5e6f70';

describe('estoque', () => {
  it('tem tela própria de permissão', () => {
    expect(SCREENS).toContain('estoque');
    expect(SCREEN_LABELS.estoque).toBe('Produtos');
  });

  it('entrada precisa ser positiva; ajuste pode ser negativo', () => {
    expect(stockMoveSchema.safeParse({ kind: 'entrada', quantity: -2 }).error?.issues[0]?.message).toBe(
      'A entrada precisa ser positiva.',
    );
    expect(stockMoveSchema.safeParse({ kind: 'ajuste', quantity: -2 }).success).toBe(true);
    expect(stockMoveSchema.safeParse({ kind: 'ajuste', quantity: 0 }).error?.issues[0]?.message).toBe(
      'Informe a quantidade.',
    );
  });

  it('venda não aceita produto repetido nem carrinho vazio', () => {
    const base = { method: 'pix', date: '2026-12-08' };
    expect(saleInputSchema.safeParse({ ...base, items: [] }).error?.issues[0]?.message).toBe(
      'Escolha pelo menos um produto.',
    );
    expect(
      saleInputSchema.safeParse({
        ...base,
        items: [
          { productId: id, quantity: 1 },
          { productId: id, quantity: 2 },
        ],
      }).error?.issues[0]?.message,
    ).toBe('Produto repetido na venda.');
  });

  it('estoque baixo quando chega no mínimo', () => {
    expect(isLowStock({ stock: 2, minStock: 2, trackStock: true })).toBe(true);
    expect(isLowStock({ stock: 3, minStock: 2, trackStock: true })).toBe(false);
  });
});

describe('acerto do mês', () => {
  it('valida período e profissional', () => {
    expect(
      payoutInputSchema.safeParse({ professionalId: id, from: '2026-12-01', to: '2026-12-31', method: 'pix', date: '2026-12-31' })
        .success,
    ).toBe(true);
    expect(payoutInputSchema.safeParse({ professionalId: 'x', from: '2026-12-01', to: '2026-12-31', method: 'pix', date: '2026-12-31' }).success).toBe(false);
  });
});
