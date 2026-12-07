import { randomUUID } from 'node:crypto';
import { normalizePhone, type MessageStatus, type MessageType, type WaProvider } from '@browtique/shared';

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

/** O que o sistema precisa de qualquer conexão com o WhatsApp. */
export interface WhatsAppProvider {
  readonly name: WaProvider;
  sendText(phoneE164: string, text: string): Promise<{ providerMessageId: string }>;
  parseWebhook(body: unknown): InboundEvent[];
  status(): Promise<{ connected: boolean; detail: string }>;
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
