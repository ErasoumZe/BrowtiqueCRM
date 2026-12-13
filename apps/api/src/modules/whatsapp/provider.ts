import { randomUUID } from 'node:crypto';
import {
  normalizePhone,
  type MediaKind,
  type MessageStatus,
  type MessageType,
  type WaProvider,
  type WhatsAppConnection,
} from '@browtique/shared';

/** Arquivo que chegou junto com a mensagem; só é baixado quando o sistema pede. */
export interface InboundMedia {
  mime: string;
  fileName: string | null;
  load(): Promise<Buffer>;
}

/** Evento recebido do provedor, já no formato do sistema. */
export type InboundEvent =
  | {
      kind: 'message';
      phone: string;
      contactName: string | null;
      providerMessageId: string;
      type: MessageType;
      text: string;
      /** Enviada pelo próprio studio (pelo app do celular). */
      fromMe: boolean;
      at: Date;
      media?: InboundMedia;
      /** Id (no provedor) da mensagem que esta responde (citação). */
      quotedId?: string;
      /** Conversa no provedor (JID no Baileys), para citar/reagir/apagar depois. */
      chat?: string;
      /** Veio do histórico (conversas antigas sincronizadas ao conectar): não dispara avisos nem automações. */
      history?: boolean;
    }
  | { kind: 'status'; providerMessageId: string; status: MessageStatus }
  /** Reação a uma mensagem; emoji vazio = reação removida. */
  | { kind: 'reaction'; targetId: string; emoji: string; fromMe: boolean }
  /** A mensagem foi apagada para todos. */
  | { kind: 'revoke'; targetId: string }
  /** A cliente está digitando (ou parou). */
  | { kind: 'presence'; phone: string; typing: boolean };

/** Mensagem já enviada/recebida, como o provedor precisa para citar, reagir ou apagar. */
export interface MessageRef {
  providerMessageId: string;
  fromMe: boolean;
  /** JID da conversa no Baileys (null quando não se sabe). */
  chat: string | null;
  /** Texto, para a citação aparecer no celular da cliente. */
  body: string;
}

export interface SendOptions {
  quoted?: MessageRef;
}

/** Arquivo a enviar. */
export interface OutboundMedia {
  kind: MediaKind;
  data: Buffer;
  mime: string;
  fileName: string;
  caption: string;
  /** Mensagem de voz (Ogg/Opus): aparece com a onda e o microfone no celular da cliente. */
  voice?: boolean;
  seconds?: number;
  /** Some depois de aberta (foto ou vídeo). */
  viewOnce?: boolean;
  /** Vídeo redondo (recado em vídeo). */
  round?: boolean;
}

/**
 * Conexão que fica ligada o tempo todo (Baileys): em vez de webhook, ela empurra os eventos.
 * Quem usa webhook (Meta, Evolution) não tem esta parte.
 */
export interface LiveConnection {
  /** Liga a conexão. `sink` recebe mensagens e status; `onChange` avisa quando o estado muda (QR, conectado...). */
  start(sink: (events: InboundEvent[]) => Promise<void>, onChange: () => void): Promise<void>;
  stop(): Promise<void>;
  /** Pede um QR Code novo para conectar um celular. */
  connect(): Promise<void>;
  /** Desconecta o celular e apaga a sessão salva. */
  logout(): Promise<void>;
  info(): WhatsAppConnection;
}

/** O que o sistema precisa de qualquer conexão com o WhatsApp. */
export interface WhatsAppProvider {
  readonly name: WaProvider;
  sendText(phoneE164: string, text: string, opts?: SendOptions): Promise<{ providerMessageId: string; chat?: string }>;
  sendMedia(phoneE164: string, media: OutboundMedia, opts?: SendOptions): Promise<{ providerMessageId: string; chat?: string }>;
  /**
   * Pergunta com opções para a cliente tocar (ex.: "Sim, confirmo" / "Não, quero remarcar").
   * Meta: botões de verdade. Conexão direta: enquete de uma escolha (os botões não aparecem mais por ela).
   * A escolha volta como uma mensagem de texto com o nome da opção.
   */
  sendChoice?(phoneE164: string, question: string, options: string[]): Promise<{ providerMessageId: string; chat?: string }>;
  /** Envia um cartão de contato. */
  sendContact?(phoneE164: string, contact: { name: string; phone: string }, opts?: SendOptions): Promise<{ providerMessageId: string; chat?: string }>;
  /** Reage a uma mensagem (emoji vazio remove). */
  react?(phoneE164: string, target: MessageRef, emoji: string): Promise<void>;
  /** Apaga para todos uma mensagem enviada pelo studio. */
  deleteForEveryone?(phoneE164: string, target: MessageRef): Promise<void>;
  /** Foto de perfil da cliente (null se ela esconde ou não tem). */
  profilePicture?(phoneE164: string): Promise<Buffer | null>;
  /** Passa a receber o "digitando…" desta conversa. */
  watchPresence?(phoneE164: string): Promise<void>;
  /** Mostra "digitando…" para a cliente (quando a conexão permite). */
  /** "digitando…" ou "gravando áudio…" para a cliente. */
  setTyping?(phoneE164: string, typing: boolean, kind?: 'texto' | 'audio'): Promise<void>;
  parseWebhook(body: unknown): InboundEvent[];
  status(): Promise<{ connected: boolean; detail: string }>;
  live?: LiveConnection;
  /** Meta: responde o desafio de verificação (GET) do webhook; null se o token não confere. */
  verifyWebhook?(query: unknown): string | null;
  /** Meta: confere a assinatura X-Hub-Signature-256 do corpo cru. */
  verifySignature?(rawBody: Buffer, signature: unknown): boolean;
}

