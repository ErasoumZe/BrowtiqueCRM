import { productInputSchema, productPatchSchema, saleInputSchema, stockMoveSchema } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../context';
import { requireAnyScreen, requireScreen } from '../auth/guards';
import { listProducts } from './inventory.repo';
import { createProduct, editProduct, moveStock, sellProducts } from './inventory.service';

const idParams = z.object({ id: z.uuid('Produto inválido.') });

export function registerInventoryRoutes(app: FastifyInstance, { db }: Ctx): void {
  app.get('/api/products', async (req) => {
    // Quem marca horário vê a lista para pôr produtos no atendimento (mexer no estoque continua só no Estoque).
    requireAnyScreen(req, ['estoque', 'agenda']);
    return listProducts(db);
  });

  app.post('/api/products', async (req, reply) => {
    const user = requireScreen(req, 'estoque');
    return reply.status(201).send(await createProduct(db, user.id, productInputSchema.parse(req.body)));
  });

  app.patch('/api/products/:id', async (req) => {
    const user = requireScreen(req, 'estoque');
    return editProduct(db, user.id, idParams.parse(req.params).id, productPatchSchema.parse(req.body));
  });

  app.post('/api/products/:id/stock', async (req) => {
    const user = requireScreen(req, 'estoque');
    return moveStock(db, user.id, idParams.parse(req.params).id, stockMoveSchema.parse(req.body));
  });

  app.post('/api/products/sales', async (req, reply) => {
    const user = requireScreen(req, 'estoque');
    return reply.status(201).send(await sellProducts(db, user.id, saleInputSchema.parse(req.body)));
  });
}
