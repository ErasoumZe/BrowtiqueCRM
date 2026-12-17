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
      /** Grupo: "phone" é o identificador do grupo e aqui vem quem mandou. */
      group?: { senderName: string | null; senderPhone: string | null; participant: string | null };
      /** Prévia do link que veio junto com o texto. */
      linkPreview?: { url: string; title: string; description: string };
      /** Vídeo que toca sozinho, sem som (GIF). */
      gif?: boolean;
      /** Encaminhada (selo "Encaminhada"). */
      forwarded?: boolean;
      /** Foto ou vídeo de visualização única. */
      viewOnce?: boolean;
      /** Histórico: o arquivo não é baixado na hora; isto guarda o que precisa para baixar depois. */
      mediaRef?: string;
    }
  | { kind: 'status'; providerMessageId: string; status: MessageStatus }
  /** Reação a uma mensagem; emoji vazio = reação removida. */
  | { kind: 'reaction'; targetId: string; emoji: string; fromMe: boolean }
  /** A mensagem foi apagada para todos. */
  | { kind: 'revoke'; targetId: string }
  /** A mensagem foi editada (texto novo). */
  | { kind: 'edit'; targetId: string; text: string }
  /** A cliente está digitando (ou parou). */
  | { kind: 'presence'; phone: string; typing: boolean; online?: boolean; lastSeen?: Date | null }
  /** Mudança feita no celular do studio: fixou, arquivou, marcou como não lida ou silenciou a conversa. */
  | { kind: 'chat'; phone: string; pinned?: boolean; archived?: boolean; unread?: boolean; mutedUntil?: Date | 'sempre' | null }
  /** Mensagem favoritada (ou não) no celular do studio. */
  | { kind: 'star'; targetId: string; starred: boolean }
  /** Mensagem fixada (segundos) ou desafixada (0), por alguém da conversa. */
  | { kind: 'pin'; targetId: string; seconds: number }
  /** Etiqueta do WhatsApp Business criada, mudada ou apagada no celular. */
  | { kind: 'label'; labelId: string; name: string; color: number; deleted: boolean }
  /** Etiqueta colocada (ou tirada) numa conversa pelo celular. */
  | { kind: 'label-chat'; phone: string; labelId: string; add: boolean };

/** Mudança na conversa feita no sistema, para o celular do studio acompanhar. */
export interface ChatChange {
  pin?: boolean;
  archive?: boolean;
  /** true = marcar como não lida; false = como lida. */
  unread?: boolean;
  /** Silenciar até (ms desde 1970); -1 = sempre; null = tirar o silêncio. */
  muteUntil?: number | null;
}

/** Etiqueta do WhatsApp Business (só contas Business têm). */
export interface WaLabel {
  id: string;
  name: string;
  /** Cor no WhatsApp (0 a 19). */
  color: number;
  deleted?: boolean;
}

/** Mensagem já enviada/recebida, como o provedor precisa para citar, reagir ou apagar. */
export interface MessageRef {
  providerMessageId: string;
  fromMe: boolean;
  /** JID da conversa no Baileys (null quando não se sabe). */
  chat: string | null;
  /** Texto, para a citação aparecer no celular da cliente. */
  body: string;
  /** Em grupo: quem mandou a mensagem (JID do participante). */
  participant?: string | null;
}

export interface SendOptions {
  quoted?: MessageRef;
  /** Mensagens temporárias ligadas na conversa: some depois de tantos segundos. */
  ephemeral?: number | null;
  /** Encaminhada: o celular da cliente mostra o selo "Encaminhada". */
  forwarded?: boolean;
}

