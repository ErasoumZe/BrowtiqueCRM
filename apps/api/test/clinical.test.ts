import { DEFAULT_QUESTIONS, type Answer } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import type { Storage } from '../src/storage/storage';
import { call, loginAs, makeTestApp, multipartBody, seedUser } from './helpers';

let app: FastifyInstance;
let db: Db;
let storage: Storage;
let admin: string;
let julya: string;
let raissa: string;
let anaId: string;

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);

beforeEach(async () => {
  ({ app, db, storage } = await makeTestApp());
  await seedUser(db, { name: 'Loren', email: 'loren@browtique.test', role: 'admin' });
  await seedUser(db, { name: 'Julya', email: 'julya@browtique.test', screens: ['ficha_clinica', 'clientes'] });
  await seedUser(db, { name: 'Raissa', email: 'raissa@browtique.test', screens: ['clientes', 'agenda'] });
  admin = await loginAs(app, 'loren@browtique.test');
  julya = await loginAs(app, 'julya@browtique.test');
  raissa = await loginAs(app, 'raissa@browtique.test');
  anaId = (await call(app, 'POST', '/api/clients', admin, { name: 'Ana', phone: '32991181088', birthDate: '1990-05-10' })).json().id;
});
afterEach(async () => {
  await app.close();
  await db.close();
});

/** Todas as perguntas respondidas: só alergia com "sim", e a cliente confirma. */
const fullAnswers = (): Answer[] =>
  DEFAULT_QUESTIONS.flatMap((q): Answer[] => {
    if (q.type === 'confirmacao') return [{ questionId: q.id, confirmed: true }];
    if (q.type !== 'sim_nao') return [];
    return q.id === 'alergia'
      ? [{ questionId: q.id, yes: true, details: 'Lidocaína' }]
      : [{ questionId: q.id, yes: false }];
  });

const record = (cookie: string) => call(app, 'GET', `/api/clients/${anaId}/clinical`, cookie);

function upload(cookie: string, fields: Record<string, string>, file = { name: 'foto.jpg', type: 'image/jpeg', data: JPEG }) {
  const body = multipartBody(fields, file);
  return app.inject({
    method: 'POST',
    url: `/api/clients/${anaId}/photos`,
    headers: { cookie, ...body.headers },
    payload: body.payload,
  });
}

describe('modelo de anamnese', () => {
  it('começa na versão 1 com as perguntas padrão', async () => {
    const res = await call(app, 'GET', '/api/anamnesis/template', julya);
    expect(res.json()).toMatchObject({ version: 1, questions: DEFAULT_QUESTIONS });
  });

  it('só a admin edita, e cada edição vira uma versão nova', async () => {
    const questions = [...DEFAULT_QUESTIONS.slice(0, 2), DEFAULT_QUESTIONS.at(-1)];
    expect((await call(app, 'PUT', '/api/anamnesis/template', julya, { questions })).statusCode).toBe(403);
    const res = await call(app, 'PUT', '/api/anamnesis/template', admin, { questions });
    expect(res.json()).toMatchObject({ version: 2, questions });
  });
});

