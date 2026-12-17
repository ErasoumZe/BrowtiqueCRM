import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ConnectionEvent, WhatsAppConnection } from '@browtique/shared';
import makeWASocket, {
  Browsers,
  BufferJSON,
  DisconnectReason,
  downloadMediaMessage,
  useMultiFileAuthState,
  type AuthenticationState,
  type WAMessage,
} from 'baileys';
import QRCode from 'qrcode';
import { createInstanceLock } from './instance-lock';
import { isForwarded, isGif, isViewOnce, linkPreviewOf, mediaInfo, obj, phoneFromJid, quotedIdOf, readMessage, specialOf, STATUS_MAP } from './baileys-format';
import {
  ProviderError,
  type InboundEvent,
  type LiveConnection,
  type ChatChange,
  type MessageRef,
  type SendOptions,
  type WaLabel,
  type SendResult,
  type WhatsAppProvider,
} from './provider';

type ILogger = NonNullable<Parameters<typeof makeWASocket>[0]['logger']>;

/** O pedaço do socket do Baileys que o sistema usa (permite testar com um socket falso). */
export interface SocketLike {
  ev: { on(event: string, handler: (data: never) => void): void };
  user?: { id: string; lid?: string } | null;
  sendMessage(
    jid: string,
    content: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): Promise<{ key: { id?: string | null }; message?: unknown } | undefined>;
  sendPresenceUpdate?(type: 'composing' | 'recording' | 'paused', jid: string): Promise<void>;
  presenceSubscribe?(jid: string): Promise<void>;
  profilePictureUrl?(jid: string, type?: 'image' | 'preview'): Promise<string | undefined>;
  updateMediaMessage?(message: never): Promise<never>;
  onWhatsApp(...numbers: string[]): Promise<{ jid: string; exists: boolean }[] | undefined>;
  chatModify?(mod: Record<string, unknown>, jid: string): Promise<void>;
  updateBlockStatus?(jid: string, action: 'block' | 'unblock'): Promise<void>;
  readMessages?(keys: { remoteJid: string; id: string; fromMe: boolean; participant?: string }[]): Promise<void>;
  groupMetadata?(jid: string): Promise<{ subject?: string }>;
  addLabel?(jid: string, label: { id: string; name?: string; color?: number; deleted?: boolean }): Promise<void>;
  addChatLabel?(jid: string, labelId: string): Promise<void>;
  removeChatLabel?(jid: string, labelId: string): Promise<void>;
  logout(): Promise<void>;
  end(error: Error | undefined): void;
  signalRepository?: { lidMapping?: { getPNForLID(lid: string): Promise<string | null> } };
}

/** Devolve uma mensagem que o studio mandou (o WhatsApp pede para abrir os votos das enquetes). */
export type GetMessage = (key: { id?: string | null }) => Promise<unknown | undefined>;
export type MakeSocket = (auth: AuthenticationState, logger: ILogger, getMessage?: GetMessage) => SocketLike;

/** Conversas antigas que entram ao conectar: até 1 ano (o celular manda o que tiver nesse período). */
export const HISTORY_DAYS = 365;

export interface BaileysOptions {
  /** Pasta onde a sessão do celular fica salva (sobrevive a reinícios do servidor). */
  authDir: string;
  /** Trava para uma cópia do sistema por vez usar a sessão (produção). Sem ela, não trava (testes). */
  lockFile?: string;
  makeSocket?: MakeSocket;
  /** Onde ficam guardadas as enquetes enviadas (para ler os votos). Padrão: ao lado da sessão. */
  pollsFile?: string;
  /** Arquivo do histórico da conexão (padrão: ao lado da pasta de login). */
  historyFile?: string;
  log?: (level: 'info' | 'warn' | 'error', msg: string) => void;
}

/** Baileys só precisa de avisos e erros; o resto vira silêncio. */
function quietLogger(log: NonNullable<BaileysOptions['log']>): ILogger {
  const noop = () => {};
  const logger: ILogger = {
    level: 'warn',
    child: () => logger,
    trace: noop,
    debug: noop,
    info: noop,
    warn: (o, msg) => log('warn', `[whatsapp] ${msg ?? JSON.stringify(o)}`),
    error: (o, msg) => log('error', `[whatsapp] ${msg ?? JSON.stringify(o)}`),
  };
  return logger;
}

const defaultMakeSocket: MakeSocket = (auth, logger, getMessage) =>
  makeWASocket({
    auth,
    logger,
    // Enquete do lembrete: o voto da cliente chega cifrado e só abre com a enquete original.
    getMessage: async (key) => ((await getMessage?.(key)) as never) ?? undefined,
    browser: Browsers.macOS('Browtique CRM'),
    // Não aparecer "online" o tempo todo: o celular continua recebendo as notificações.
    markOnlineOnConnect: false,
    // Histórico completo ao ler o QR (só na primeira conexão do aparelho); o sistema guarda até HISTORY_DAYS dias.
    syncFullHistory: true,
    // A mensagem enviada pelo sistema já está salva; não precisa voltar como evento.
    emitOwnEvents: false,
    generateHighQualityLinkPreview: false,
  }) as unknown as SocketLike;

