import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import type { createSimulatorProvider } from '../src/modules/whatsapp/provider';
import { call, loginAs, makeTestApp, multipartBody, seedUser } from './helpers';

let app: FastifyInstance;
let db: Db;
let sim: ReturnType<typeof createSimulatorProvider>;
let julya: string;
let semWhats: string;

// PNG de 1x1 pixel.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

beforeEach(async () => {
  const made = await makeTestApp();
  ({ app, db } = made);
  sim = made.whatsapp;
  await seedUser(db, { name: 'Julya Lima', email: 'julya@browtique.test', screens: ['whatsapp', 'clientes'] });
  await seedUser(db, { name: 'Raissa', email: 'raissa@browtique.test', screens: ['agenda'] });
  julya = await loginAs(app, 'julya@browtique.test');
  semWhats = await loginAs(app, 'raissa@browtique.test');
});
afterEach(async () => {
  await app.close();
  await db.close();
});

async function upload(url: string, file: { name: string; type: string; data: Buffer }, fields: Record<string, string> = {}) {
  const { payload, headers } = multipartBody(fields, file);
  return app.inject({ method: 'POST', url, payload, headers: { ...headers, cookie: julya } });
}

async function conversation(name = 'Ana do Insta') {
  await app.inject({
    method: 'POST',
    url: '/api/whatsapp/webhook/segredo-de-teste',
    payload: [{ kind: 'message', phone: '5532991181088', contactName: name, providerMessageId: `IN-${Math.random()}`, text: 'Oi' }],
  });
  const list = (await call(app, 'GET', '/api/whatsapp/conversations', julya)).json();
  return list[0].id as string;
}

const messages = async (id: string) => (await call(app, 'GET', `/api/whatsapp/conversations/${id}/messages`, julya)).json();

describe('respostas rápidas', () => {
  it('cria com categoria e arquivo, lista e recusa atalho repetido', async () => {
    const cat = (await call(app, 'POST', '/api/whatsapp/quick-reply-categories', julya, { name: 'Preços', color: 'bordo' })).json();
    const media = (await upload('/api/whatsapp/media', { name: 'tabela.png', type: 'image/png', data: PNG })).json();
    expect(media).toMatchObject({ kind: 'imagem', mime: 'image/png', fileName: 'tabela.png' });

    const body = {
      title: 'Tabela de preços',
      shortcut: '/Precos',
      categoryId: cat.id,
      steps: [
        { kind: 'texto', text: 'Oi #primeiroNome! Segue a tabela:' },
        { kind: 'midia', mediaId: media.id, caption: 'Valores de dezembro' },
      ],
    };
    const created = await call(app, 'POST', '/api/whatsapp/quick-replies', julya, body);
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      shortcut: 'precos',
      category: { name: 'Preços', color: 'bordo' },
      steps: [{ kind: 'texto' }, { kind: 'midia', media: { kind: 'imagem' } }],
    });

    const dup = await call(app, 'POST', '/api/whatsapp/quick-replies', julya, { ...body, title: 'Outra' });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().message).toContain('/precos');

    const fake = await call(app, 'POST', '/api/whatsapp/quick-replies', julya, {
      ...body,
      shortcut: 'outra',
      steps: [{ kind: 'midia', mediaId: '00000000-0000-4000-8000-000000000000', caption: '' }],
    });
    expect(fake.statusCode).toBe(400);

    // Apagar a categoria deixa a resposta sem categoria.
    await call(app, 'DELETE', `/api/whatsapp/quick-reply-categories/${cat.id}`, julya);
    expect((await call(app, 'GET', '/api/whatsapp/quick-replies', julya)).json()[0].category).toBeNull();
  });

  it('prévia troca as variáveis pelo nome da ficha e da atendente', async () => {
    await call(app, 'POST', '/api/clients', julya, { name: 'Ana Souza', phone: '32991181088', birthDate: '1990-05-10' });
    const id = await conversation();
    const qr = (
      await call(app, 'POST', '/api/whatsapp/quick-replies', julya, {
        title: 'Boas-vindas',
        shortcut: 'oi',
        steps: [{ kind: 'texto', text: 'Oi #primeiroNome, aqui é a #atendente!' }],
      })
    ).json();
    const preview = (await call(app, 'GET', `/api/whatsapp/conversations/${id}/quick-replies/${qr.id}`, julya)).json();
    expect(preview).toMatchObject({ editable: true, steps: [{ text: 'Oi Ana, aqui é a Julya!' }] });

    await call(app, 'POST', `/api/whatsapp/quick-replies/${qr.id}/used`, julya, {});
    expect((await call(app, 'GET', `/api/whatsapp/quick-replies/${qr.id}`, julya)).json().usageCount).toBe(1);
  });

  it('envia todas as partes em ordem, com a foto, e conta o uso', async () => {
    const id = await conversation();
    const media = (await upload('/api/whatsapp/media', { name: 'tabela.png', type: 'image/png', data: PNG })).json();
    const qr = (
      await call(app, 'POST', '/api/whatsapp/quick-replies', julya, {
        title: 'Preços',
        shortcut: 'precos',
        steps: [
          { kind: 'texto', text: 'Oi #primeiroNome!' },
          { kind: 'midia', mediaId: media.id, caption: 'Tabela' },
          { kind: 'texto', text: 'Quer agendar?' },
        ],
      })
    ).json();

    const res = await call(app, 'POST', `/api/whatsapp/conversations/${id}/quick-replies/${qr.id}/send`, julya, {});
    expect(res.statusCode).toBe(202);
    expect(sim.sent.map((s) => [s.text, s.media?.kind ?? null])).toEqual([
      ['Oi Ana!', null],
      ['Tabela', 'imagem'],
      ['Quer agendar?', null],
    ]);
    const msgs = await messages(id);
    expect(msgs.slice(1).map((m: { type: string; sentBy: { name: string } }) => [m.type, m.sentBy.name])).toEqual([
      ['texto', 'Julya Lima'],
      ['imagem', 'Julya Lima'],
      ['texto', 'Julya Lima'],
    ]);
    const image = await call(app, 'GET', msgs[2].media.url, julya);
    expect(image.headers['content-type']).toBe('image/png');
    expect((await call(app, 'GET', `/api/whatsapp/quick-replies/${qr.id}`, julya)).json().usageCount).toBe(1);
  });

  it('exige a tela WhatsApp', async () => {
    expect((await call(app, 'GET', '/api/whatsapp/quick-replies', semWhats)).statusCode).toBe(403);
    expect((await call(app, 'POST', '/api/whatsapp/quick-reply-categories', semWhats, { name: 'x' })).statusCode).toBe(403);
  });
});

