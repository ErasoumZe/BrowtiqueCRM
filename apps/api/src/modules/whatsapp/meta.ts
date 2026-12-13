import { createHmac, timingSafeEqual } from 'node:crypto';
import { contactBody, locationBody, normalizePhone, type MessageStatus, type MessageType } from '@browtique/shared';
import type { MetaConfig } from '../../config';
import { obj } from './baileys-format';
import { ProviderError, type InboundEvent, type SendOptions, type WhatsAppProvider } from './provider';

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
    case 'contacts': {
      const c = obj(list(m.contacts)[0]);
      const phone = normalizePhone(`+${String(obj(list(c.phones)[0]).wa_id ?? obj(list(c.phones)[0]).phone ?? '')}`);
      const name = String(obj(c.name).formatted_name ?? 'Contato');
      return phone ? { type: 'contato', text: contactBody(name, phone) } : { type: 'outro', text: '' };
    }
    case 'location': {
      const l = obj(m.location);
      return { type: 'localizacao', text: locationBody(Number(l.latitude), Number(l.longitude), String(l.name ?? l.address ?? '')) };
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

  async function post(message: Record<string, unknown>, toE164?: string, opts?: SendOptions): Promise<{ providerMessageId: string }> {
    // Responder citando: a Meta só precisa do id da mensagem original.
    if (opts?.quoted) message = { ...message, context: { message_id: opts.quoted.providerMessageId } };
    const to = String(message.to ?? toE164 ?? '').replace(/\D/g, '');
    const res = await fetchImpl(`${base}/messages`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', ...message, to }),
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
  }

  /** Baixa a mídia recebida: pega a URL temporária pelo id e depois o arquivo (os dois pedem o token). */
  async function download(mediaId: string): Promise<Buffer> {
    const meta = await fetchImpl(`https://graph.facebook.com/${o.graphVersion}/${encodeURIComponent(mediaId)}`, { headers: auth });
    const url = obj(await meta.json().catch(() => ({}))).url;
    if (!meta.ok || typeof url !== 'string' || !url.startsWith('https://')) throw new ProviderError('Mídia não encontrada na Meta.');
    const file = await fetchImpl(url, { headers: auth });
    if (!file.ok) throw new ProviderError(`Falha ao baixar a mídia (${file.status}).`);
    return Buffer.from(await file.arrayBuffer());
  }

  /** Arquivo de uma mensagem do webhook (image, audio, video, document, sticker). */
  function mediaOf(m: Record<string, unknown>) {
    const part = obj(m[String(m.type)]);
    if (!['image', 'audio', 'video', 'document', 'sticker'].includes(String(m.type)) || typeof part.id !== 'string') return {};
    const id = part.id;
    const mime = String(part.mime_type ?? 'application/octet-stream').split(';')[0]!.trim();
    return { media: { mime, fileName: typeof part.filename === 'string' ? part.filename : null, load: () => download(id) } };
  }

  const quotedOf = (m: Record<string, unknown>) => {
    const id = obj(m.context).id;
    return typeof id === 'string' ? { quotedId: id } : {};
  };

  return {
    name: 'meta',

    async sendText(phoneE164, text, opts) {
      return post({ to: phoneE164, type: 'text', text: { body: text, preview_url: false } }, phoneE164, opts);
    },

    async sendChoice(phoneE164, question, options) {
      // Botões de resposta: até 3, título com no máximo 20 letras.
      return post(
        {
          type: 'interactive',
          interactive: {
            type: 'button',
            body: { text: question },
            action: { buttons: options.slice(0, 3).map((title, i) => ({ type: 'reply', reply: { id: `op${i + 1}`, title: title.slice(0, 20) } })) },
          },
        },
        phoneE164,
      );
    },

    async sendContact(phoneE164, contact, opts) {
      const first = contact.name.split(' ')[0] ?? contact.name;
      return post(
        {
          type: 'contacts',
          contacts: [
            {
              name: { formatted_name: contact.name, first_name: first },
              phones: [{ phone: contact.phone, wa_id: contact.phone.replace(/\D/g, ''), type: 'CELL' }],
            },
          ],
        },
        phoneE164,
        opts,
      );
    },

    async react(phoneE164, target, emoji) {
      await post({ type: 'reaction', reaction: { message_id: target.providerMessageId, emoji } }, phoneE164);
    },

    async sendMedia(phoneE164, m, opts) {
      // 1) sobe o arquivo para a Meta; 2) envia a mensagem apontando para ele.
      const form = new FormData();
      form.append('messaging_product', 'whatsapp');
      form.append('type', m.mime);
      form.append('file', new Blob([new Uint8Array(m.data)], { type: m.mime }), m.fileName);
      const up = await fetchImpl(`${base}/media`, { method: 'POST', headers: auth, body: form });
      const upData = obj(await up.json().catch(() => ({})));
      if (!up.ok || typeof upData.id !== 'string') {
        throw new ProviderError(`A Meta recusou o arquivo (${up.status}): ${String(obj(upData.error).message ?? 'erro')}`);
      }
      const type = { imagem: 'image', video: 'video', audio: 'audio', documento: 'document', figurinha: 'sticker' }[m.kind];
      const payload: Record<string, unknown> = { id: upData.id };
      if (m.caption && m.kind !== 'audio' && m.kind !== 'figurinha') payload.caption = m.caption;
      if (m.kind === 'documento') payload.filename = m.fileName;
      return post({ type, [type]: payload }, phoneE164, opts);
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
            if (m.type === 'reaction') {
              const r = obj(m.reaction);
              if (typeof r.message_id === 'string') {
                out.push({ kind: 'reaction', targetId: r.message_id, emoji: String(r.emoji ?? ''), fromMe: false });
              }
              continue;
            }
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
              ...mediaOf(m),
              ...quotedOf(m),
            });
          }

          // Coexistência: respostas dadas pelo app do celular.
          for (const raw of list(value.message_echoes)) {
            const m = obj(raw);
            if (m.type === 'reaction') {
              const r = obj(m.reaction);
              if (typeof r.message_id === 'string') {
                out.push({ kind: 'reaction', targetId: r.message_id, emoji: String(r.emoji ?? ''), fromMe: true });
              }
              continue;
            }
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
              ...mediaOf(m),
              ...quotedOf(m),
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
