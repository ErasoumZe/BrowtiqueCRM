import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createMetaProvider } from '../src/modules/whatsapp/meta';

const base = {
  accessToken: 'token-teste',
  phoneNumberId: '1111',
  verifyToken: 'verifica-123',
  appSecret: 'segredo-app',
  graphVersion: 'v23.0',
};

function fakeFetch(status: number, body: unknown) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

const webhook = (value: Record<string, unknown>, field = 'messages') => ({
  object: 'whatsapp_business_account',
  entry: [{ id: 'WABA', changes: [{ field, value: { messaging_product: 'whatsapp', metadata: { phone_number_id: '1111' }, ...value } }] }],
});

describe('API oficial da Meta', () => {
  it('envia texto pela Graph API', async () => {
    const { calls, fetchImpl } = fakeFetch(200, { messages: [{ id: 'wamid.ABC' }] });
    const meta = createMetaProvider({ ...base, fetchImpl });
    expect(await meta.sendText('+5532991181088', 'Oi!')).toEqual({ providerMessageId: 'wamid.ABC' });
    expect(calls[0]!.url).toBe('https://graph.facebook.com/v23.0/1111/messages');
    expect((calls[0]!.init!.headers as Record<string, string>).Authorization).toBe('Bearer token-teste');
    expect(JSON.parse(String(calls[0]!.init!.body))).toMatchObject({ to: '5532991181088', type: 'text', text: { body: 'Oi!' } });
  });

  it('explica o erro de janela de 24h', async () => {
    const { fetchImpl } = fakeFetch(400, { error: { code: 131047, message: 'Re-engagement message' } });
    await expect(createMetaProvider({ ...base, fetchImpl }).sendText('+5532991181088', 'Oi')).rejects.toThrow('24h');
  });

  it('lê mensagens recebidas, respostas pelo celular (coexistência) e status', () => {
    const meta = createMetaProvider(base);
    const incoming = meta.parseWebhook(
      webhook({
        contacts: [{ wa_id: '553291181088', profile: { name: 'Ana' } }],
        messages: [
          { from: '553291181088', id: 'wamid.1', timestamp: '1796660000', type: 'text', text: { body: 'Tem horário?' } },
          { from: '553291181088', id: 'wamid.2', type: 'reaction', reaction: { emoji: '❤' } },
          { from: '553291181088', id: 'wamid.3', type: 'image', image: { caption: 'referência' } },
        ],
        statuses: [{ id: 'wamid.OUT', status: 'delivered', recipient_id: '553291181088' }],
      }),
    );
    expect(incoming).toEqual([
      expect.objectContaining({ kind: 'message', phone: '+5532991181088', contactName: 'Ana', text: 'Tem horário?', fromMe: false }),
      expect.objectContaining({ providerMessageId: 'wamid.3', type: 'imagem', text: 'referência' }),
      { kind: 'status', providerMessageId: 'wamid.OUT', status: 'entregue' },
    ]);

    const echoes = meta.parseWebhook(
      webhook(
        { message_echoes: [{ from: '5532999990000', to: '553291181088', id: 'wamid.E', type: 'text', text: { body: 'Pode sim!' } }] },
        'smb_message_echoes',
      ),
    );
    expect(echoes).toEqual([expect.objectContaining({ phone: '+5532991181088', text: 'Pode sim!', fromMe: true })]);
  });

  it('envia arquivo: sobe para a Meta e manda apontando para ele', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(url.endsWith('/media') ? { id: 'MEDIA1' } : { messages: [{ id: 'wamid.DOC' }] }));
    }) as unknown as typeof fetch;
    const meta = createMetaProvider({ ...base, fetchImpl });
    const res = await meta.sendMedia('+5532991181088', {
      kind: 'documento',
      data: Buffer.from('%PDF'),
      mime: 'application/pdf',
      fileName: 'cuidados.pdf',
      caption: 'Cuidados',
    });
    expect(res.providerMessageId).toBe('wamid.DOC');
    expect(calls[0]!.url).toBe('https://graph.facebook.com/v23.0/1111/media');
    expect(calls[0]!.init!.body).toBeInstanceOf(FormData);
    expect(JSON.parse(String(calls[1]!.init!.body))).toMatchObject({
      to: '5532991181088',
      type: 'document',
      document: { id: 'MEDIA1', filename: 'cuidados.pdf', caption: 'Cuidados' },
    });
  });

  it('baixa a foto recebida pelo id da mídia', async () => {
    const fetchImpl = (async (url: string) =>
      url.startsWith('https://graph.facebook.com/')
        ? new Response(JSON.stringify({ url: 'https://lookaside.fbsbx.com/whatsapp/MEDIA9' }))
        : new Response(Buffer.from('JPEGDATA'))) as unknown as typeof fetch;
    const meta = createMetaProvider({ ...base, fetchImpl });
    const [event] = meta.parseWebhook(
      webhook({ messages: [{ from: '553291181088', id: 'wamid.F', type: 'image', image: { id: 'MEDIA9', mime_type: 'image/jpeg', caption: 'ref' } }] }),
    );
    expect(event).toMatchObject({ type: 'imagem', text: 'ref', media: { mime: 'image/jpeg' } });
    const data = await (event as { media: { load(): Promise<Buffer> } }).media.load();
    expect(data.toString()).toBe('JPEGDATA');
  });

  it('lê contato e localização; envia cartão de contato no formato da Meta', async () => {
    const meta = createMetaProvider(base);
    const events = meta.parseWebhook(
      webhook({
        messages: [
          { from: '553291181088', id: 'w1', type: 'contacts', contacts: [{ name: { formatted_name: 'Bia Lima' }, phones: [{ wa_id: '553288887777' }] }] },
          { from: '553291181088', id: 'w2', type: 'location', location: { latitude: -21.76, longitude: -43.35, address: 'Rua X, 10' } },
        ],
      }),
    );
    expect(events).toEqual([
      expect.objectContaining({ type: 'contato', text: 'Bia Lima\n+5532988887777' }),
      expect.objectContaining({ type: 'localizacao', text: '-21.76,-43.35\nRua X, 10' }),
    ]);

    const { calls, fetchImpl } = fakeFetch(200, { messages: [{ id: 'wamid.C' }] });
    await createMetaProvider({ ...base, fetchImpl }).sendContact!('+5532991181088', { name: 'Yara Design', phone: '+5532988881111' });
    expect(JSON.parse(String(calls[0]!.init!.body))).toMatchObject({
      type: 'contacts',
      contacts: [{ name: { formatted_name: 'Yara Design', first_name: 'Yara' }, phones: [{ wa_id: '5532988881111' }] }],
    });
  });

  it('ignora eventos de outro número da conta', () => {
    const body = webhook({ messages: [{ from: '553291181088', id: 'x', type: 'text', text: { body: 'oi' } }] });
    (body.entry[0]!.changes[0]!.value as { metadata: { phone_number_id: string } }).metadata.phone_number_id = '2222';
    expect(createMetaProvider(base).parseWebhook(body)).toEqual([]);
  });

  it('verifica a URL do webhook e a assinatura', () => {
    const meta = createMetaProvider(base);
    expect(meta.verifyWebhook!({ 'hub.mode': 'subscribe', 'hub.verify_token': 'verifica-123', 'hub.challenge': '42' })).toBe('42');
    expect(meta.verifyWebhook!({ 'hub.mode': 'subscribe', 'hub.verify_token': 'errado', 'hub.challenge': '42' })).toBeNull();

    const raw = Buffer.from('{"object":"whatsapp_business_account"}');
    const good = `sha256=${createHmac('sha256', 'segredo-app').update(raw).digest('hex')}`;
    expect(meta.verifySignature!(raw, good)).toBe(true);
    expect(meta.verifySignature!(raw, 'sha256=00')).toBe(false);
    expect(meta.verifySignature!(raw, undefined)).toBe(false);
  });
});
