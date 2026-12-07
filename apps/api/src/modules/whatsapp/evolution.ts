import { obj, phoneFromJid, readMessage, STATUS_MAP } from './baileys-format';
import { ProviderError, type InboundEvent, type WhatsAppProvider } from './provider';

export interface EvolutionOptions {
  url: string;
  apiKey: string;
  instance: string;
  fetchImpl?: typeof fetch;
}

/**
 * Conector da Evolution API (v2, integração WHATSAPP-BAILEYS).
 * Usar só com chip de teste: a conexão não oficial pode levar ao banimento do número.
 */
export function createEvolutionProvider(o: EvolutionOptions): WhatsAppProvider {
  const fetchImpl = o.fetchImpl ?? fetch;
  const base = o.url.replace(/\/$/, '');
  const headers = { apikey: o.apiKey, 'Content-Type': 'application/json' };

  return {
    name: 'evolution',

    async sendText(phoneE164, text) {
      const res = await fetchImpl(`${base}/message/sendText/${encodeURIComponent(o.instance)}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ number: phoneE164.replace(/^\+/, ''), text }),
      });
      const data = obj(await res.json().catch(() => ({})));
      const id = obj(data.key).id;
      if (!res.ok || typeof id !== 'string') {
        throw new ProviderError(`Evolution respondeu ${res.status}.`);
      }
      return { providerMessageId: id };
    },

    async sendMedia() {
      throw new ProviderError('A conexão pela Evolution API ainda não envia arquivos.');
    },

    parseWebhook(body) {
      const payload = obj(body);
      const event = String(payload.event ?? '').toLowerCase().replace(/_/g, '.');
      const items = Array.isArray(payload.data) ? payload.data : [payload.data];
      const out: InboundEvent[] = [];

      for (const raw of items) {
        const data = obj(raw);
        if (event === 'messages.upsert') {
          const key = obj(data.key);
          const phone = phoneFromJid(String(key.remoteJid ?? '').endsWith('@lid') ? key.remoteJidAlt : key.remoteJid);
          const id = key.id;
          const content = readMessage(data.message);
          if (!phone || typeof id !== 'string' || !content) continue;
          const { type, text } = content;
          const ts = Number(data.messageTimestamp);
          out.push({
            kind: 'message',
            phone,
            contactName: typeof data.pushName === 'string' && data.pushName ? data.pushName : null,
            providerMessageId: id,
            type,
            text,
            fromMe: key.fromMe === true,
            at: Number.isFinite(ts) && ts > 0 ? new Date(ts * 1000) : new Date(),
          });
        } else if (event === 'messages.update') {
          const id = data.keyId ?? obj(data.key).id;
          const status = STATUS_MAP[String(data.status ?? obj(data.update).status ?? '')];
          if (typeof id === 'string' && status) out.push({ kind: 'status', providerMessageId: id, status });
        }
      }
      return out;
    },

    async status() {
      try {
        const res = await fetchImpl(`${base}/instance/connectionState/${encodeURIComponent(o.instance)}`, { headers });
        const state = String(obj(obj(await res.json()).instance).state ?? '');
        return state === 'open'
          ? { connected: true, detail: 'Evolution API conectada.' }
          : { connected: false, detail: `Evolution API: ${state || 'sem resposta'}. Leia o QR Code no painel da Evolution.` };
      } catch {
        return { connected: false, detail: 'Não foi possível falar com a Evolution API.' };
      }
    },
  };
}
