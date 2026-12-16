import type { Product, ProductPatch } from '@browtique/shared';
import type { Db } from '../../db/db';

interface ProductRow {
  id: string;
  name: string;
  price_cents: number;
  min_stock: number;
  active: boolean;
  track_stock: boolean;
  stock: number;
}

const PRODUCT_SELECT = `
  SELECT p.id, p.name, p.price_cents, p.min_stock, p.active, p.track_stock,
         COALESCE((SELECT sum(m.quantity) FROM stock_movements m WHERE m.product_id = p.id), 0)::int AS stock
    FROM products p`;

const toProduct = (r: ProductRow): Product => ({
  id: r.id,
  name: r.name,
  priceCents: r.price_cents,
  stock: r.stock,
  minStock: r.min_stock,
  active: r.active,
  trackStock: r.track_stock,
});

export async function listProducts(db: Db): Promise<Product[]> {
  const { rows } = await db.query<ProductRow>(`${PRODUCT_SELECT} ORDER BY lower(p.name)`);
  return rows.map(toProduct);
}

export async function findProduct(db: Db, id: string): Promise<Product | null> {
  const { rows } = await db.query<ProductRow>(`${PRODUCT_SELECT} WHERE p.id = $1`, [id]);
  return rows[0] ? toProduct(rows[0]) : null;
}

/** Trava a linha do produto até o fim da transação (vendas simultâneas não passam do estoque). */
export async function lockProduct(db: Db, id: string): Promise<void> {
  await db.query('SELECT id FROM products WHERE id = $1 FOR UPDATE', [id]);
}

export async function nameTaken(db: Db, name: string, exceptId: string | null): Promise<boolean> {
  const { rows } = await db.query(
    'SELECT 1 FROM products WHERE lower(name) = lower($1) AND ($2::uuid IS NULL OR id <> $2::uuid)',
    [name, exceptId],
  );
  return rows.length > 0;
}

export async function insertProduct(db: Db, data: { name: string; priceCents: number; minStock: number; trackStock: boolean }): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    'INSERT INTO products (name, price_cents, min_stock, track_stock) VALUES ($1, $2, $3, $4) RETURNING id',
    [data.name, data.priceCents, data.minStock, data.trackStock],
  );
  return rows[0]!.id;
}

export async function updateProduct(db: Db, id: string, p: ProductPatch): Promise<boolean> {
  const { rows } = await db.query(
    `UPDATE products SET
        name = COALESCE($2::text, name),
        price_cents = COALESCE($3::int, price_cents),
        min_stock = COALESCE($4::int, min_stock),
        active = COALESCE($5::boolean, active),
        track_stock = COALESCE($6::boolean, track_stock)
      WHERE id = $1 RETURNING id`,
    [id, p.name ?? null, p.priceCents ?? null, p.minStock ?? null, p.active ?? null, p.trackStock ?? null],
  );
  return rows.length > 0;
}

export async function insertMovement(
  db: Db,
  data: {
    productId: string;
    quantity: number;
    kind: 'entrada' | 'venda' | 'ajuste';
    note?: string;
    paymentId?: string;
    createdBy: string;
  },
): Promise<void> {
  await db.query(
    `INSERT INTO stock_movements (product_id, quantity, kind, note, payment_id, created_by)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [data.productId, data.quantity, data.kind, data.note ?? '', data.paymentId ?? null, data.createdBy],
  );
}
