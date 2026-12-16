import type {
  Payment,
  Product,
  ProductInput,
  ProductPatch,
  SaleInput,
  StockMoveInput,
} from '@browtique/shared';
import type { Db } from '../../db/db';
import { AppError, notFound } from '../../http/errors';
import { writeAudit } from '../audit/audit.repo';
import { notify } from '../notifications/notifications.service';
import { insertPayment } from '../finance/finance.repo';
import {
  findProduct,
  insertMovement,
  insertProduct,
  lockProduct,
  nameTaken,
  updateProduct,
} from './inventory.repo';

const productNotFound = () => new AppError(404, 'not_found', 'Produto não encontrado.');

export async function createProduct(db: Db, actorId: string, input: ProductInput): Promise<Product> {
  return db.transaction(async (tx) => {
    if (await nameTaken(tx, input.name, null)) {
      throw new AppError(409, 'name_taken', 'Já existe um produto com este nome.');
    }
    const trackStock = input.trackStock ?? false;
    const id = await insertProduct(tx, {
      name: input.name,
      priceCents: input.priceCents,
      minStock: input.minStock ?? 2,
      trackStock,
    });
    if (trackStock && input.initialStock) {
      await insertMovement(tx, { productId: id, quantity: input.initialStock, kind: 'entrada', note: 'Estoque inicial', createdBy: actorId });
    }
    await writeAudit(tx, { actorUserId: actorId, action: 'product.created', target: id });
    return (await findProduct(tx, id))!;
  });
}

export async function editProduct(db: Db, actorId: string, id: string, patch: ProductPatch): Promise<Product> {
  return db.transaction(async (tx) => {
    if (patch.name && (await nameTaken(tx, patch.name, id))) {
      throw new AppError(409, 'name_taken', 'Já existe um produto com este nome.');
    }
    await lockProduct(tx, id);
    const current = await findProduct(tx, id);
    if (!current) throw productNotFound();
    const willTrack = patch.trackStock ?? current.trackStock;
    if (willTrack && !current.trackStock && patch.stockCount === undefined) {
      throw new AppError(400, 'validation', 'Informe quantas unidades tem em estoque agora.');
    }
    await updateProduct(tx, id, patch);
    // A contagem informada vira o estoque (as vendas feitas sem controle não pesam).
    if (willTrack && patch.stockCount !== undefined && patch.stockCount !== current.stock) {
      await insertMovement(tx, { productId: id, quantity: patch.stockCount - current.stock, kind: 'ajuste', note: 'Contagem', createdBy: actorId });
    }
    await writeAudit(tx, { actorUserId: actorId, action: 'product.updated', target: id, details: patch });
    return (await findProduct(tx, id))!;
  });
}

export async function moveStock(db: Db, actorId: string, id: string, input: StockMoveInput): Promise<Product> {
  const moved = await db.transaction(async (tx) => {
    await lockProduct(tx, id);
    const product = await findProduct(tx, id);
    if (!product) throw productNotFound();
    if (!product.trackStock) {
      throw new AppError(400, 'validation', 'Este produto está sem controle de estoque. Ligue "Controlar estoque" no cadastro dele.');
    }
    if (product.stock + input.quantity < 0) {
      throw new AppError(409, 'negative_stock', 'O estoque não pode ficar negativo.');
    }
    await insertMovement(tx, { productId: id, quantity: input.quantity, kind: input.kind, note: input.note, createdBy: actorId });
    await writeAudit(tx, {
      actorUserId: actorId,
      action: 'product.stock_moved',
      target: id,
      details: { kind: input.kind, quantity: input.quantity },
    });
    return (await findProduct(tx, id))!;
  });
  await checkLowStock(db, [id]);
  return moved;
}

/**
 * Venda de produtos: lança o recebimento no caixa e registra a saída de cada produto (é o dado de venda).
 * Só confere o estoque dos produtos que controlam estoque; os outros vendem à vontade.
 */
export async function sellProducts(db: Db, actorId: string, input: SaleInput): Promise<Payment> {
  const sold = await db.transaction(async (tx) => {
    const lines: { product: Product; quantity: number }[] = [];
    for (const item of input.items) {
      await lockProduct(tx, item.productId);
      const product = await findProduct(tx, item.productId);
      if (!product) throw productNotFound();
      if (!product.active) throw new AppError(400, 'validation', `O produto ${product.name} está desativado.`);
      if (product.trackStock && product.stock < item.quantity) {
        throw new AppError(409, 'insufficient_stock', `Estoque insuficiente de ${product.name} (restam ${product.stock}).`);
      }
      lines.push({ product, quantity: item.quantity });
    }
    if (input.clientId) {
      const { rows } = await tx.query('SELECT 1 FROM clients WHERE id = $1', [input.clientId]);
      if (rows.length === 0) throw notFound('Cliente');
    }
    const payment = await insertPayment(tx, {
      date: input.date,
      amountCents: lines.reduce((sum, l) => sum + l.product.priceCents * l.quantity, 0),
      method: input.method,
      description: `Venda: ${lines.map((l) => `${l.product.name} ×${l.quantity}`).join(', ')}`,
      clientId: input.clientId ?? null,
      appointmentId: null,
      professionalId: null,
      commissionPct: null,
      createdBy: actorId,
    });
    for (const l of lines) {
      await insertMovement(tx, {
        productId: l.product.id,
        quantity: -l.quantity,
        kind: 'venda',
        paymentId: payment.id,
        createdBy: actorId,
      });
    }
    await writeAudit(tx, {
      actorUserId: actorId,
      action: 'product.sold',
      target: payment.id,
      details: { items: input.items, amountCents: payment.amountCents },
    });
    return payment;
  });
  await checkLowStock(db, input.items.map((i) => i.productId));
  return sold;
}

/** Produto que controla estoque e chegou no mínimo (ou zerou): avisa a administradora, uma vez por dia e por nível. */
export async function checkLowStock(db: Db, productIds: string[]): Promise<void> {
  const day = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  for (const id of productIds) {
    const p = await findProduct(db, id);
    if (!p || !p.trackStock || !p.active || p.stock > p.minStock) continue;
    const zero = p.stock <= 0;
    await notify(db, {
      kind: 'estoque',
      title: zero ? 'Produto zerado' : 'Estoque baixo',
      body: zero ? `${p.name} acabou: não dá para vender até repor.` : `${p.name}: restam ${p.stock} (mínimo ${p.minStock}). Hora de pedir mais.`,
      link: '/estoque',
      dedupeKey: `estoque:${id}:${zero ? 'zero' : 'baixo'}:${day}`,
    }, { admins: true });
  }
}