export class ProviderError extends Error {}

export interface SimulatedSend {
  to: string;
  text: string;
  quoted?: string;
  media?: { kind: MediaKind; mime: string; fileName: string; size: number; viewOnce?: boolean; round?: boolean };
}

/** Simulador: não fala com o WhatsApp. Serve para desenvolvimento e testes. */
export function createSimulatorProvider(): WhatsAppProvider & {
  sent: SimulatedSend[];
  typing: string[];
  reactions: { to: string; target: string; emoji: string }[];
  deleted: string[];
  failNext: boolean;
} {
  const provider = {
    name: 'simulador' as const,
    sent: [] as SimulatedSend[],
    typing: [] as string[],
    reactions: [] as { to: string; target: string; emoji: string }[],
    deleted: [] as string[],
    failNext: false,
    check() {
      if (provider.failNext) {
        provider.failNext = false;
        throw new ProviderError('Falha simulada.');
      }
    },
    async sendText(to: string, text: string, opts?: SendOptions) {
      provider.check();
      provider.sent.push({ to, text, ...(opts?.quoted ? { quoted: opts.quoted.providerMessageId } : {}) });
      return { providerMessageId: `sim-${randomUUID()}` };
    },
    async sendMedia(to: string, m: OutboundMedia, opts?: SendOptions) {
      provider.check();
      provider.sent.push({ to, text: m.caption, ...(opts?.quoted ? { quoted: opts.quoted.providerMessageId } : {}), media: { kind: m.kind, mime: m.mime, fileName: m.fileName, size: m.data.length, ...(m.viewOnce ? { viewOnce: true } : {}), ...(m.round ? { round: true } : {}) } });
      return { providerMessageId: `sim-${randomUUID()}` };
    },
    async setTyping(to: string, typing: boolean) {
      if (typing) provider.typing.push(to);
    },
    async sendChoice(to: string, question: string, options: string[]) {
      provider.check();
      provider.sent.push({ to, text: `[escolha] ${question} | ${options.join(' / ')}` });
      return { providerMessageId: `sim-${randomUUID()}` };
    },
    async sendContact(to: string, contact: { name: string; phone: string }) {
      provider.check();
      provider.sent.push({ to, text: `[contato] ${contact.name} ${contact.phone}` });
      return { providerMessageId: `sim-${randomUUID()}` };
    },
    async react(to: string, target: MessageRef, emoji: string) {
      provider.reactions.push({ to, target: target.providerMessageId, emoji });
    },
    async deleteForEveryone(_to: string, target: MessageRef) {
      provider.deleted.push(target.providerMessageId);
    },
    parseWebhook(body: unknown): InboundEvent[] {
      const list = Array.isArray(body) ? body : [body];
      return list.flatMap((e): InboundEvent[] => {
        const ev = e as Record<string, unknown>;
        if (ev.kind === 'status') {
          return [{ kind: 'status', providerMessageId: String(ev.providerMessageId), status: ev.status as MessageStatus }];
        }
        if (ev.kind === 'reaction') {
          return [{ kind: 'reaction', targetId: String(ev.targetId), emoji: String(ev.emoji ?? ''), fromMe: Boolean(ev.fromMe) }];
        }
        if (ev.kind === 'revoke') return [{ kind: 'revoke', targetId: String(ev.targetId) }];
        if (ev.kind === 'presence') {
          const p = normalizePhone(String(ev.phone ?? ''));
          return p ? [{ kind: 'presence', phone: p, typing: Boolean(ev.typing) }] : [];
        }
        const phone = normalizePhone(String(ev.phone ?? ''));
        if (!phone) return [];
        // Nos testes, a mídia vem em base64 no próprio evento.
        const m = ev.media as { mime: string; fileName?: string; base64: string; type: MessageType } | undefined;
        return [
          {
            kind: 'message',
            phone,
            contactName: (ev.contactName as string) ?? null,
            providerMessageId: String(ev.providerMessageId ?? `sim-${randomUUID()}`),
            type: m?.type ?? 'texto',
            text: String(ev.text ?? ''),
            fromMe: Boolean(ev.fromMe),
            at: ev.at ? new Date(String(ev.at)) : new Date(),
            ...(ev.history ? { history: true } : {}),
            ...(ev.quotedId ? { quotedId: String(ev.quotedId) } : {}),
            ...(m
              ? { media: { mime: m.mime, fileName: m.fileName ?? null, load: async () => Buffer.from(m.base64, 'base64') } }
              : {}),
          },
        ];
      });
    },
    async status() {
      return { connected: true, detail: 'Simulador: nenhuma mensagem sai de verdade.' };
    },
  };
  return provider;
}
