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
  /** Controlar estoque: baixa a cada venda, não deixa vender com estoque zerado e avisa no mínimo. */
  trackStock: z.boolean().optional(),
});
export type ProductInput = z.infer<typeof productInputSchema>;

export const productPatchSchema = z
  .object({
    name: productName.optional(),
    priceCents: price.optional(),
    minStock: minStock.optional(),
    active: z.boolean().optional(),
    trackStock: z.boolean().optional(),
    /** Quantidade contada agora (o sistema ajusta o estoque para ela). Obrigatória ao ligar o controle. */
    stockCount: z.number().int().min(0, 'Quantidade inválida.').max(9999).optional(),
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
  /** false = vende à vontade, sem baixar nem bloquear (a venda fica registrada do mesmo jeito). */
  trackStock: boolean;
}

/** Estoque baixo só existe para produto que controla estoque. */
export const isLowStock = (p: Pick<Product, 'stock' | 'minStock' | 'trackStock'>) => p.trackStock && p.stock <= p.minStock;

/** Quanto dá para vender agora: sem controle de estoque, sem limite (99 por venda). */
export const sellableQuantity = (p: Pick<Product, 'stock' | 'trackStock'>) => (p.trackStock ? Math.max(0, p.stock) : 99);
