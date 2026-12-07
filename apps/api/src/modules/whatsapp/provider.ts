import { randomUUID } from 'node:crypto';
import {
  normalizePhone,
  type MessageStatus,
  type MessageType,
  type WaProvider,
  type WhatsAppConnection,
} from '@browtique/shared';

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
    }
  | { kind: 'status'; providerMessageId: string; status: MessageStatus };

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
  sendText(phoneE164: string, text: string): Promise<{ providerMessageId: string }>;
  parseWebhook(body: unknown): InboundEvent[];
  status(): Promise<{ connected: boolean; detail: string }>;
  live?: LiveConnection;
  /** Meta: responde o desafio de verificação (GET) do webhook; null se o token não confere. */
  verifyWebhook?(query: unknown): string | null;
  /** Meta: confere a assinatura X-Hub-Signature-256 do corpo cru. */
  verifySignature?(rawBody: Buffer, signature: unknown): boolean;
}

export class ProviderError extends Error {}

/** Simulador: não fala com o WhatsApp. Serve para desenvolvimento e testes. */
export function createSimulatorProvider(): WhatsAppProvider & { sent: { to: string; text: string }[]; failNext: boolean } {
  const provider = {
    name: 'simulador' as const,
    sent: [] as { to: string; text: string }[],
    failNext: false,
    async sendText(to: string, text: string) {
      if (provider.failNext) {
        provider.failNext = false;
        throw new ProviderError('Falha simulada.');
      }
      provider.sent.push({ to, text });
      return { providerMessageId: `sim-${randomUUID()}` };
    },
    parseWebhook(body: unknown): InboundEvent[] {
      const list = Array.isArray(body) ? body : [body];
      return list.flatMap((e): InboundEvent[] => {
        const ev = e as Record<string, unknown>;
        if (ev.kind === 'status') {
          return [{ kind: 'status', providerMessageId: String(ev.providerMessageId), status: ev.status as MessageStatus }];
        }
        const phone = normalizePhone(String(ev.phone ?? ''));
        if (!phone) return [];
        return [
          {
            kind: 'message',
            phone,
            contactName: (ev.contactName as string) ?? null,
            providerMessageId: String(ev.providerMessageId ?? `sim-${randomUUID()}`),
            type: 'texto',
            text: String(ev.text ?? ''),
            fromMe: Boolean(ev.fromMe),
            at: new Date(),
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