/** Resultado de um envio: id no provedor, conversa e a prévia do link (quando o WhatsApp gerou). */
export interface SendResult {
  providerMessageId: string;
  chat?: string;
  linkPreview?: { url: string; title: string; description: string };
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
  /** Vídeo que toca sozinho, sem som (GIF). */
  gif?: boolean;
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
  sendText(phoneE164: string, text: string, opts?: SendOptions): Promise<SendResult>;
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
  /** Edita o texto de uma mensagem do studio (até 15 minutos depois, como no WhatsApp). */
  editMessage?(phoneE164: string, target: MessageRef, text: string): Promise<void>;
  /** Apaga a mensagem só no celular do studio ("apagar para mim"). */
  deleteForMe?(phoneE164: string, target: MessageRef, at: Date): Promise<void>;
  /** Bloqueia ou desbloqueia o contato no WhatsApp. */
  setBlocked?(phoneE164: string, blocked: boolean): Promise<void>;
  /** Confirma a leitura (a cliente vê os tiques azuis). */
  markRead?(phoneE164: string, targets: MessageRef[]): Promise<void>;
  /** Liga (segundos) ou desliga (0) as mensagens temporárias da conversa. */
  setEphemeral?(phoneE164: string, seconds: number): Promise<void>;
  /** Envia uma localização (pino no mapa). */
  sendLocation?(phoneE164: string, loc: { lat: number; lng: number; name: string; address: string }, opts?: SendOptions): Promise<SendResult>;
  /** Leva para o celular do studio o que foi feito na conversa (fixar, arquivar, não lida, silenciar). */
  syncChat?(phoneE164: string, change: ChatChange, last: { ref: MessageRef; at: Date } | null): Promise<void>;
  /** Favorita (ou tira a estrela) também no celular do studio. */
  starMessage?(phoneE164: string, target: MessageRef, starred: boolean): Promise<void>;
  /** Fixa a mensagem para todos por tantos segundos (0 = desafixar). */
  pinMessage?(phoneE164: string, target: MessageRef, seconds: number): Promise<void>;
  /** Etiquetas do WhatsApp Business: criar/mudar/apagar e colocar/tirar de uma conversa. */
  saveLabel?(label: WaLabel): Promise<void>;
  setChatLabel?(phoneE164: string, labelId: string, add: boolean): Promise<void>;
  /** Baixa o arquivo de uma mensagem antiga (histórico) a partir do que foi guardado nela. */
  downloadStored?(mediaRef: string): Promise<Buffer>;
  /** Nome de um grupo (pelo identificador). */
  groupName?(groupId: string): Promise<string | null>;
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
  forwarded?: boolean;
  media?: { kind: MediaKind; mime: string; fileName: string; size: number; viewOnce?: boolean; round?: boolean };
}