/** Converte as mensagens do evento "messages.upsert" para o formato do sistema. */
export async function toInboundMessages(
  messages: unknown[],
  lidToPn: (lid: string) => Promise<string | null>,
  /** Baixa o arquivo da mensagem (foto, áudio...) quando o sistema pedir. */
  downloader?: (raw: unknown) => Promise<Buffer>,
  /** Histórico: em vez de baixar, guarda o que precisa para baixar o arquivo depois. */
  opts: { keepMediaRef?: boolean } = {},
): Promise<InboundEvent[]> {
  const out: InboundEvent[] = [];
  for (const raw of messages) {
    const m = obj(raw);
    const key = obj(m.key);
    const id = key.id;
    if (typeof id !== 'string') continue;
    // Contas novas do WhatsApp chegam com um identificador (LID) no lugar do número.
    const chat = String(key.remoteJid ?? '');
    const special = specialOf(m.message);
    if (special) {
      out.push(special.kind === 'reaction' ? { ...special, fromMe: key.fromMe === true } : special);
      continue;
    }
    let jid = chat;
    if (jid.endsWith('@lid')) jid = String(key.remoteJidAlt ?? (await lidToPn(jid)) ?? '');
    // Grupo: a "conversa" é o grupo; quem mandou vem no participant.
    const isGroup = chat.endsWith('@g.us');
    let group: { senderName: string | null; senderPhone: string | null; participant: string | null } | undefined;
    if (isGroup) {
      const participant = typeof key.participant === 'string' ? key.participant : null;
      let senderJid = String(key.participantAlt ?? participant ?? '');
      if (senderJid.endsWith('@lid')) senderJid = String((await lidToPn(senderJid)) ?? '');
      group = { senderName: typeof m.pushName === 'string' && m.pushName ? m.pushName : null, senderPhone: phoneFromJid(senderJid), participant };
    }
    const phone = isGroup ? chat : phoneFromJid(jid);
    const content = readMessage(m.message);
    if (!phone || !content) continue;
    const preview = linkPreviewOf(m.message);
    const ts = Number(m.messageTimestamp);
    const file = mediaInfo(m.message);
    out.push({
      kind: 'message',
      phone,
      contactName: isGroup ? null : typeof m.pushName === 'string' && m.pushName ? m.pushName : null,
      providerMessageId: id,
      type: content.type,
      text: content.text,
      fromMe: key.fromMe === true,
      at: Number.isFinite(ts) && ts > 0 ? new Date(ts * 1000) : new Date(),
      ...(file && downloader ? { media: { ...file, load: () => downloader(raw) } } : {}),
      ...(quotedIdOf(m.message) ? { quotedId: quotedIdOf(m.message)! } : {}),
      ...(group ? { group } : {}),
      ...(preview ? { linkPreview: preview } : {}),
      ...(isGif(m.message) ? { gif: true } : {}),
      ...(isForwarded(m.message) ? { forwarded: true } : {}),
      ...(isViewOnce(m.message) ? { viewOnce: true } : {}),
      ...(file && opts.keepMediaRef ? { mediaRef: JSON.stringify(raw, BufferJSON.replacer) } : {}),
      chat,
    });
  }
  return out;
}

/**
 * Histórico (conversas antigas que o celular manda ao conectar): conversas com uma pessoa e grupos
 * (sem status nem canais) dos últimos HISTORY_DAYS dias.
 */
export function historyMessages(messages: unknown[], now = Date.now()): unknown[] {
  const since = now / 1000 - HISTORY_DAYS * 86400;
  return messages.filter((raw) => {
    const m = obj(raw);
    const jid = String(obj(m.key).remoteJid ?? '');
    if (!jid.endsWith('@s.whatsapp.net') && !jid.endsWith('@lid') && !jid.endsWith('@g.us')) return false;
    const ts = Number(m.messageTimestamp);
    return Number.isFinite(ts) && ts >= since;
  });
}

/** Voto numa enquete do studio → a opção escolhida (null se tirou o voto ou não deu para ler). */
export function pollChoice(poll: unknown, pollUpdates: unknown[]): string | null {
  // O voto traz o "código" (sha256) da opção escolhida. Comparamos em hexadecimal: o voto aberto chega como
  // Uint8Array, e a comparação do próprio Baileys (toString) não reconhece esse formato — todo voto virava "Unknown".
  const m = obj(poll);
  const creation = obj(m.pollCreationMessage ?? m.pollCreationMessageV2 ?? m.pollCreationMessageV3);
  const options = Array.isArray(creation.options) ? creation.options : [];
  const byHash = new Map<string, string>();
  for (const o of options) {
    const name = String(obj(o).optionName ?? '');
    if (name) byHash.set(createHash('sha256').update(Buffer.from(name)).digest('hex'), name);
  }
  // Vale o voto mais recente (a cliente pode trocar ou tirar o voto).
  const last = [...pollUpdates].sort((a, b) => Number(obj(a).senderTimestampMs ?? 0) - Number(obj(b).senderTimestampMs ?? 0)).at(-1);
  const selected = obj(obj(last).vote).selectedOptions;
  if (!Array.isArray(selected)) return null;
  for (const h of selected) {
    const hex = Buffer.from(h as Uint8Array).toString('hex');
    const name = byHash.get(hex);
    if (name) return name;
  }
  return null;
}

