import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBaileysProvider, toInboundMessages, toStatusEvents, type SocketLike } from '../src/modules/whatsapp/baileys';
import type { InboundEvent } from '../src/modules/whatsapp/provider';

class FakeSocket implements SocketLike {
  events = new EventEmitter();
  ev = { on: (event: string, handler: (data: never) => void) => void this.events.on(event, handler as (...args: unknown[]) => void) };
  user: { id: string } | null = null;
  sent: { jid: string; text: string }[] = [];
  loggedOut = false;
  ended = false;
  async sendMessage(jid: string, content: { text: string }) {
    this.sent.push({ jid, text: content.text });
    return { key: { id: `BAE5${this.sent.length}` } };
  }
  // Celular antigo: o WhatsApp devolve o JID sem o 9.
  async onWhatsApp(n: string) {
    return n === '5532900000000' ? [{ jid: '', exists: false }] : [{ jid: '553291181088@s.whatsapp.net', exists: true }];
  }
  async logout() {
    this.loggedOut = true;
  }
  end() {
    this.ended = true;
  }
  signalRepository = { lidMapping: { getPNForLID: async (lid: string) => (lid === '999@lid' ? '5532988887777@s.whatsapp.net' : null) } };
  emit(event: string, data: unknown) {
    this.events.emit(event, data);
  }
}

const flush = () => new Promise((r) => setTimeout(r, 20));

let dir: string;
let sockets: FakeSocket[];
let received: InboundEvent[];
let changes: number;

beforeEach(async () => {
  dir = path.join(await mkdtemp(path.join(tmpdir(), 'browtique-baileys-')), 'auth');
  sockets = [];
  received = [];
  changes = 0;
});
afterEach(async () => {
  await rm(path.dirname(dir), { recursive: true, force: true });
});

function make() {
  const provider = createBaileysProvider({
    authDir: dir,
    makeSocket: () => {
      const s = new FakeSocket();
      sockets.push(s);
      return s;
    },
    log: () => {},
  });
  return { provider, live: provider.live! };
}

async function connected() {
  const { provider, live } = make();
  await live.start(
    async (e) => void received.push(...e),
    () => changes++,
  );
  await live.connect();
  const s = sockets[0]!;
  s.user = { id: '5532999990000:12@s.whatsapp.net' };
  s.emit('creds.update', {});
  s.emit('connection.update', { connection: 'open' });
  await vi.waitFor(() => expect(existsSync(path.join(dir, 'creds.json'))).toBe(true));
  await vi.waitFor(() => expect(provider.live!.info().state).toBe('conectado'));
  return { provider, live, s };
}

