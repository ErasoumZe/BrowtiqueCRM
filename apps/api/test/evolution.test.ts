import { describe, expect, it, vi } from 'vitest';
import { createEvolutionProvider } from '../src/modules/whatsapp/evolution';

const options = { url: 'https://evo.exemplo.test/', apiKey: 'chave-teste', instance: 'browtique-teste' };

describe('Evolution API: webhook', () => {
  const provider = createEvolutionProvider(options);

  it('lê mensagem de texto recebida, com o número sem o 9', () => {
    const events = provider.parseWebhook({
      event: 'messages.upsert',
      instance: 'browtique-teste',
      data: {
        key: { remoteJid: '553291181088@s.whatsapp.net', fromMe: false, id: 'ABC123' },
        pushName: 'Ana',
        message: { conversation: 'Oi, tem horário amanhã?' },
        messageTimestamp: 1796660000,
      },
    });
    expect(events).toEqual([
      {
        kind: 'message',
        phone: '+5532991181088',
        contactName: 'Ana',
        providerMessageId: 'ABC123',
        type: 'texto',
        text: 'Oi, tem horário amanhã?',
        fromMe: false,
        at: new Date(1796660000 * 1000),
      },
    ]);
  });

  it('reconhece foto com legenda, áudio e mensagem enviada pelo celular', () => {
    const base = { key: { remoteJid: '5532991181088@s.whatsapp.net', fromMe: true, id: 'X' } };
    const photo = provider.parseWebhook({ event: 'MESSAGES_UPSERT', data: { ...base, message: { imageMessage: { caption: 'Antes' } } } });
    expect(photo[0]).toMatchObject({ type: 'imagem', text: 'Antes', fromMe: true });
    const audio = provider.parseWebhook({ event: 'messages.upsert', data: { ...base, message: { audioMessage: {} } } });
    expect(audio[0]).toMatchObject({ type: 'audio', text: '' });
  });

  it('ignora grupos e status', () => {
    const group = provider.parseWebhook({
      event: 'messages.upsert',
      data: { key: { remoteJid: '1203630@g.us', id: 'G' }, message: { conversation: 'oi' } },
    });
    const story = provider.parseWebhook({
      event: 'messages.upsert',
      data: { key: { remoteJid: 'status@broadcast', id: 'S' }, message: { conversation: 'oi' } },
    });
    expect([...group, ...story]).toEqual([]);
  });

  it('lê atualização de status nos dois formatos', () => {
    expect(provider.parseWebhook({ event: 'messages.update', data: { keyId: 'ABC', status: 'READ' } })).toEqual([
      { kind: 'status', providerMessageId: 'ABC', status: 'lida' },
    ]);
    expect(provider.parseWebhook({ event: 'messages.update', data: [{ key: { id: 'DEF' }, update: { status: 3 } }] })).toEqual([
      { kind: 'status', providerMessageId: 'DEF', status: 'entregue' },
    ]);
  });

  it('ignora eventos que não conhece', () => {
    expect(provider.parseWebhook({ event: 'connection.update', data: { state: 'open' } })).toEqual([]);
    expect(provider.parseWebhook(null)).toEqual([]);
  });
});

describe('Evolution API: envio', () => {
  it('envia texto sem o + e devolve o id', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ key: { id: 'MSG1' } }), { status: 201 }));
    const provider = createEvolutionProvider({ ...options, fetchImpl: fetchImpl as unknown as typeof fetch });
    await expect(provider.sendText('+5532991181088', 'Olá!')).resolves.toEqual({ providerMessageId: 'MSG1' });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://evo.exemplo.test/message/sendText/browtique-teste');
    expect(init.headers).toMatchObject({ apikey: 'chave-teste' });
    expect(JSON.parse(String(init.body))).toEqual({ number: '5532991181088', text: 'Olá!' });
  });

  it('erro do servidor vira falha de envio', async () => {
    const fetchImpl = vi.fn(async () => new Response('{}', { status: 500 }));
    const provider = createEvolutionProvider({ ...options, fetchImpl: fetchImpl as unknown as typeof fetch });
    await expect(provider.sendText('+5532991181088', 'Olá!')).rejects.toThrow('Evolution respondeu 500.');
  });

  it('status conectado quando a instância está aberta', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ instance: { state: 'open' } })));
    const provider = createEvolutionProvider({ ...options, fetchImpl: fetchImpl as unknown as typeof fetch });
    await expect(provider.status()).resolves.toMatchObject({ connected: true });
  });
});