describe('anamnese', () => {
  it('grava, mostra na ficha e mantém as perguntas da versão usada', async () => {
    const created = await call(app, 'POST', `/api/clients/${anaId}/anamneses`, julya, {
      templateVersion: 1,
      answers: fullAnswers(),
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ templateVersion: 1, filledBy: 'Julya' });
    expect(created.json().answers[0]).toEqual({ questionId: 'alergia', yes: true, details: 'Lidocaína' });

    await call(app, 'PUT', '/api/anamnesis/template', admin, { questions: DEFAULT_QUESTIONS.slice(5) });
    const ficha = (await record(julya)).json();
    expect(ficha.anamneses).toHaveLength(1);
    expect(ficha.anamneses[0].questions).toHaveLength(8);
  });

  it('recusa respostas incompletas ou sem confirmação', async () => {
    const semConfirmar = fullAnswers().filter((a) => a.questionId !== 'confirmacao');
    const res = await call(app, 'POST', `/api/clients/${anaId}/anamneses`, julya, {
      templateVersion: 1,
      answers: semConfirmar,
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toBe('A cliente precisa confirmar as respostas.');

    const semGestante = fullAnswers().filter((a) => a.questionId !== 'gestante');
    const res2 = await call(app, 'POST', `/api/clients/${anaId}/anamneses`, julya, {
      templateVersion: 1,
      answers: semGestante,
    });
    expect(res2.json().message).toBe('Responda: Está grávida ou amamentando?');
  });

  it('recusa versão de modelo inexistente', async () => {
    const res = await call(app, 'POST', `/api/clients/${anaId}/anamneses`, julya, {
      templateVersion: 9,
      answers: fullAnswers(),
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toBe('Este questionário não existe mais. Recarregue a página.');
  });

  it('não existe rota para alterar uma anamnese', async () => {
    const created = (
      await call(app, 'POST', `/api/clients/${anaId}/anamneses`, julya, { templateVersion: 1, answers: fullAnswers() })
    ).json();
    const res = await call(app, 'PATCH', `/api/anamneses/${created.id}`, julya, { answers: [] });
    expect(res.statusCode).toBe(404);
  });
});

describe('acesso à ficha', () => {
  it('quem tem só a ficha clínica consegue buscar a cliente', async () => {
    await seedUser(db, { email: 'so-ficha@browtique.test', screens: ['ficha_clinica'] });
    const soFicha = await loginAs(app, 'so-ficha@browtique.test');
    const res = await call(app, 'GET', '/api/clients?q=ana', soFicha);
    expect(res.json().items.map((c: { name: string }) => c.name)).toEqual(['Ana']);
  });

  it('exige a permissão Ficha clínica e registra quem abriu', async () => {
    expect((await record(raissa)).statusCode).toBe(403);
    expect((await record(julya)).statusCode).toBe(200);
    const { rows } = await db.query<{ action: string; target: string }>(
      `SELECT action, target FROM audit_log WHERE action = 'clinical.viewed'`,
    );
    expect(rows).toEqual([{ action: 'clinical.viewed', target: anaId }]);
  });
});

describe('autorização de imagem', () => {
  it('marca com data e desmarca', async () => {
    const on = await call(app, 'PUT', `/api/clients/${anaId}/image-consent`, julya, { consent: true });
    expect(on.json().imageConsent).toBe(true);
    expect(on.json().imageConsentAt).toEqual(expect.any(String));
    const off = await call(app, 'PUT', `/api/clients/${anaId}/image-consent`, julya, { consent: false });
    expect(off.json()).toMatchObject({ imageConsent: false, imageConsentAt: null });
  });
});

describe('fotos', () => {
  it('envia, lista e entrega só para quem tem permissão', async () => {
    const res = await upload(julya, { kind: 'antes' });
    expect(res.statusCode).toBe(201);
    const photo = res.json();
    expect(photo).toMatchObject({ kind: 'antes', appointment: null, url: `/api/photos/${photo.id}` });

    const img = await call(app, 'GET', photo.url, julya);
    expect(img.statusCode).toBe(200);
    expect(img.headers['content-type']).toBe('image/jpeg');
    expect(img.rawPayload.equals(JPEG)).toBe(true);
    expect((await call(app, 'GET', photo.url, raissa)).statusCode).toBe(403);
    expect((await call(app, 'GET', photo.url)).statusCode).toBe(401);
    expect((await record(julya)).json().photos).toHaveLength(1);
  });

  it('confere o tipo real do arquivo', async () => {
    const res = await upload(julya, { kind: 'antes' }, { name: 'foto.jpg', type: 'image/jpeg', data: Buffer.from('não sou foto') });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ code: 'invalid_image', message: 'Envie uma foto JPG, PNG ou WebP.' });
  });

  it('recusa foto acima de 10 MB', async () => {
    const big = Buffer.concat([JPEG, Buffer.alloc(10 * 1024 * 1024)]);
    const res = await upload(julya, { kind: 'antes' }, { name: 'grande.jpg', type: 'image/jpeg', data: big });
    expect(res.statusCode).toBe(413);
    expect(res.json().code).toBe('file_too_large');
  });

  it('valida o tipo antes/depois e o atendimento', async () => {
    expect((await upload(julya, { kind: 'durante' })).statusCode).toBe(400);
    const res = await upload(julya, { kind: 'depois', appointmentId: '3f1c2a4e-8b6d-4c2a-9f1e-2b3c4d5e6f70' });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toBe('Atendimento não encontrado para esta cliente.');
  });

  it('apaga a foto do banco e do armazenamento', async () => {
    const photo = (await upload(julya, { kind: 'depois' })).json();
    const { rows } = await db.query<{ storage_key: string }>('SELECT storage_key FROM client_photos');
    const key = rows[0]!.storage_key;
    expect(await storage.get(key)).not.toBeNull();
    expect((await call(app, 'DELETE', photo.url, julya)).statusCode).toBe(200);
    expect((await call(app, 'GET', photo.url, julya)).statusCode).toBe(404);
    expect(await storage.get(key)).toBeNull();
  });
});

describe('LGPD', () => {
  it('remover os dados da cliente apaga anamneses, fotos e autorização', async () => {
    await call(app, 'POST', `/api/clients/${anaId}/anamneses`, julya, { templateVersion: 1, answers: fullAnswers() });
    await upload(julya, { kind: 'antes' });
    await call(app, 'PUT', `/api/clients/${anaId}/image-consent`, julya, { consent: true });
    const { rows } = await db.query<{ storage_key: string }>('SELECT storage_key FROM client_photos');

    expect((await call(app, 'POST', `/api/clients/${anaId}/anonymize`, admin, {})).statusCode).toBe(200);

    const ficha = (await record(julya)).json();
    expect(ficha).toMatchObject({ imageConsent: false, anamneses: [], photos: [] });
    expect(await storage.get(rows[0]!.storage_key)).toBeNull();
  });
});
