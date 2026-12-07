import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import { loginAs, makeTestApp, seedUser } from './helpers';

let app: FastifyInstance;
let db: Db;
let admin: string;
let julya: string;
let raissa: string;

beforeEach(async () => {
  ({ app, db } = await makeTestApp());
  await seedUser(db, { email: 'loren@browtique.test', role: 'admin' });
  await seedUser(db, { email: 'julya@browtique.test', screens: ['clientes'] });
  await seedUser(db, { email: 'raissa@browtique.test', screens: ['servicos_horarios'] });
  await seedUser(db, { email: 'yara@browtique.test', screens: ['agenda'] });
  admin = await loginAs(app, 'loren@browtique.test');
  julya = await loginAs(app, 'julya@browtique.test');
  raissa = await loginAs(app, 'raissa@browtique.test');
});
afterEach(async () => {
  await app.close();
  await db.close();
});

/** Cadastra com uma data de nascimento padrão, que cada teste pode sobrescrever. */
const create = (cookie: string, payload: Record<string, unknown>) =>
  app.inject({
    method: 'POST',
    url: '/api/clients',
    headers: { cookie },
    payload: { birthDate: '1990-05-10', ...payload },
  });
const list = (cookie: string, query = '') =>
  app.inject({ method: 'GET', url: `/api/clients${query}`, headers: { cookie } });

describe('acesso', () => {
  it('exige a tela clientes', async () => {
    expect((await list(raissa)).statusCode).toBe(403);
    expect((await create(raissa, { name: 'Ana', phone: '32991181088' })).statusCode).toBe(403);
    expect((await list(julya)).statusCode).toBe(200);
  });

  it('quem tem só a agenda busca clientes para marcar, mas não cadastra pela tela de clientes', async () => {
    const yara = await loginAs(app, 'yara@browtique.test');
    expect((await list(yara)).statusCode).toBe(200);
    expect((await create(yara, { name: 'Ana', phone: '32991181088' })).statusCode).toBe(403);
  });
});

describe('cadastro', () => {
  it('cria com telefone normalizado e CPF só com dígitos', async () => {
    const res = await create(julya, {
      name: 'Ana Souza',
      phone: '(32) 99118-1088',
      cpf: '529.982.247-25',
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      name: 'Ana Souza',
      phone: '+5532991181088',
      birthDate: '1990-05-10',
      cpf: '52998224725',
      anonymized: false,
    });
  });

  it('exige a data de nascimento', async () => {
    const res = await create(julya, { name: 'Ana', phone: '32991181088', birthDate: undefined });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toBe('Informe a data de nascimento.');
  });

  it('recusa telefone repetido, mesmo escrito diferente', async () => {
    await create(julya, { name: 'Ana', phone: '32991181088' });
    const res = await create(julya, { name: 'Outra', phone: '+55 (32) 99118-1088' });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({
      code: 'phone_taken',
      message: 'Já existe uma cliente com este telefone.',
    });
  });

  it('recusa CPF repetido e CPF inválido', async () => {
    await create(julya, { name: 'Ana', phone: '32991181088', cpf: '52998224725' });
    const dup = await create(julya, { name: 'Bia', phone: '32988887777', cpf: '529.982.247-25' });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().code).toBe('cpf_taken');
    const bad = await create(julya, { name: 'Bia', phone: '32988887777', cpf: '123' });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().message).toBe('CPF inválido.');
  });

  it('grava auditoria', async () => {
    await create(julya, { name: 'Ana', phone: '32991181088' });
    const { rows } = await db.query<{ action: string }>('SELECT action FROM audit_log');
    expect(rows.map((r) => r.action)).toEqual(['client.created']);
  });
});

describe('busca', () => {
  beforeEach(async () => {
    await create(julya, { name: 'José Antônio', phone: '32991181088' });
    await create(julya, { name: 'Maria Silva', phone: '32988887777' });
    await create(julya, { name: 'ana paula', phone: '32977776666' });
  });

  it('lista por nome em ordem alfabética', async () => {
    const res = await list(julya);
    expect(res.json().total).toBe(3);
    expect(res.json().items.map((c: { name: string }) => c.name)).toEqual([
      'ana paula',
      'José Antônio',
      'Maria Silva',
    ]);
  });

  it('acha sem acento e sem diferenciar maiúsculas', async () => {
    const res = await list(julya, '?q=JOSE');
    expect(res.json().items.map((c: { name: string }) => c.name)).toEqual(['José Antônio']);
  });

  it('acha por parte do telefone', async () => {
    const res = await list(julya, '?q=8888-7');
    expect(res.json().items.map((c: { name: string }) => c.name)).toEqual(['Maria Silva']);
  });

  it('pagina de 50 em 50', async () => {
    for (let i = 0; i < 52; i++) {
      await create(julya, { name: `Cliente ${String(i).padStart(2, '0')}`, phone: `3291${String(i).padStart(7, '0')}` });
    }
    const page2 = await list(julya, '?offset=50');
    expect(page2.json().total).toBe(55);
    expect(page2.json().items).toHaveLength(5);
  });

  it('aponta nomes parecidos', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/clients/similar?name=${encodeURIComponent('maria  da SILVA')}`,
      headers: { cookie: julya },
    });
    expect(res.json().map((c: { name: string }) => c.name)).toEqual(['Maria Silva']);
  });
});

describe('edição e LGPD', () => {
  it('edita e respeita telefone único', async () => {
    const ana = (await create(julya, { name: 'Ana', phone: '32991181088' })).json();
    await create(julya, { name: 'Bia', phone: '32988887777' });
    const ok = await app.inject({
      method: 'PATCH',
      url: `/api/clients/${ana.id}`,
      headers: { cookie: julya },
      payload: { name: 'Ana Souza' },
    });
    expect(ok.json().name).toBe('Ana Souza');
    const dup = await app.inject({
      method: 'PATCH',
      url: `/api/clients/${ana.id}`,
      headers: { cookie: julya },
      payload: { phone: '32988887777' },
    });
    expect(dup.statusCode).toBe(409);
  });

  it('anonimizar é só para admin e apaga os dados pessoais', async () => {
    const ana = (
      await create(julya, { name: 'Ana', phone: '32991181088', cpf: '52998224725' })
    ).json();
    const url = `/api/clients/${ana.id}/anonymize`;
    expect(
      (await app.inject({ method: 'POST', url, headers: { cookie: julya }, payload: {} })).statusCode,
    ).toBe(403);
    const res = await app.inject({ method: 'POST', url, headers: { cookie: admin }, payload: {} });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      name: 'Cliente removida',
      cpf: null,
      birthDate: null,
      anonymized: true,
    });
    expect(res.json().phone).not.toContain('991181088');
    expect((await list(julya)).json().total).toBe(0);
    // O telefone volta a ficar livre para um novo cadastro.
    expect((await create(julya, { name: 'Ana', phone: '32991181088' })).statusCode).toBe(201);
  });

  it('404 para cliente inexistente', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/clients/3f1c2a4e-8b6d-4c2a-9f1e-2b3c4d5e6f70',
      headers: { cookie: julya },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().message).toBe('Cliente não encontrada.');
  });
});
