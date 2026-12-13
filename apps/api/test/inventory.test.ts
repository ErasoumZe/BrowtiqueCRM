import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import { call, loginAs, makeTestApp, seedUser } from './helpers';

const DAY = '2026-12-08';

let app: FastifyInstance;
let db: Db;
let admin: string;
let julya: string;
let semEstoque: string;

beforeEach(async () => {
  ({ app, db } = await makeTestApp());
  await seedUser(db, { name: 'Loren', email: 'loren@browtique.test', role: 'admin' });
  await seedUser(db, { name: 'Julya', email: 'julya@browtique.test', screens: ['estoque', 'financeiro'] });
  await seedUser(db, { name: 'Raissa', email: 'raissa@browtique.test', screens: ['agenda'] });
  admin = await loginAs(app, 'loren@browtique.test');
  julya = await loginAs(app, 'julya@browtique.test');
  semEstoque = await loginAs(app, 'raissa@browtique.test');
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const product = (body: Record<string, unknown>) => call(app, 'POST', '/api/products', julya, body);
const products = () => call(app, 'GET', '/api/products', julya);
const sell = (body: Record<string, unknown>) =>
  call(app, 'POST', '/api/products/sales', julya, { method: 'pix', date: DAY, ...body });

describe('produtos', () => {
  it('cadastra com estoque inicial e lista com a quantidade', async () => {
    const res = await product({ name: 'Sérum de sobrancelha', priceCents: 8900, initialStock: 5 });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ name: 'Sérum de sobrancelha', priceCents: 8900, stock: 5, minStock: 2, active: true });
  });

  it('não repete nome', async () => {
    await product({ name: 'Sérum', priceCents: 100 });
    const res = await product({ name: 'sérum', priceCents: 100 });
    expect(res.statusCode).toBe(409);
    expect(res.json().message).toBe('Já existe um produto com este nome.');
  });

  it('entrada soma e ajuste não deixa o estoque negativo', async () => {
    const p = (await product({ name: 'Pomada', priceCents: 5000, initialStock: 1 })).json();
    await call(app, 'POST', `/api/products/${p.id}/stock`, julya, { kind: 'entrada', quantity: 10, note: 'Compra' });
    const neg = await call(app, 'POST', `/api/products/${p.id}/stock`, julya, { kind: 'ajuste', quantity: -20 });
    expect(neg.statusCode).toBe(409);
    expect(neg.json().message).toBe('O estoque não pode ficar negativo.');
    const adj = await call(app, 'POST', `/api/products/${p.id}/stock`, julya, { kind: 'ajuste', quantity: -1 });
    expect(adj.json().stock).toBe(10);
  });

  it('quem só tem a Agenda vê a lista (para pôr produto no horário), mas mexer no estoque exige a tela Estoque', async () => {
    expect((await call(app, 'GET', '/api/products', semEstoque)).statusCode).toBe(200);
    expect((await call(app, 'POST', '/api/products', semEstoque, { name: 'Pinça', priceCents: 2500 })).statusCode).toBe(403);
    const nada = await seedUser(db, { email: 'nada@browtique.test', screens: ['clientes'] });
    expect(nada).toBeTruthy();
    expect((await call(app, 'GET', '/api/products', await loginAs(app, 'nada@browtique.test'))).statusCode).toBe(403);
  });
});

describe('vendas', () => {
  it('baixa o estoque e entra no caixa como um recebimento', async () => {
    const serum = (await product({ name: 'Sérum', priceCents: 8900, initialStock: 3 })).json();
    const pomada = (await product({ name: 'Pomada', priceCents: 5000, initialStock: 2 })).json();
    const res = await sell({
      items: [
        { productId: serum.id, quantity: 2 },
        { productId: pomada.id, quantity: 1 },
      ],
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ amountCents: 22800, description: 'Venda: Sérum ×2, Pomada ×1', method: 'pix' });

    const stock = Object.fromEntries((await products()).json().map((p: { name: string; stock: number }) => [p.name, p.stock]));
    expect(stock).toEqual({ Pomada: 1, Sérum: 1 });
    const caixa = (await call(app, 'GET', `/api/finance/summary?from=${DAY}&to=${DAY}`, julya)).json();
    expect(caixa.incomeCents).toBe(22800);
  });

  it('recusa venda sem estoque suficiente e não grava nada', async () => {
    const serum = (await product({ name: 'Sérum', priceCents: 8900, initialStock: 1 })).json();
    const res = await sell({ items: [{ productId: serum.id, quantity: 2 }] });
    expect(res.statusCode).toBe(409);
    expect(res.json().message).toBe('Estoque insuficiente de Sérum (restam 1).');
    expect((await products()).json()[0].stock).toBe(1);
  });

  it('excluir a venda no caixa devolve os produtos ao estoque', async () => {
    const serum = (await product({ name: 'Sérum', priceCents: 8900, initialStock: 3 })).json();
    const sale = (await sell({ items: [{ productId: serum.id, quantity: 2 }] })).json();
    await call(app, 'DELETE', `/api/finance/payments/${sale.id}`, admin);
    expect((await products()).json()[0].stock).toBe(3);
  });

  it('produto desativado não vende', async () => {
    const serum = (await product({ name: 'Sérum', priceCents: 8900, initialStock: 3 })).json();
    await call(app, 'PATCH', `/api/products/${serum.id}`, julya, { active: false });
    const res = await sell({ items: [{ productId: serum.id, quantity: 1 }] });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toBe('O produto Sérum está desativado.');
  });
});