describe('conexão direta (Baileys)', () => {
  it('sem sessão salva, só conecta quando a admin pede, e mostra o QR Code', async () => {
    const { live } = make();
    await live.start(async () => {}, () => changes++);
    expect(sockets).toHaveLength(0);
    expect(live.info().state).toBe('desconectado');

    await live.connect();
    sockets[0]!.emit('connection.update', { qr: '2@abc,def' });
    await vi.waitFor(() => expect(live.info()).toMatchObject({ state: 'aguardando_qr' }));
    expect(live.info().qr).toMatch(/^data:image\/png;base64,/);
    expect(changes).toBeGreaterThan(0);
  });

  it('conectado: mostra o número e envia usando o JID que o WhatsApp devolve', async () => {
    const { provider, live, s } = await connected();
    expect(live.info()).toMatchObject({ state: 'conectado', phone: '+5532999990000', qr: null });
    expect(await provider.status()).toMatchObject({ connected: true });

    const res = await provider.sendText('+5532991181088', 'Oi, Ana!');
    expect(res.providerMessageId).toBe('BAE51');
    expect(s.sent).toEqual([{ jid: '553291181088@s.whatsapp.net', text: 'Oi, Ana!' }]);
    await expect(provider.sendText('+5532900000000', 'x')).rejects.toThrow('não tem WhatsApp');
  });

  it('envia foto e documento no formato do WhatsApp e mostra "digitando…"', async () => {
    const { provider, s } = await connected();
    const presence: string[] = [];
    (s as FakeSocket & { sendPresenceUpdate(t: string): Promise<void> }).sendPresenceUpdate = async (t: string) =>
      void presence.push(t);
    const captured: Record<string, unknown>[] = [];
    s.sendMessage = async (_jid: string, content: Record<string, unknown>) => {
      captured.push(content);
      return { key: { id: `M${captured.length}` } };
    };
    const data = Buffer.from('x');
    await provider.sendMedia('+5532991181088', { kind: 'imagem', data, mime: 'image/png', fileName: 'a.png', caption: 'Tabela' });
    await provider.sendMedia('+5532991181088', { kind: 'documento', data, mime: 'application/pdf', fileName: 'c.pdf', caption: '' });
    await provider.setTyping!('+5532991181088', true);
    expect(captured[0]).toMatchObject({ image: data, caption: 'Tabela' });
    expect(captured[1]).toMatchObject({ document: data, fileName: 'c.pdf', mimetype: 'application/pdf' });
    expect(presence).toEqual(['composing']);
  });

  it('desconectado não envia', async () => {
    const { provider } = make();
    await expect(provider.sendText('+5532991181088', 'Oi')).rejects.toThrow('desconectado');
  });

  it('repassa mensagens recebidas e confirmações de entrega', async () => {
    const { s } = await connected();
    s.emit('messages.upsert', {
      type: 'notify',
      messages: [
        {
          key: { remoteJid: '553291181088@s.whatsapp.net', id: 'IN1', fromMe: false },
          pushName: 'Ana',
          message: { conversation: 'Tem horário?' },
          messageTimestamp: 1796660000,
        },
        { key: { remoteJid: '1203630@g.us', id: 'GRUPO', fromMe: false }, message: { conversation: 'grupo' } },
      ],
    });
    s.emit('messages.update', [{ key: { id: 'BAE51' }, update: { status: 3 } }]);
    // Grupos agora entram (a conversa é o grupo, com quem mandou).
    await vi.waitFor(() => expect(received).toHaveLength(3));
    expect(received).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'message', phone: '+5532991181088', contactName: 'Ana', text: 'Tem horário?', fromMe: false }),
        expect.objectContaining({ kind: 'message', phone: '1203630@g.us', text: 'grupo', group: expect.objectContaining({ senderName: null }) }),
        { kind: 'status', providerMessageId: 'BAE51', status: 'entregue' },
      ]),
    );
  });

  it('queda de rede reconecta sozinha', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { live, s } = await connected();
      s.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 428 } } } });
      await flush();
      expect(live.info().state).toBe('conectando');
      await vi.advanceTimersByTimeAsync(1500);
      await vi.waitFor(() => expect(sockets).toHaveLength(2));
    } finally {
      vi.useRealTimers();
    }
  });

  it('celular desconectou o sistema: apaga a sessão e espera novo QR Code', async () => {
    const { live, s } = await connected();
    s.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 401 } } } });
    await vi.waitFor(() => expect(live.info()).toMatchObject({ state: 'desconectado', phone: null }));
    expect(existsSync(dir)).toBe(false);
    expect(sockets).toHaveLength(1);
  });

  it('guarda no histórico quando conectou, quando caiu e o motivo (sobrevive a reiniciar)', async () => {
    const { live, s } = await connected();
    s.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 401 } } } });
    await vi.waitFor(() => expect(live.info().state).toBe('desconectado'));
    const history = live.info().history ?? [];
    expect(history[0]!.event).toContain('o celular tirou este aparelho');
    expect(history[0]!.event).toContain('código 401');
    expect(history[1]!.event).toContain('Conectado');
    // Um provedor novo (servidor reiniciado) lê o mesmo histórico do arquivo.
    await vi.waitFor(() => expect(existsSync(path.join(path.dirname(dir), 'whatsapp-conexao.json'))).toBe(true));
    const again = make();
    expect(again.live.info().history?.[0]?.event).toContain('código 401');
  });

  it('desconectar pelo sistema faz logout no WhatsApp', async () => {
    const { live, s } = await connected();
    await live.logout();
    expect(s.loggedOut).toBe(true);
    expect(live.info().state).toBe('desconectado');
  });

  it('com sessão salva, reconecta sozinha ao ligar o servidor', async () => {
    const first = await connected();
    await first.live.stop();
    // creds.json é criado pela própria sessão do Baileys ao conectar.
    expect(existsSync(path.join(dir, 'creds.json'))).toBe(true);
    const { live } = make();
    await live.start(async () => {}, () => {});
    expect(sockets).toHaveLength(2);
    await live.stop();
  });
});