/** Simulador: não fala com o WhatsApp. Serve para desenvolvimento e testes. */
export function createSimulatorProvider(): WhatsAppProvider & {
  sent: SimulatedSend[];
  typing: string[];
  reactions: { to: string; target: string; emoji: string }[];
  deleted: string[];
  /** Ações novas (editar, apagar para mim, bloquear, leitura, temporárias), para os testes conferirem. */
  ops: { op: string; to: string; target?: string; value?: unknown }[];
  failNext: boolean;
  /** Finge o WhatsApp desconectado (o envio falha com "WhatsApp desconectado."). */
  offline: boolean;
} {
  const provider = {
    name: 'simulador' as const,
    sent: [] as SimulatedSend[],
    typing: [] as string[],
    reactions: [] as { to: string; target: string; emoji: string }[],
    deleted: [] as string[],
    ops: [] as { op: string; to: string; target?: string; value?: unknown }[],
    failNext: false,
    offline: false,
    check() {
      if (provider.offline) throw new ProviderError('WhatsApp desconectado.');
      if (provider.failNext) {
        provider.failNext = false;
        throw new ProviderError('Falha simulada.');
      }
    },
    async sendText(to: string, text: string, opts?: SendOptions) {
      provider.check();
      provider.sent.push({ to, text, ...(opts?.quoted ? { quoted: opts.quoted.providerMessageId } : {}), ...(opts?.forwarded ? { forwarded: true } : {}) });
      if (opts?.ephemeral) provider.ops.push({ op: 'ephemeral-send', to, value: opts.ephemeral });
      const url = /https?:\/\/\S+/.exec(text)?.[0];
      return { providerMessageId: `sim-${randomUUID()}`, ...(url ? { linkPreview: { url, title: 'Prévia simulada', description: '' } } : {}) };
    },
    async sendMedia(to: string, m: OutboundMedia, opts?: SendOptions) {
      provider.check();
      provider.sent.push({ to, text: m.caption, ...(opts?.quoted ? { quoted: opts.quoted.providerMessageId } : {}), ...(opts?.forwarded ? { forwarded: true } : {}), media: { kind: m.kind, mime: m.mime, fileName: m.fileName, size: m.data.length, ...(m.viewOnce ? { viewOnce: true } : {}), ...(m.round ? { round: true } : {}), ...(m.gif ? { gif: true } : {}) } });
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
    async editMessage(to: string, target: MessageRef, text: string) {
      provider.check();
      provider.ops.push({ op: 'edit', to, target: target.providerMessageId, value: text });
    },
    async deleteForMe(to: string, target: MessageRef) {
      provider.ops.push({ op: 'delete-for-me', to, target: target.providerMessageId });
    },
    async setBlocked(to: string, blocked: boolean) {
      provider.check();
      provider.ops.push({ op: 'block', to, value: blocked });
    },
    async markRead(to: string, targets: MessageRef[]) {
      provider.ops.push({ op: 'read', to, value: targets.map((t) => t.providerMessageId) });
    },
    async setEphemeral(to: string, seconds: number) {
      provider.check();
      provider.ops.push({ op: 'ephemeral', to, value: seconds });
    },
    async groupName(groupId: string) {
      return `Grupo ${groupId.slice(0, 4)}`;
    },
    async sendLocation(to: string, loc: { lat: number; lng: number; name: string; address: string }) {
      provider.check();
      provider.sent.push({ to, text: `[localização] ${loc.lat},${loc.lng} ${loc.name}`.trim() });
      return { providerMessageId: `sim-${randomUUID()}` };
    },
    async syncChat(to: string, change: ChatChange, last: { ref: MessageRef; at: Date } | null) {
      provider.ops.push({ op: 'chat', to, value: change, ...(last ? { target: last.ref.providerMessageId } : {}) });
    },
    async starMessage(to: string, target: MessageRef, starred: boolean) {
      provider.ops.push({ op: 'star', to, target: target.providerMessageId, value: starred });
    },
    async pinMessage(to: string, target: MessageRef, seconds: number) {
      provider.ops.push({ op: 'pin', to, target: target.providerMessageId, value: seconds });
    },
    async saveLabel(label: WaLabel) {
      provider.ops.push({ op: 'label', to: '', target: label.id, value: label });
    },
    async setChatLabel(to: string, labelId: string, add: boolean) {
      provider.ops.push({ op: 'label-chat', to, target: labelId, value: add });
    },
    async downloadStored(mediaRef: string) {
      // Nos testes, o "ref" do histórico já é o arquivo em base64.
      return Buffer.from(mediaRef, 'base64');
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
        if (ev.kind === 'edit') return [{ kind: 'edit', targetId: String(ev.targetId), text: String(ev.text ?? '') }];
        if (ev.kind === 'star') return [{ kind: 'star', targetId: String(ev.targetId), starred: Boolean(ev.starred) }];
        if (ev.kind === 'pin') return [{ kind: 'pin', targetId: String(ev.targetId), seconds: Number(ev.seconds ?? 0) }];
        if (ev.kind === 'label')
          return [{ kind: 'label', labelId: String(ev.labelId), name: String(ev.name ?? ''), color: Number(ev.color ?? 0), deleted: Boolean(ev.deleted) }];
        if (ev.kind === 'label-chat') {
          const p = normalizePhone(String(ev.phone ?? ''));
          return p ? [{ kind: 'label-chat', phone: p, labelId: String(ev.labelId), add: ev.add !== false }] : [];
        }
        if (ev.kind === 'chat') {
          const p = normalizePhone(String(ev.phone ?? ''));
          if (!p) return [];
          return [
            {
              kind: 'chat',
              phone: p,
              ...(ev.pinned !== undefined ? { pinned: Boolean(ev.pinned) } : {}),
              ...(ev.archived !== undefined ? { archived: Boolean(ev.archived) } : {}),
              ...(ev.unread !== undefined ? { unread: Boolean(ev.unread) } : {}),
              ...(ev.mutedUntil !== undefined ? { mutedUntil: ev.mutedUntil === 'sempre' ? 'sempre' : ev.mutedUntil ? new Date(String(ev.mutedUntil)) : null } : {}),
            },
          ];
        }
        if (ev.kind === 'presence') {
          const p = normalizePhone(String(ev.phone ?? ''));
          return p
            ? [
                {
                  kind: 'presence',
                  phone: p,
                  typing: Boolean(ev.typing),
                  ...(ev.online !== undefined ? { online: Boolean(ev.online) } : {}),
                  ...(ev.lastSeen ? { lastSeen: new Date(String(ev.lastSeen)) } : {}),
                },
              ]
            : [];
        }
        // Grupo: "group" traz o identificador (…@g.us) e quem mandou.
        const groupId = typeof ev.group === 'string' && ev.group.endsWith('@g.us') ? ev.group : null;
        const phone = groupId ?? normalizePhone(String(ev.phone ?? ''));
        if (!phone) return [];
        // Nos testes, a mídia vem em base64 no próprio evento.
        const m = ev.media as { mime: string; fileName?: string; base64: string; type: MessageType } | undefined;
        return [
          {
            kind: 'message',
            phone,
            contactName: (ev.contactName as string) ?? null,
            providerMessageId: String(ev.providerMessageId ?? `sim-${randomUUID()}`),
            type: m?.type ?? (typeof ev.type === 'string' ? (ev.type as MessageType) : 'texto'),
            text: String(ev.text ?? ''),
            fromMe: Boolean(ev.fromMe),
            at: ev.at ? new Date(String(ev.at)) : new Date(),
            ...(ev.history ? { history: true } : {}),
            ...(groupId
              ? { group: { senderName: (ev.contactName as string) ?? null, senderPhone: normalizePhone(String(ev.phone ?? '')), participant: null } }
              : {}),
            ...(ev.gif ? { gif: true } : {}),
            ...(ev.forwarded ? { forwarded: true } : {}),
            ...(ev.viewOnce ? { viewOnce: true } : {}),
            ...(typeof ev.mediaRef === 'string' ? { mediaRef: ev.mediaRef } : {}),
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
