import { emptyRates } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import { call, loginAs, makeTestApp, seedUser } from './helpers';

const DAY = '2026-12-08';

let app: FastifyInstance;
let db: Db;
let admin: string;
let julya: string;
let semCaixa: string;

beforeEach(async () => {
  ({ app, db } = await makeTestApp());
  await seedUser(db, { name: 'Loren', email: 'loren@browtique.test', role: 'admin' });
  await seedUser(db, { name: 'Julya', email: 'julya@browtique.test', screens: ['financeiro', 'agenda'] });
  await seedUser(db, { name: 'Raissa', email: 'raissa@browtique.test', screens: ['agenda'] });
  admin = await loginAs(app, 'loren@browtique.test');
  julya = await loginAs(app, 'julya@browtique.test');
  semCaixa = await loginAs(app, 'raissa@browtique.test');
});
afterEach(async () => {
  await app.close();
  await db.close();
});

function stoneRates() {
  const rates = emptyRates();
  rates.pix = 75;
  rates.debito.visa = 137;
  rates.credito.visa[0] = 315;
  rates.credito.visa[2] = 699;
  return rates;
}

const createMachine = (body: Record<string, unknown>) => call(app, 'POST', '/api/card-machines', admin, body);

describe('maquininhas', () => {
  it('a primeira cadastrada vira a principal e só existe uma principal', async () => {
    const stone = (await createMachine({ name: 'Stone', provider: 'stone', rates: stoneRates() })).json();
    expect(stone).toMatchObject({ name: 'Stone', isDefault: true, maxInstallments: 12, sameForAllBrands: true });
    const pag = (await createMachine({ name: 'PagBank', provider: 'pagbank', isDefault: true, rates: emptyRates() })).json();
    expect(pag.isDefault).toBe(true);

    const list = (await call(app, 'GET', '/api/card-machines', julya)).json();
    expect(list.map((m: { name: string; isDefault: boolean }) => [m.name, m.isDefault])).toEqual([
      ['PagBank', true],
      ['Stone', false],
    ]);

    await call(app, 'DELETE', `/api/card-machines/${pag.id}`, admin);
    const after = (await call(app, 'GET', '/api/card-machines', admin)).json();
    expect(after).toEqual([expect.objectContaining({ name: 'Stone', isDefault: true })]);
  });

  it('só a administradora cadastra; quem não tem o Caixa nem vê', async () => {
    expect((await call(app, 'POST', '/api/card-machines', julya, { name: 'X', provider: 'stone', rates: emptyRates() })).statusCode).toBe(403);
    expect((await call(app, 'GET', '/api/card-machines', semCaixa)).statusCode).toBe(403);
  });

  it('edita as taxas', async () => {
    const stone = (await createMachine({ name: 'Stone', provider: 'stone', rates: stoneRates() })).json();
    const rates = stoneRates();
    rates.debito.visa = 99;
    const res = await call(app, 'PUT', `/api/card-machines/${stone.id}`, admin, { ...stone, rates });
    expect(res.statusCode).toBe(200);
    expect(res.json().rates.debito.visa).toBe(99);
  });
});

describe('recebimento na maquininha', () => {
  it('guarda a taxa do momento, e o caixa mostra taxas e saldo líquido', async () => {
    const stone = (await createMachine({ name: 'Stone', provider: 'stone', rates: stoneRates() })).json();
    const pay = (body: Record<string, unknown>) =>
      call(app, 'POST', '/api/finance/payments', julya, { date: DAY, description: 'Design', ...body });

    const credito3x = await pay({ amountCents: 5200, method: 'credito', machineId: stone.id, cardBrand: 'visa', installments: 3 });
    expect(credito3x.statusCode).toBe(201);
    expect(credito3x.json()).toMatchObject({
      machine: { name: 'Stone' },
      cardBrand: 'visa',
      installments: 3,
      feeCents: 363,
      netCents: 4837,
    });
    const debito = (await pay({ amountCents: 5200, method: 'debito', machineId: stone.id, cardBrand: 'visa' })).json();
    expect(debito).toMatchObject({ installments: null, feeCents: 71 });
    const dinheiro = (await pay({ amountCents: 5000, method: 'dinheiro' })).json();
    expect(dinheiro).toMatchObject({ machine: null, feeCents: 0, netCents: 5000 });

    // Mudar a taxa depois não muda o que já foi recebido.
    const rates = stoneRates();
    rates.debito.visa = 0;
    await call(app, 'PUT', `/api/card-machines/${stone.id}`, admin, { ...stone, rates });

    const summary = (await call(app, 'GET', `/api/finance/summary?from=${DAY}&to=${DAY}`, julya)).json();
    expect(summary).toMatchObject({ incomeCents: 15400, feeCents: 434, balanceCents: 15400 - 434 });
  });

  it('não aceita dinheiro na maquininha nem parcela acima do limite', async () => {
    const stone = (await createMachine({ name: 'Stone', provider: 'stone', maxInstallments: 2, rates: stoneRates() })).json();
    const base = { date: DAY, description: 'Design', amountCents: 5000, machineId: stone.id };
    expect((await call(app, 'POST', '/api/finance/payments', julya, { ...base, method: 'dinheiro' })).statusCode).toBe(400);
    const res = await call(app, 'POST', '/api/finance/payments', julya, { ...base, method: 'credito', installments: 3 });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain('2x');
  });
});

describe('valor no cartão do serviço', () => {
  it('guarda, mostra no agendamento e pode voltar a ser o mesmo valor', async () => {
    const design = (
      await call(app, 'POST', '/api/services', admin, { name: 'Design', durationMin: 30, priceCents: 5000, cardPriceCents: 5200 })
    ).json();
    expect(design).toMatchObject({ priceCents: 5000, cardPriceCents: 5200 });
    const semDiferenca = (await call(app, 'PATCH', `/api/services/${design.id}`, admin, { cardPriceCents: null })).json();
    expect(semDiferenca.cardPriceCents).toBeNull();
    const soNome = (await call(app, 'PATCH', `/api/services/${design.id}`, admin, { cardPriceCents: 5200 })).json();
    expect((await call(app, 'PATCH', `/api/services/${design.id}`, admin, { name: 'Design de Sobrancelhas' })).json()).toMatchObject({
      cardPriceCents: soNome.cardPriceCents,
    });
  });
});