describe('formato das mensagens do Baileys', () => {
  it('troca o identificador LID pelo número', async () => {
    const lidToPn = async (lid: string) => (lid === '999@lid' ? '5532988887777@s.whatsapp.net' : null);
    const events = await toInboundMessages(
      [
        { key: { remoteJid: '999@lid', id: 'A' }, message: { extendedTextMessage: { text: 'oi' } } },
        { key: { remoteJid: '888@lid', remoteJidAlt: '5532977776666@s.whatsapp.net', id: 'B', fromMe: true }, message: { conversation: 'ok' } },
        { key: { remoteJid: '777@lid', id: 'C' }, message: { conversation: 'sem número' } },
      ],
      lidToPn,
    );
    expect(events.map((e) => e.kind === 'message' && [e.phone, e.fromMe])).toEqual([
      ['+5532988887777', false],
      ['+5532977776666', true],
    ]);
  });

  it('ignora reação, mensagem apagada e avisos internos; abre mensagem temporária', async () => {
    const key = (id: string) => ({ remoteJid: '5532991181088@s.whatsapp.net', id });
    const events = await toInboundMessages(
      [
        { key: key('1'), message: { reactionMessage: { text: '❤' } } },
        { key: key('2'), message: { protocolMessage: { type: 0 } } },
        { key: key('3'), message: { senderKeyDistributionMessage: {}, messageContextInfo: {} } },
        { key: key('4'), message: { ephemeralMessage: { message: { imageMessage: { caption: 'meu antes' } } } } },
        { key: key('5') },
      ],
      async () => null,
    );
    expect(events).toEqual([expect.objectContaining({ providerMessageId: '4', type: 'imagem', text: 'meu antes' })]);
  });

  it('mensagem com foto traz o tipo do arquivo e baixa só quando pedido', async () => {
    let downloads = 0;
    const [e] = await toInboundMessages(
      [{ key: { remoteJid: '5532991181088@s.whatsapp.net', id: 'F' }, message: { imageMessage: { mimetype: 'image/jpeg; x=1', caption: 'ref' } } }],
      async () => null,
      async () => {
        downloads++;
        return Buffer.from('jpg');
      },
    );
    expect(e).toMatchObject({ type: 'imagem', text: 'ref', media: { mime: 'image/jpeg', fileName: null } });
    expect(downloads).toBe(0);
    expect(String(await (e as { media: { load(): Promise<Buffer> } }).media.load())).toBe('jpg');
  });

  it('reação, mensagem apagada e citação', async () => {
    const chat = '5532991181088@s.whatsapp.net';
    const events = await toInboundMessages(
      [
        { key: { remoteJid: chat, id: 'R1', fromMe: false }, message: { reactionMessage: { key: { id: 'ALVO' }, text: '❤' } } },
        { key: { remoteJid: chat, id: 'R2', fromMe: false }, message: { protocolMessage: { type: 0, key: { id: 'ALVO2' } } } },
        {
          key: { remoteJid: chat, id: 'Q1', fromMe: false },
          message: { extendedTextMessage: { text: 'fechado', contextInfo: { stanzaId: 'ORIGINAL' } } },
        },
      ],
      async () => null,
    );
    expect(events).toEqual([
      { kind: 'reaction', targetId: 'ALVO', emoji: '❤', fromMe: false },
      { kind: 'revoke', targetId: 'ALVO2' },
      expect.objectContaining({ kind: 'message', text: 'fechado', quotedId: 'ORIGINAL', chat }),
    ]);
  });

  it('cartão de contato e localização que a cliente manda', async () => {
    const chat = '5532991181088@s.whatsapp.net';
    const vcard = 'BEGIN:VCARD\nVERSION:3.0\nFN:Bia Lima\nTEL;type=CELL;waid=553288887777:+55 32 8888-7777\nEND:VCARD';
    const events = await toInboundMessages(
      [
        { key: { remoteJid: chat, id: 'C1' }, message: { contactMessage: { displayName: 'Bia Lima', vcard } } },
        { key: { remoteJid: chat, id: 'L1' }, message: { locationMessage: { degreesLatitude: -21.76, degreesLongitude: -43.35, name: 'Browtique' } } },
      ],
      async () => null,
    );
    expect(events).toEqual([
      expect.objectContaining({ type: 'contato', text: 'Bia Lima\n+5532988887777' }),
      expect.objectContaining({ type: 'localizacao', text: '-21.76,-43.35\nBrowtique' }),
    ]);
  });

  it('status numérico do WhatsApp', () => {
    expect(
      toStatusEvents([
        { key: { id: 'X' }, update: { status: 4 } },
        { key: { id: 'Y' }, update: {} },
      ]),
    ).toEqual([{ kind: 'status', providerMessageId: 'X', status: 'lida' }]);
  });
});

