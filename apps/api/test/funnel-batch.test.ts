import type { Funnel } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import { call, loginAs, makeTestApp, seedUser } from './helpers';

let app: FastifyInstance;
let db: Db;
let julya: string;
let main: Funnel;
let other: Funnel;

beforeEach(async () => {
  ({ app, db } = await makeTestApp());
  await seedUser(db, { name: 'Julya', email: 'julya@browtique.test', screens: ['funil'] });
  julya = await loginAs(app, 'julya@browtique.test');
  main = ((await call(app, 'GET', '/api/funnels', julya)).json() as Funnel[])[0]!;
  other = (await call(app, 'POST', '/api/funnels', julya, { name: 'Pós-venda' })).json() as Funnel;
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const deal = (phone: string) => call(app, 'POST', `/api/funnels/${main.id}/deals`, julya, { phone }).then((r) => r.json().id as string);
const boardOf = (f: Funnel) => call(app, 'GET', `/api/funnels/${f.id}/board`, julya).then((r) => r.json());

describe('funil: lote, copiar, limpar e ocultar', () => {
  it('move, copia para outro funil (sem duplicar) e exclui vários', async () => {
    const a = await deal('32991110001');
    const b = await deal('32991110002');
    const s2 = main.stages[1]!;
    expect((await call(app, 'POST', '/api/deals/batch', julya, { action: 'mover', ids: [a, b], stageId: s2.id })).json()).toEqual({ done: 2, skipped: 0 });
    expect((await boardOf(main)).deals.every((d: { stageId: string }) => d.stageId === s2.id)).toBe(true);

    const target = other.stages[0]!;
    expect((await call(app, 'POST', '/api/deals/batch', julya, { action: 'copiar', ids: [a, b], stageId: target.id })).json()).toEqual({ done: 2, skipped: 0 });
    expect((await call(app, 'POST', '/api/deals/batch', julya, { action: 'copiar', ids: [a], stageId: target.id })).json()).toEqual({ done: 0, skipped: 1 });
    expect((await boardOf(other)).deals).toHaveLength(2);
    expect((await boardOf(main)).deals).toHaveLength(2); // copiar não tira do funil de origem

    expect((await call(app, 'POST', '/api/deals/batch', julya, { action: 'mover', ids: [a], stageId: target.id })).json()).toEqual({ done: 0, skipped: 1 });
    expect((await call(app, 'POST', '/api/deals/batch', julya, { action: 'excluir', ids: [a, b] })).json()).toEqual({ done: 2, skipped: 0 });
    expect((await boardOf(main)).deals).toHaveLength(0);
  });

  it('limpar etapa move ou exclui todos; etapa pode ficar oculta', async () => {
    await deal('32991110001');
    await deal('32991110002');
    const [s1, s2] = main.stages;
    expect((await call(app, 'POST', `/api/funnel-stages/${s1!.id}/clear`, julya, { moveTo: s2!.id })).json()).toEqual({ count: 2 });
    expect((await call(app, 'POST', `/api/funnel-stages/${s2!.id}/clear`, julya, {})).json()).toEqual({ count: 2 });
    expect((await boardOf(main)).deals).toHaveLength(0);

    const updated = (await call(app, 'PUT', `/api/funnel-stages/${s2!.id}`, julya, { name: s2!.name, color: s2!.color, kind: s2!.kind, hidden: true })).json() as Funnel;
    expect(updated.stages.find((s) => s.id === s2!.id)!.hidden).toBe(true);
  });
});