/** Converte "messages.update" (confirmações de entrega e leitura, e estrela posta ou tirada no celular). */
export function toStatusEvents(updates: unknown[]): InboundEvent[] {
  return updates.flatMap((raw): InboundEvent[] => {
    const u = obj(raw);
    const id = obj(u.key).id;
    if (typeof id !== 'string') return [];
    const update = obj(u.update);
    const out: InboundEvent[] = [];
    const status = STATUS_MAP[String(update.status ?? '')];
    if (status) out.push({ kind: 'status', providerMessageId: id, status });
    if (typeof update.starred === 'boolean') out.push({ kind: 'star', targetId: id, starred: update.starred });
    return out;
  });
}

/** Converte "chats.update" do celular (fixar, arquivar, lida/não lida, silenciar) para o sistema. */
export function toChatEvents(updates: unknown[], phoneOf: (jid: string) => string | null): InboundEvent[] {
  const out: InboundEvent[] = [];
  for (const raw of updates) {
    const u = obj(raw);
    const phone = phoneOf(String(u.id ?? ''));
    if (!phone) continue;
    const e: Extract<InboundEvent, { kind: 'chat' }> = { kind: 'chat', phone };
    if ('pinned' in u) e.pinned = Boolean(u.pinned);
    if (typeof u.archived === 'boolean') e.archived = u.archived;
    // -1 = marcada como não lida no celular; 0 = lida no celular. Números positivos são só o contador.
    if (u.unreadCount === -1) e.unread = true;
    else if (u.unreadCount === 0) e.unread = false;
    if ('muteEndTime' in u) {
      const end = Number(u.muteEndTime ?? 0);
      e.mutedUntil = !end ? null : end < 0 ? 'sempre' : new Date(end);
    }
    if (Object.keys(e).length > 2) out.push(e);
  }
  return out;
}

/** Motivo da queda em português, pelo código que o WhatsApp devolve. */
export function closeReason(code: number | undefined): string {
  switch (code) {
    case DisconnectReason.loggedOut:
      return 'o celular tirou este aparelho de "Aparelhos conectados" ou o WhatsApp encerrou a sessão';
    case DisconnectReason.connectionReplaced:
      return 'outra conexão abriu com este mesmo login (outra cópia do sistema ou outro computador)';
    case DisconnectReason.connectionLost:
    case DisconnectReason.connectionClosed:
    case DisconnectReason.timedOut:
      return 'queda de internet ou da conexão com o WhatsApp';
    case DisconnectReason.badSession:
      return 'a sessão salva estragou; pode ser preciso ler o QR de novo';
    case DisconnectReason.multideviceMismatch:
      return 'o WhatsApp do celular está desatualizado para aparelhos conectados';
    case DisconnectReason.forbidden:
      return 'o WhatsApp bloqueou o acesso deste número';
    case DisconnectReason.unavailableService:
      return 'o serviço do WhatsApp estava fora do ar';
    case DisconnectReason.restartRequired:
      return 'reinício pedido pelo WhatsApp (normal)';
    default:
      return 'motivo não informado pelo WhatsApp';
  }
}

/**
 * Conexão direta com o WhatsApp (Baileys), sem serviço intermediário.
 * NÃO é oficial: usar só com chip de teste até decidirem assumir o risco de banimento.
 */
