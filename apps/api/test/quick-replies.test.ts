import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import type { createSimulatorProvider } from '../src/modules/whatsapp/provider';
import { call, loginAs, makeTestApp, multipartBody, seedUser } from './helpers';
import { chromeWebm } from './webm-fixture';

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

  it('passos novos: visualização única, cartão de contato e cobrança Pix', async () => {
    await seedUser(db, { name: 'Loren', email: 'loren@browtique.test', role: 'admin' });
    const admin = await loginAs(app, 'loren@browtique.test');
    expect((await call(app, 'PUT', '/api/settings/pix', admin, { keyType: 'email', key: 'pix@browtique.com.br', receiverName: 'Browtique', city: 'Juiz de Fora' })).statusCode).toBe(200);
    const id = await conversation();
    const media = (await upload('/api/whatsapp/media', { name: 'antes.png', type: 'image/png', data: PNG })).json();
    const qr = (
      await call(app, 'POST', '/api/whatsapp/quick-replies', julya, {
        title: 'Sinal',
        shortcut: 'sinal',
        steps: [
          { kind: 'midia', mediaId: media.id, caption: 'Só para você', mode: 'unica' },
          { kind: 'contato', name: 'Browtique', phone: '(32) 99999-0000' },
          { kind: 'pix', amountCents: 2000, description: 'Sinal do Design' },
        ],
      })
    ).json();
    expect(qr.steps[0].mode).toBe('unica');
    expect((await call(app, 'POST', `/api/whatsapp/conversations/${id}/quick-replies/${qr.id}/send`, julya, {})).statusCode).toBe(202);
    expect(sim.sent[0]!.media).toMatchObject({ kind: 'imagem', viewOnce: true });
    expect(sim.sent[1]!.text).toBe('[contato] Browtique (32) 99999-0000');
    expect(sim.sent[2]!.text).toContain('Sinal do Design');
    expect(sim.sent[3]!.text).toMatch(/^000201/); // copia e cola
    const charges = (await call(app, 'GET', `/api/whatsapp/conversations/${id}/charges`, julya)).json();
    expect(charges[0]).toMatchObject({ description: 'Sinal do Design', amountCents: 2000 });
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

  it('mensagem de voz gravada no navegador vai como áudio de voz (Ogg) para a cliente', async () => {
    const id = await conversation();
    const res = await upload(`/api/whatsapp/conversations/${id}/voice`, { name: 'voz.webm', type: 'audio/webm', data: chromeWebm() }, { seconds: '3' });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ type: 'audio', media: { mime: 'audio/ogg' } });
    expect(sim.sent.at(-1)).toMatchObject({ media: { kind: 'audio', mime: 'audio/ogg' } });
    const file = await call(app, 'GET', res.json().media.url, julya);
    expect(file.rawPayload.toString('latin1', 0, 4)).toBe('OggS');

    const bad = await upload(`/api/whatsapp/conversations/${id}/voice`, { name: 'x.wav', type: 'audio/wav', data: Buffer.from('RIFF0000WAVE') });
    expect(bad.statusCode).toBe(400);
  });

  it('figurinha: envia WebP, aparece nas recentes e dá para reenviar', async () => {
    const id = await conversation();
    const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([30, 0, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.alloc(22, 1)]);
    const res = await upload(`/api/whatsapp/conversations/${id}/sticker`, { name: 'f.webp', type: 'image/webp', data: webp });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ type: 'figurinha', media: { mime: 'image/webp' } });
    expect(sim.sent.at(-1)).toMatchObject({ media: { kind: 'figurinha' } });

    const recent = (await call(app, 'GET', '/api/whatsapp/stickers', julya)).json();
    expect(recent).toEqual([{ messageId: res.json().id, url: res.json().media.url }]);
    const again = await call(app, 'POST', `/api/whatsapp/conversations/${id}/sticker`, julya, { messageId: res.json().id });
    expect(again.json().type).toBe('figurinha');

    const png = await upload(`/api/whatsapp/conversations/${id}/sticker`, { name: 'f.png', type: 'image/png', data: PNG });
    expect(png.statusCode).toBe(400);
  });

  it('cartão de contato: envia e mostra nome e telefone', async () => {
    const id = await conversation();
    const res = await call(app, 'POST', `/api/whatsapp/conversations/${id}/contact`, julya, { name: 'Yara Design', phone: '(32) 98888-1111' });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ type: 'contato', body: 'Yara Design\n+5532988881111' });
    expect(sim.sent.at(-1)!.text).toBe('[contato] Yara Design +5532988881111');
    expect((await call(app, 'POST', `/api/whatsapp/conversations/${id}/contact`, julya, { name: 'X', phone: '12' })).statusCode).toBe(400);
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

describe('editar e enviar um roteiro', () => {
  it('tira partes e troca o texto de outras antes de mandar', async () => {
    const id = await conversation();
    const qr = (
      await call(app, 'POST', '/api/whatsapp/quick-replies', julya, {
        title: 'Design · Informações',
        shortcut: 'design-info',
        steps: [
          { kind: 'texto', text: 'Nosso Design é feito com o Método Browtique®.' },
          { kind: 'texto', text: 'No primeiro atendimento, o buço é de presente!' },
          { kind: 'texto', text: 'Estamos no Calçadão da Rua Halfeld.' },
        ],
      })
    ).json();
    expect(qr.steps[0].typingSeconds).toBe(2);
    const res = await call(app, 'POST', `/api/whatsapp/conversations/${id}/quick-replies/${qr.id}/send`, julya, {
      skip: [1],
      texts: { '2': 'Estamos no Calçadão da Rua Halfeld, 525 😊' },
    });
    expect(res.statusCode).toBe(202);
    expect(sim.sent.map((s) => s.text)).toEqual(['Nosso Design é feito com o Método Browtique®.', 'Estamos no Calçadão da Rua Halfeld, 525 😊']);
    expect((await call(app, 'GET', `/api/whatsapp/conversations/${id}/quick-replies-progress`, julya)).json()).toEqual({ progress: null });
  });
});