describe('histórico e enquete (conexão direta)', () => {
  it('histórico: conversas com uma pessoa e grupos (sem status) do último ano', async () => {
    const { historyMessages } = await import('../src/modules/whatsapp/baileys');
    const now = Date.parse('2026-12-13T12:00:00Z');
    const ts = (iso: string) => Date.parse(iso) / 1000;
    const msgs = [
      { key: { remoteJid: '5532988880001@s.whatsapp.net', id: 'a' }, messageTimestamp: ts('2026-12-01T10:00:00Z') },
      { key: { remoteJid: '123@g.us', id: 'grupo' }, messageTimestamp: ts('2026-12-01T10:00:00Z') },
      { key: { remoteJid: 'status@broadcast', id: 'status' }, messageTimestamp: ts('2026-12-01T10:00:00Z') },
      { key: { remoteJid: '5532988880001@s.whatsapp.net', id: 'velha' }, messageTimestamp: ts('2025-08-01T10:00:00Z') },
      { key: { remoteJid: '999@lid', id: 'lid' }, messageTimestamp: ts('2026-12-10T10:00:00Z') },
    ];
    expect(historyMessages(msgs, now).map((m) => (m as { key: { id: string } }).key.id)).toEqual(['a', 'grupo', 'lid']);
  });

  it('voto na enquete do lembrete vira a opção escolhida', async () => {
    const { createHash } = await import('node:crypto');
    const { pollChoice } = await import('../src/modules/whatsapp/baileys');
    const poll = { pollCreationMessage: { name: 'Podemos confirmar?', options: [{ optionName: 'Sim, confirmo ✅' }, { optionName: 'Não, quero remarcar' }] } };
    const hash = (s: string) => createHash('sha256').update(Buffer.from(s)).digest();
    const vote = (name: string | null) => [{ pollUpdateMessageKey: { id: 'v1', remoteJid: '5532988880001@s.whatsapp.net' }, vote: { selectedOptions: name ? [hash(name)] : [] } }];
    expect(pollChoice(poll, vote('Sim, confirmo ✅'))).toBe('Sim, confirmo ✅');
    expect(pollChoice(poll, vote('Não, quero remarcar'))).toBe('Não, quero remarcar');
    expect(pollChoice(poll, vote(null))).toBeNull(); // tirou o voto
    // Como chega do celular de verdade: o voto aberto vem em Uint8Array (não Buffer).
    const real = [{ pollUpdateMessageKey: { id: 'v2' }, vote: { selectedOptions: [new Uint8Array(hash('Sim, confirmo ✅'))] } }];
    expect(pollChoice(poll, real)).toBe('Sim, confirmo ✅');
    // Trocou o voto: vale o mais recente.
    const trocou = [
      { pollUpdateMessageKey: { id: 'v3' }, senderTimestampMs: 1, vote: { selectedOptions: [new Uint8Array(hash('Sim, confirmo ✅'))] } },
      { pollUpdateMessageKey: { id: 'v4' }, senderTimestampMs: 2, vote: { selectedOptions: [new Uint8Array(hash('Não, quero remarcar'))] } },
    ];
    expect(pollChoice(poll, trocou)).toBe('Não, quero remarcar');
  });
});

describe('voto na enquete do lembrete (conexão direta)', () => {
  it('voto da cliente vira mensagem; voto da equipe na conversa da cliente não; na conversa com o próprio número, vale', async () => {
    const { createHash } = await import('node:crypto');
    const { provider, s } = await connected();
    const options = ['Sim, confirmo ✅', 'Não, quero remarcar'];
    let n = 0;
    s.sendMessage = (async () => ({ key: { id: `POLL${++n}` }, message: { pollCreationMessage: { name: 'Podemos confirmar?', options: options.map((optionName) => ({ optionName })) } } })) as never;
    await provider.sendChoice!('+5532991181088', 'Podemos confirmar?', options);
    const hash = (t: string) => createHash('sha256').update(Buffer.from(t)).digest();
    const vote = (pollId: string, remoteJid: string, fromMe: boolean, choice: string, id: string) =>
      s.emit('messages.update', [{ key: { id: pollId, remoteJid }, update: { pollUpdates: [{ pollUpdateMessageKey: { id, remoteJid, fromMe }, vote: { selectedOptions: [hash(choice)] } }] } }]);
    const texts = () => received.filter((e) => e.kind === 'message').map((e) => `${(e as { phone: string }).phone} ${(e as { text: string }).text}`);

    vote('POLL1', '5532991181088@s.whatsapp.net', false, 'Sim, confirmo ✅', 'V1');
    await vi.waitFor(() => expect(texts()).toEqual(['+5532991181088 Sim, confirmo ✅']));

    // A equipe tocou na enquete pelo celular do studio, na conversa da cliente: ignora.
    vote('POLL1', '5532991181088@s.whatsapp.net', true, 'Não, quero remarcar', 'V2');
    await flush();
    expect(texts()).toHaveLength(1);

    // Lembrete enviado para o próprio número conectado (teste da equipe): o voto vale.
    await provider.sendChoice!('+5532999990000', 'Podemos confirmar?', options);
    vote('POLL2', '5532999990000@s.whatsapp.net', true, 'Sim, confirmo ✅', 'V3');
    await vi.waitFor(() => expect(texts()).toEqual(['+5532991181088 Sim, confirmo ✅', '+5532999990000 Sim, confirmo ✅']));
  });
});
