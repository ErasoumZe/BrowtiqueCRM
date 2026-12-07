import { z } from 'zod';
import { PAYMENT_METHODS } from './finance';

const dateField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida.');
const productName = z.string().trim().min(2, 'Informe o nome do produto.').max(80, 'Nome muito longo.');
const price = z.number().int().min(0, 'Preço inválido.').max(10_000_000, 'Preço alto demais.');
const minStock = z.number().int().min(0, 'Mínimo inválido.').max(9999);

export const productInputSchema = z.object({
  name: productName,
  priceCents: price,
  initialStock: z.number().int().min(0, 'Estoque inicial inválido.').max(9999).optional(),
  minStock: minStock.optional(),
});
export type ProductInput = z.infer<typeof productInputSchema>;

export const productPatchSchema = z
  .object({
    name: productName.optional(),
    priceCents: price.optional(),
    minStock: minStock.optional(),
    active: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Nada para alterar.');
export type ProductPatch = z.infer<typeof productPatchSchema>;

/** Entrada (compra/reposição, quantidade positiva) ou ajuste de contagem (positivo ou negativo). */
export const stockMoveSchema = z
  .object({
    kind: z.enum(['entrada', 'ajuste']),
    quantity: z.number().int().min(-9999).max(9999).refine((q) => q !== 0, 'Informe a quantidade.'),
    note: z.string().trim().max(120).optional(),
  })
  .refine((v) => v.kind !== 'entrada' || v.quantity > 0, 'A entrada precisa ser positiva.');
export type StockMoveInput = z.infer<typeof stockMoveSchema>;

export const saleInputSchema = z.object({
  items: z
    .array(z.object({ productId: z.uuid('Produto inválido.'), quantity: z.number().int().min(1).max(99) }))
    .min(1, 'Escolha pelo menos um produto.')
    .max(20)
    .refine((items) => new Set(items.map((i) => i.productId)).size === items.length, 'Produto repetido na venda.'),
  method: z.enum(PAYMENT_METHODS, 'Escolha a forma de pagamento.'),
  date: dateField,
  clientId: z.uuid('Cliente inválida.').optional(),
});
export type SaleInput = z.infer<typeof saleInputSchema>;

export interface Product {
  id: string;
  name: string;
  priceCents: number;
  /** Soma de todas as entradas e saídas. */
  stock: number;
  minStock: number;
  active: boolean;
}

export const isLowStock = (p: Pick<Product, 'stock' | 'minStock'>) => p.stock <= p.minStock;