export function createBaileysProvider(o: BaileysOptions): WhatsAppProvider {
  const log = o.log ?? ((level, msg) => console[level](msg));
  const makeSocket = o.makeSocket ?? defaultMakeSocket;
  const logger = quietLogger(log);

  let sock: SocketLike | null = null;
  let info: WhatsAppConnection = {
    state: 'desconectado',
    qr: null,
    phone: null,
    detail: 'Nenhum celular conectado. A administradora conecta lendo o QR Code.',
  };
  let sink: (events: InboundEvent[]) => Promise<void> = async () => {};
  let onChange: () => void = () => {};
  let stopped = false;
  let retries = 0;
  let retryTimer: NodeJS.Timeout | null = null;
  const jidCache = new Map<string, string>();

  // Enquetes enviadas (guardadas em arquivo para os votos abrirem mesmo depois de reiniciar o servidor).
  const pollsFile = o.pollsFile ?? path.join(path.dirname(o.authDir), 'whatsapp-polls.json');
  const polls = new Map<string, { message: unknown; at: number }>();
  try {
    if (existsSync(pollsFile)) {
      for (const [id, v] of Object.entries(JSON.parse(readFileSync(pollsFile, 'utf8')) as Record<string, { message: unknown; at: number }>)) polls.set(id, v);
    }
  } catch {
    /* arquivo estragado: começa vazio */
  }
  const savePolls = async () => {
    const weekAgo = Date.now() - 7 * 86400_000;
    for (const [id, v] of polls) if (v.at < weekAgo) polls.delete(id);
    await writeFile(pollsFile, JSON.stringify(Object.fromEntries(polls))).catch(() => {});
  };
  const getMessage: GetMessage = async (key) => (key.id ? polls.get(key.id)?.message : undefined);
  const lock = o.lockFile ? createInstanceLock(o.lockFile) : null;

  const set = (patch: Partial<WhatsAppConnection>) => {
    info = { ...info, ...patch };
    onChange();
  };

  // Histórico da conexão (quando conectou, caiu e por quê), em arquivo para sobreviver a reinícios e atualizações.
  const historyFile = o.historyFile ?? path.join(path.dirname(o.authDir), 'whatsapp-conexao.json');
  try {
    if (existsSync(historyFile)) info.history = (JSON.parse(readFileSync(historyFile, 'utf8')) as ConnectionEvent[]).slice(0, 30);
  } catch {
    /* arquivo estragado: começa vazio */
  }
  const record = (event: string) => {
    const at = new Date().toISOString();
    const history = [{ at, event }, ...(info.history ?? [])].slice(0, 30);
    log('warn', `[whatsapp] ${at} ${event}`);
    void writeFile(historyFile, JSON.stringify(history)).catch(() => {});
    set({ history });
  };

  const deliver = async (events: InboundEvent[]) => {
    if (events.length === 0) return;
    try {
      await sink(events);
    } catch (err) {
      log('error', `[whatsapp] falha ao salvar evento: ${(err as Error).message}`);
    }
  };

  async function open() {
    if (stopped || sock) return;
    // Espera outra cópia do sistema (versão antiga, durante a atualização) soltar o WhatsApp.
    await lock?.acquire(() => set({ state: "conectando", detail: "Esperando a versão anterior do sistema soltar o WhatsApp…" }));
    if (stopped || sock) return;
    await mkdir(o.authDir, { recursive: true });
    const { state, saveCreds } = await useMultiFileAuthState(o.authDir);
    set({ state: 'conectando', detail: 'Conectando ao WhatsApp…' });
    const s = makeSocket(state, logger, getMessage);
    sock = s;
    const on = <T>(event: string, handler: (data: T) => void | Promise<void>) =>
      s.ev.on(event, handler as (data: never) => void);

    on('creds.update', () => void saveCreds());

    on<{ connection?: string; qr?: string; lastDisconnect?: { error?: unknown } }>('connection.update', async (u) => {
      if (sock !== s) return;
      if (u.qr) {
        const qr = await QRCode.toDataURL(u.qr, { margin: 1, width: 300 });
        set({ state: 'aguardando_qr', qr, detail: 'Abra o WhatsApp no celular › Aparelhos conectados › Conectar aparelho.' });
      }
      if (u.connection === 'open') {
        retries = 0;
        const phone = phoneFromJid(`${(s.user?.id ?? '').split(':')[0]?.split('@')[0]}@s.whatsapp.net`);
        set({ state: 'conectado', qr: null, phone, detail: 'WhatsApp conectado.' });
        record(`Conectado${phone ? ` (${phone})` : ''}.`);
      }
      if (u.connection === 'close') {
        sock = null;
        const code = obj(obj(u.lastDisconnect?.error).output).statusCode as number | undefined;
        // Reinício pedido logo depois de ler o QR é normal: não precisa ir para o histórico.
        if (code !== DisconnectReason.restartRequired && !(info.state === 'aguardando_qr' && code === DisconnectReason.timedOut))
          record(`Caiu: ${closeReason(code)} (código ${code ?? '?'}).`);
        if (code === DisconnectReason.loggedOut) {
          await rm(o.authDir, { recursive: true, force: true });
          jidCache.clear();
          set({
            state: 'desconectado',
            qr: null,
            phone: null,
            detail: 'O celular desconectou o sistema. Conecte de novo lendo o QR Code.',
          });
        } else if (info.state === 'aguardando_qr' && code === DisconnectReason.timedOut) {
          set({ state: 'desconectado', qr: null, detail: 'O QR Code expirou. Clique em conectar para gerar outro.' });
          record('O QR Code expirou sem ser lido.');
        } else if (!stopped) {
          // Queda de rede ou reinício pedido pelo WhatsApp: tenta de novo, esperando um pouco mais a cada vez.
          const wait = code === DisconnectReason.restartRequired ? 0 : Math.min(30_000, 1000 * 2 ** retries++);
          set({ state: 'conectando', qr: null, detail: 'Conexão caiu. Reconectando…' });
          retryTimer = setTimeout(() => void open().catch((err) => log('error', `[whatsapp] ${String(err)}`)), wait);
        }
      }
    });

    on<{ messages: unknown[] }>('messages.upsert', async ({ messages }) => {
      const lidToPn = async (lid: string) => (await s.signalRepository?.lidMapping?.getPNForLID(lid)) ?? null;
      const download = (raw: unknown) =>
        downloadMediaMessage(raw as WAMessage, 'buffer', {}, {
          logger,
          // Mídia antiga some do servidor do WhatsApp: pede para o celular reenviar.
          reuploadRequest: (msg) => (s.updateMediaMessage ? s.updateMediaMessage(msg as never) : Promise.resolve(msg)),
        });
      await deliver(await toInboundMessages(messages, lidToPn, download));
    });

    on<unknown[]>('messages.update', async (updates) => {
      await deliver(toStatusEvents(updates));
      // Edição feita pela cliente (o texto novo vem dentro de update.message).
      const edits: InboundEvent[] = [];
      for (const raw of updates) {
        const special = specialOf(obj(obj(raw).update).message);
        if (special?.kind === 'edit') edits.push(special);
      }
      await deliver(edits);
      // Voto numa enquete do studio (ex.: lembrete "Sim, confirmo"): vira uma mensagem com a opção escolhida.
      const votes: InboundEvent[] = [];
      for (const raw of updates) {
        const u = obj(raw);
        const pollUpdates = obj(u.update).pollUpdates;
        const pollId = obj(u.key).id;
        if (!Array.isArray(pollUpdates) || typeof pollId !== 'string') continue;
        const poll = polls.get(pollId);
        if (!poll) {
          log('warn', `[whatsapp] voto numa enquete que o sistema não guardou (${pollId})`);
          continue;
        }
        const voteKey = obj(obj(pollUpdates[pollUpdates.length - 1]).pollUpdateMessageKey);
        const choice = pollChoice(poll.message, pollUpdates);
        log('info', `[whatsapp] voto na enquete ${pollId}: ${choice ?? 'tirou o voto'}`);
        if (!choice) continue;
        // Número do celular conectado (o próprio studio).
        const me = phoneFromJid(`${(s.user?.id ?? '').split(':')[0]?.split('@')[0]}@s.whatsapp.net`);
        let jid = String(voteKey.remoteJid ?? obj(u.key).remoteJid ?? '');
        if (s.user?.lid && jid.split('@')[0] === s.user.lid.split(':')[0]?.split('@')[0]) jid = `${me?.replace('+', '')}@s.whatsapp.net`;
        if (jid.endsWith('@lid')) jid = String(voteKey.remoteJidAlt ?? (await s.signalRepository?.lidMapping?.getPNForLID(jid)) ?? '');
        const phone = phoneFromJid(jid);
        if (!phone) continue;
        // Voto feito pela equipe no celular do studio, na conversa de uma cliente: não vale.
        // (Na conversa com o próprio número, "Minhas notas", vale: é como a equipe testa o lembrete.)
        if (voteKey.fromMe === true && phone !== me) continue;
        votes.push({
          kind: 'message',
          phone,
          contactName: null,
          providerMessageId: String(voteKey.id ?? `voto-${pollId}-${Date.now()}`),
          type: 'texto',
          text: choice,
          fromMe: false,
          at: new Date(),
          chat: String(voteKey.remoteJid ?? ''),
        });
      }
      await deliver(votes);
    });

    // Conversas antigas que o celular manda logo depois de conectar (aos poucos, em partes).
    on<{ messages: unknown[]; contacts?: { id: string; name?: string; notify?: string }[]; chats?: { id: string; name?: string | null }[] }>(
      'messaging-history.set',
      async ({ messages, contacts, chats }) => {
      const recent = historyMessages(messages ?? []);
      if (recent.length === 0) return;
      const names = new Map<string, string | null>((contacts ?? []).map((c) => [c.id, c.name ?? c.notify ?? null]));
      // Grupos: o nome vem na lista de conversas.
      for (const c of chats ?? []) if (c.name && !names.get(c.id)) names.set(c.id, c.name);
      const lidToPn = async (lid: string) => (await s.signalRepository?.lidMapping?.getPNForLID(lid)) ?? null;
      const events = await toInboundMessages(recent, lidToPn, undefined, { keepMediaRef: true });
      for (const e of events) {
        if (e.kind !== 'message') continue;
        e.history = true;
        if (!e.contactName && e.chat) e.contactName = names.get(e.chat) ?? null;
      }
      log('info', `[whatsapp] histórico: ${events.length} mensagem(ns) antigas`);
      await deliver(events);
      },
    );

    // "digitando…" da cliente (só chega das conversas abertas na tela, ver watchPresence).
    on<{ id: string; presences: Record<string, { lastKnownPresence?: string }> }>('presence.update', async (p) => {
      let jid = p.id;
      if (jid.endsWith('@lid')) jid = (await s.signalRepository?.lidMapping?.getPNForLID(jid)) ?? '';
      const phone = phoneFromJid(jid);
      if (!phone) return;
      const all = Object.values(p.presences ?? {}) as { lastKnownPresence?: string; lastSeen?: number }[];
      const typing = all.some((x) => x.lastKnownPresence === 'composing' || x.lastKnownPresence === 'recording');
      const online = typing || all.some((x) => x.lastKnownPresence === 'available');
      const seen = all.map((x) => x.lastSeen).find((x) => typeof x === 'number' && x > 0);
      await deliver([{ kind: 'presence', phone, typing, online, lastSeen: seen ? new Date(seen * 1000) : null }]);
    });

    // Número (ou grupo) a partir do JID, resolvendo o LID das contas novas.
    const phoneOfJid = async (jid: string) => {
      if (jid.endsWith('@g.us')) return jid;
      if (jid.endsWith('@lid')) jid = (await s.signalRepository?.lidMapping?.getPNForLID(jid)) ?? '';
      return phoneFromJid(jid);
    };

    // O que a equipe fez no celular do studio (fixar, arquivar, não lida, silenciar) aparece no sistema.
    on<Record<string, unknown>[]>('chats.update', async (updates) => {
      const phones = new Map<string, string | null>();
      for (const u of updates) {
        const jid = String(u.id ?? '');
        if (!phones.has(jid)) phones.set(jid, await phoneOfJid(jid));
      }
      await deliver(toChatEvents(updates, (jid) => phones.get(jid) ?? null));
    });

    // Etiquetas do WhatsApp Business (criadas no celular ou colocadas numa conversa).
    on<{ id: string; name?: string; color?: number; deleted?: boolean }>('labels.edit', async (l) => {
      await deliver([{ kind: 'label', labelId: String(l.id), name: String(l.name ?? ''), color: Number(l.color ?? 0), deleted: Boolean(l.deleted) }]);
    });
    on<{ association: { type: string; chatId: string; labelId: string }; type: 'add' | 'remove' }>('labels.association', async ({ association, type }) => {
      if (association.type !== 'label_jid') return;
      const phone = await phoneOfJid(association.chatId);
      if (phone) await deliver([{ kind: 'label-chat', phone, labelId: String(association.labelId), add: type === 'add' }]);
    });
  }

  /** Acha o JID certo do número (resolve celulares antigos cadastrados sem o 9). */
  async function jidFor(s: SocketLike, phoneE164: string): Promise<string> {
    if (phoneE164.endsWith('@g.us')) return phoneE164; // grupo: já é o identificador
    const cached = jidCache.get(phoneE164);
    if (cached) return cached;
    const digits = phoneE164.replace(/\D/g, '');
    const [found] = (await s.onWhatsApp(digits)) ?? [];
    if (!found?.exists) throw new ProviderError('Este número não tem WhatsApp.');
    jidCache.set(phoneE164, found.jid);
    return found.jid;
  }

  const connected = (): SocketLike => {
    if (!sock || info.state !== 'conectado') throw new ProviderError('WhatsApp desconectado.');
    return sock;
  };
  const keyOf = (jid: string, ref: MessageRef) => ({
    remoteJid: ref.chat ?? jid,
    id: ref.providerMessageId,
    fromMe: ref.fromMe,
    ...(ref.participant ? { participant: ref.participant } : {}),
  });
  // Citação: o Baileys precisa da mensagem original; o texto basta para aparecer no celular.
  // Mensagens temporárias: cada envio leva o tempo de expiração da conversa.
  const quotedOpt = (jid: string, opts?: SendOptions) => {
    const o: Record<string, unknown> = {};
    if (opts?.quoted) o.quoted = { key: keyOf(jid, opts.quoted), message: { conversation: opts.quoted.body } };
    if (opts?.ephemeral) o.ephemeralExpiration = opts.ephemeral;
    return Object.keys(o).length ? o : undefined;
  };
  // Encaminhada: o celular da cliente mostra "Encaminhada" em cima da mensagem.
  const fwd = (opts?: SendOptions) => (opts?.forwarded ? { contextInfo: { isForwarded: true, forwardingScore: 1 } } : {});
  // Última mensagem da conversa: o WhatsApp pede para arquivar e marcar como lida/não lida.
  const lastOf = (jid: string, last: { ref: MessageRef; at: Date } | null) =>
    last ? [{ key: keyOf(jid, last.ref), messageTimestamp: Math.floor(last.at.getTime() / 1000) }] : [];
  const sent = (jid: string, msg: { key: { id?: string | null }; message?: unknown } | undefined): SendResult => {
    const id = msg?.key.id;
    if (!id) throw new ProviderError('O WhatsApp não confirmou o envio.');
    const preview = linkPreviewOf(msg?.message);
    return { providerMessageId: id, chat: jid, ...(preview ? { linkPreview: preview } : {}) };
  };

  const live: LiveConnection = {
    async start(newSink, newOnChange) {
      sink = newSink;
      onChange = newOnChange;
      stopped = false;
      // Só reconecta sozinho se já existe um celular conectado antes.
      if (existsSync(path.join(o.authDir, 'creds.json'))) await open();
    },
    async stop() {
      stopped = true;
      if (retryTimer) clearTimeout(retryTimer);
      const s = sock;
      sock = null;
      s?.end(undefined);
      await lock?.release();
    },
    async connect() {
      stopped = false;
      if (!sock) await open();
    },
    async logout() {
      const s = sock;
      sock = null;
      if (retryTimer) clearTimeout(retryTimer);
      await s?.logout().catch(() => {});
      s?.end(undefined);
      await rm(o.authDir, { recursive: true, force: true });
      jidCache.clear();
      set({ state: 'desconectado', qr: null, phone: null, detail: 'Celular desconectado.' });
      record('Desconectado pelo sistema (botão "Desconectar celular").');
      await lock?.release();
    },
    info: () => info,
  };

  return {
    name: 'baileys',
    live,
    async sendText(phoneE164, text, opts) {
      const s = connected();
      const jid = await jidFor(s, phoneE164);
      return sent(jid, await s.sendMessage(jid, { text, ...fwd(opts) }, quotedOpt(jid, opts)));
    },
    async sendMedia(phoneE164, m, opts) {
      const s = connected();
      const caption = m.caption || undefined;
      const content: Record<string, unknown> =
        m.kind === 'figurinha'
          ? { sticker: m.data }
          : m.kind === 'imagem'
          ? { image: m.data, mimetype: m.mime, caption, ...(m.viewOnce ? { viewOnce: true } : {}) }
          : m.kind === 'video'
            ? m.round
              ? { video: m.data, mimetype: m.mime, ptv: true }
              : { video: m.data, mimetype: m.mime, caption, ...(m.viewOnce ? { viewOnce: true } : {}), ...(m.gif ? { gifPlayback: true } : {}) }
            : m.kind === 'audio'
              ? m.voice
                ? { audio: m.data, mimetype: 'audio/ogg; codecs=opus', ptt: true, seconds: m.seconds }
                : { audio: m.data, mimetype: m.mime }
              : { document: m.data, mimetype: m.mime, fileName: m.fileName, caption };
      const jid = await jidFor(s, phoneE164);
      return sent(jid, await s.sendMessage(jid, { ...content, ...fwd(opts) }, quotedOpt(jid, opts)));
    },
    async sendLocation(phoneE164, loc, opts) {
      const s = connected();
      const jid = await jidFor(s, phoneE164);
      const location = { degreesLatitude: loc.lat, degreesLongitude: loc.lng, ...(loc.name ? { name: loc.name } : {}), ...(loc.address ? { address: loc.address } : {}) };
      return sent(jid, await s.sendMessage(jid, { location, ...fwd(opts) }, quotedOpt(jid, opts)));
    },
    async syncChat(phoneE164, change: ChatChange, last) {
      const s = connected();
      if (!s.chatModify) return;
      const jid = await jidFor(s, phoneE164);
      if (change.pin !== undefined) await s.chatModify({ pin: change.pin }, jid);
      if (change.archive !== undefined) await s.chatModify({ archive: change.archive, lastMessages: lastOf(jid, last) }, jid);
      if (change.unread !== undefined && last) await s.chatModify({ markRead: !change.unread, lastMessages: lastOf(jid, last) }, jid);
      if (change.muteUntil !== undefined) await s.chatModify({ mute: change.muteUntil }, jid);
    },
    async starMessage(phoneE164, target, starred) {
      const s = connected();
      if (!s.chatModify) return;
      const jid = await jidFor(s, phoneE164);
      await s.chatModify({ star: { messages: [{ id: target.providerMessageId, fromMe: target.fromMe }], star: starred } }, jid);
    },
    async pinMessage(phoneE164, target, seconds) {
      const s = connected();
      const jid = await jidFor(s, phoneE164);
      // Tipo 1 = fixar para todos (pelo tempo escolhido); 2 = desafixar.
      await s.sendMessage(jid, { pin: keyOf(jid, target), type: seconds > 0 ? 1 : 2, ...(seconds > 0 ? { time: seconds } : {}) });
    },
    async saveLabel(label: WaLabel) {
      const s = connected();
      if (!s.addLabel) throw new ProviderError('Esta conexão não tem etiquetas.');
      const me = `${(s.user?.id ?? '').split(':')[0]?.split('@')[0]}@s.whatsapp.net`;
      await s.addLabel(me, { id: label.id, name: label.name, color: label.color, deleted: label.deleted ?? false });
    },
    async setChatLabel(phoneE164, labelId, add) {
      const s = connected();
      const jid = await jidFor(s, phoneE164);
      if (add) await s.addChatLabel?.(jid, labelId);
      else await s.removeChatLabel?.(jid, labelId);
    },
    async downloadStored(mediaRef) {
      const s = connected();
      const raw = JSON.parse(mediaRef, BufferJSON.reviver) as WAMessage;
      return downloadMediaMessage(raw, 'buffer', {}, {
        logger,
        // Mídia antiga some do servidor do WhatsApp: pede para o celular reenviar.
        reuploadRequest: (msg) => (s.updateMediaMessage ? s.updateMediaMessage(msg as never) : Promise.resolve(msg)),
      });
    },
    async sendChoice(phoneE164, question, options) {
      const s = connected();
      const jid = await jidFor(s, phoneE164);
      const msg = await s.sendMessage(jid, { poll: { name: question, values: options, selectableCount: 1 } });
      if (msg?.key.id && msg.message) {
        polls.set(msg.key.id, { message: msg.message, at: Date.now() });
        await savePolls();
      }
      return sent(jid, msg);
    },
    async sendContact(phoneE164, contact, opts) {
      const s = connected();
      const jid = await jidFor(s, phoneE164);
      const digits = contact.phone.replace(/\D/g, '');
      const vcard = ['BEGIN:VCARD', 'VERSION:3.0', `FN:${contact.name}`, `TEL;type=CELL;waid=${digits}:${contact.phone}`, 'END:VCARD'].join('\n');
      return sent(jid, await s.sendMessage(jid, { contacts: { displayName: contact.name, contacts: [{ vcard }] } }, quotedOpt(jid, opts)));
    },
    async react(phoneE164, target, emoji) {
      const s = connected();
      const jid = await jidFor(s, phoneE164);
      await s.sendMessage(jid, { react: { text: emoji, key: keyOf(jid, target) } });
    },
    async deleteForEveryone(phoneE164, target) {
      const s = connected();
      const jid = await jidFor(s, phoneE164);
      await s.sendMessage(jid, { delete: keyOf(jid, target) });
    },
    async editMessage(phoneE164, target, text) {
      const s = connected();
      const jid = await jidFor(s, phoneE164);
      await s.sendMessage(jid, { text, edit: keyOf(jid, target) });
    },
    async deleteForMe(phoneE164, target, at) {
      const s = connected();
      if (!s.chatModify) return;
      const jid = await jidFor(s, phoneE164);
      await s.chatModify({ deleteForMe: { key: keyOf(jid, target), timestamp: Math.floor(at.getTime() / 1000), deleteMedia: true } }, jid);
    },
    async setBlocked(phoneE164, blocked) {
      const s = connected();
      if (!s.updateBlockStatus) throw new ProviderError('Esta conexão não bloqueia contatos.');
      await s.updateBlockStatus(await jidFor(s, phoneE164), blocked ? 'block' : 'unblock');
    },
    async markRead(phoneE164, targets) {
      const s = sock;
      if (!s?.readMessages || info.state !== 'conectado' || targets.length === 0) return;
      const jid = await jidFor(s, phoneE164);
      await s.readMessages(targets.map((t) => ({ ...keyOf(jid, t), fromMe: false }) as { remoteJid: string; id: string; fromMe: boolean; participant?: string }));
    },
    async setEphemeral(phoneE164, seconds) {
      const s = connected();
      const jid = await jidFor(s, phoneE164);
      await s.sendMessage(jid, { disappearingMessagesInChat: seconds > 0 ? seconds : false });
    },
    async groupName(groupId) {
      const s = sock;
      if (!s?.groupMetadata || info.state !== 'conectado') return null;
      try {
        return (await s.groupMetadata(groupId)).subject ?? null;
      } catch {
        return null;
      }
    },
    async profilePicture(phoneE164) {
      const s = sock;
      if (!s?.profilePictureUrl || info.state !== 'conectado') return null;
      try {
        const url = await s.profilePictureUrl(await jidFor(s, phoneE164), 'image');
        if (!url) return null;
        const res = await fetch(url);
        return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
      } catch {
        return null; // sem foto ou foto escondida pela privacidade
      }
    },
    async watchPresence(phoneE164) {
      const s = sock;
      if (!s?.presenceSubscribe || info.state !== 'conectado') return;
      await s.presenceSubscribe(await jidFor(s, phoneE164)).catch(() => {});
    },
    async setTyping(phoneE164, typing, kind = 'texto') {
      const s = sock;
      if (!s?.sendPresenceUpdate || info.state !== 'conectado') return;
      await s.sendPresenceUpdate(typing ? (kind === 'audio' ? 'recording' : 'composing') : 'paused', await jidFor(s, phoneE164)).catch(() => {});
    },
    parseWebhook: () => [],
    async status() {
      return { connected: info.state === 'conectado', detail: info.detail };
    },
  };
}