describe('mídia nas conversas', () => {
  it('anexo com legenda vai para a cliente e aparece na conversa', async () => {
    const id = await conversation();
    const res = await upload(
      `/api/whatsapp/conversations/${id}/media`,
      { name: 'cuidados.pdf', type: 'application/pdf', data: Buffer.from('%PDF-1.4 teste') },
      { caption: 'Cuidados pós design' },
    );
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ type: 'documento', body: 'Cuidados pós design', status: 'enviada', media: { mime: 'application/pdf' } });
    expect(sim.sent.at(-1)).toMatchObject({ text: 'Cuidados pós design', media: { kind: 'documento', fileName: 'cuidados.pdf' } });

    // PDF não abre na tela: sempre download.
    const file = await call(app, 'GET', res.json().media.url, julya);
    expect(file.headers['content-type']).toBe('application/octet-stream');
    expect(file.headers['content-disposition']).toMatch(/^attachment/);
  });

  it('arquivo que diz ser imagem mas não é vira download, nunca página', async () => {
    const id = await conversation();
    const res = await upload(`/api/whatsapp/conversations/${id}/media`, {
      name: 'x.png',
      type: 'image/png',
      data: Buffer.from('<script>alert(1)</script>'),
    });
    expect(res.json().type).toBe('documento');
    const file = await call(app, 'GET', res.json().media.url, julya);
    expect(file.headers['content-type']).toBe('application/octet-stream');
    expect(file.headers['x-content-type-options']).toBe('nosniff');
  });

  it('recusa arquivo acima de 16 MB', async () => {
    const id = await conversation();
    const res = await upload(`/api/whatsapp/conversations/${id}/media`, {
      name: 'grande.mp4',
      type: 'video/mp4',
      data: Buffer.alloc(16 * 1024 * 1024 + 10),
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain('16 MB');
  });

  it('foto que a cliente manda é baixada e guardada', async () => {
    await app.inject({
      method: 'POST',
      url: '/api/whatsapp/webhook/segredo-de-teste',
      payload: [
        {
          kind: 'message',
          phone: '5532991181088',
          providerMessageId: 'FOTO1',
          text: 'minha referência',
          media: { type: 'imagem', mime: 'image/png', base64: PNG.toString('base64') },
        },
      ],
    });
    const id = (await call(app, 'GET', '/api/whatsapp/conversations', julya)).json()[0].id;
    const [msg] = await messages(id);
    expect(msg).toMatchObject({ type: 'imagem', body: 'minha referência', media: { mime: 'image/png' } });
    const file = await call(app, 'GET', msg.media.url, julya);
    expect(file.rawPayload.equals(PNG)).toBe(true);
    expect((await call(app, 'GET', msg.media.url, semWhats)).statusCode).toBe(403);
  });
});
