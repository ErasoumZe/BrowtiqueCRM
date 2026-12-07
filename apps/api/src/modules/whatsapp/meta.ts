import { createHmac, timingSafeEqual } from 'node:crypto';
import { normalizePhone, type MessageStatus, type MessageType } from '@browtique/shared';
import type { MetaConfig } from '../../config';
import { obj } from './baileys-format';
import { ProviderError, type InboundEvent, type WhatsAppProvider } from './provider';

export interface MetaOptions extends MetaConfig {
  fetchImpl?: typeof fetch;
}

const STATUS: Record<string, MessageStatus> = { sent: 'enviada', delivered: 'entregue', read: 'lida', failed: 'falhou' };

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Tipo e texto de uma mensagem do webhook da Meta. Reações ficam de fora. */
function readMetaMessage(m: Record<string, unknown>): { type: MessageType; text: string } | null {
  const type = String(m.type ?? '');
  switch (type) {
    case 'text':
      return { type: 'texto', text: String(obj(m.text).body ?? '') };
    case 'image':
      return { type: 'imagem', text: String(obj(m.image).caption ?? '') };
    case 'video':
      return { type: 'video', text: String(obj(m.video).caption ?? '') };
    case 'audio':
      return { type: 'audio', text: '' };
    case 'document':
      return { type: 'documento', text: String(obj(m.document).filename ?? obj(m.document).caption ?? '') };
    case 'sticker':
      return { type: 'figurinha', text: '' };
    case 'button':
      return { type: 'texto', text: String(obj(m.button).text ?? '') };
    case 'interactive': {
      const i = obj(m.interactive);
      return { type: 'texto', text: String(obj(i.button_reply).title ?? obj(i.list_reply).title ?? '') };
    }
    case 'reaction':
    case 'system':
      return null;
    default:
      return { type: 'outro', text: '' };
  }
}

const toDate = (ts: unknown) => {
  const n = Number(ts);
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000) : new Date();
};

/**
 * API oficial do WhatsApp (Meta Cloud API).
 * Pronta para ligar: basta trocar WHATSAPP_PROVIDER=meta e preencher as variáveis META_*.
 * Com a "coexistência", o que a equipe responde pelo app do celular chega como "smb_message_echoes".
 */
export function createMetaProvider(o: MetaOptions): WhatsAppProvider {
  const fetchImpl = o.fetchImpl ?? fetch;
  const base = `https://graph.facebook.com/${o.graphVersion}/${encodeURIComponent(o.phoneNumberId)}`;
  const auth = { Authorization: `Bearer ${o.accessToken}` };

  return {
    name: 'meta',

    async sendText(phoneE164, text) {
      const res = await fetchImpl(`${base}/messages`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: phoneE164.replace(/\D/g, ''),
          type: 'text',
          text: { body: text, preview_url: false },
        }),
      });
      const data = obj(await res.json().catch(() => ({})));
      const id = obj(list(data.messages)[0]).id;
      if (!res.ok || typeof id !== 'string') {
        const err = obj(data.error);
        // 131047: passou das 24h desde a última mensagem da cliente (só modelo aprovado pode iniciar).
        if (err.code === 131047) throw new ProviderError('Passaram 24h desde a última mensagem da cliente.');
        throw new ProviderError(`Meta respondeu ${res.status}: ${String(err.message ?? 'erro')}`);
      }
      return { providerMessageId: id };
    },

    verifyWebhook(query) {
      const q = obj(query);
      return q['hub.mode'] === 'subscribe' && q['hub.verify_token'] === o.verifyToken ? String(q['hub.challenge'] ?? '') : null;
    },

    verifySignature(rawBody, signature) {
      const expected = `sha256=${createHmac('sha256', o.appSecret).update(rawBody).digest('hex')}`;
      const a = Buffer.from(String(signature ?? ''));
      const b = Buffer.from(expected);
      return a.length === b.length && timingSafeEqual(a, b);
    },

    parseWebhook(body) {
      const out: InboundEvent[] = [];
      for (const entry of list(obj(body).entry)) {
        for (const change of list(obj(entry).changes)) {
          const c = obj(change);
          const value = obj(c.value);
          if (String(obj(value.metadata).phone_number_id ?? o.phoneNumberId) !== o.phoneNumberId) continue;
          const names = new Map(
            list(value.contacts).map((ct) => [String(obj(ct).wa_id), String(obj(obj(ct).profile).name ?? '')] as const),
          );

          // Mensagens que as clientes mandaram.
          for (const raw of list(value.messages)) {
            const m = obj(raw);
            const phone = normalizePhone(`+${String(m.from ?? '')}`);
            const content = readMetaMessage(m);
            if (!phone || !content || typeof m.id !== 'string') continue;
            out.push({
              kind: 'message',
              phone,
              contactName: names.get(String(m.from)) || null,
              providerMessageId: m.id,
              ...content,
              fromMe: false,
              at: toDate(m.timestamp),
            });
          }

          // Coexistência: respostas dadas pelo app do celular.
          for (const raw of list(value.message_echoes)) {
            const m = obj(raw);
            const phone = normalizePhone(`+${String(m.to ?? '')}`);
            const content = readMetaMessage(m);
            if (!phone || !content || typeof m.id !== 'string') continue;
            out.push({
              kind: 'message',
              phone,
              contactName: null,
              providerMessageId: m.id,
              ...content,
              fromMe: true,
              at: toDate(m.timestamp),
            });
          }

          for (const raw of list(value.statuses)) {
            const s = obj(raw);
            const status = STATUS[String(s.status)];
            if (typeof s.id === 'string' && status) out.push({ kind: 'status', providerMessageId: s.id, status });
          }
        }
      }
      return out;
    },

    async status() {
      try {
        const res = await fetchImpl(`${base}?fields=display_phone_number,verified_name`, { headers: auth });
        const data = obj(await res.json().catch(() => ({})));
        return res.ok
          ? { connected: true, detail: `API oficial conectada: ${String(data.verified_name ?? '')} ${String(data.display_phone_number ?? '')}`.trim() }
          : { connected: false, detail: `A Meta recusou o acesso (${res.status}). Confira o token.` };
      } catch {
        return { connected: false, detail: 'Não foi possível falar com a Meta.' };
      }
    },
  };
}
