import { contactBody, locationBody, normalizePhone, type MessageStatus, type MessageType } from '@browtique/shared';

type Json = Record<string, unknown>;
export const obj = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Tira os "envelopes" (mensagem temporária, ver uma vez, editada) e devolve o conteúdo real. */
function unwrap(message: Json): Json {
  let m = message;
  for (let i = 0; i < 4; i++) {
    const inner =
      obj(m.ephemeralMessage).message ??
      obj(m.viewOnceMessage).message ??
      obj(m.viewOnceMessageV2).message ??
      obj(m.viewOnceMessageV2Extension).message ??
      obj(m.documentWithCaptionMessage).message ??
      obj(m.editedMessage).message;
    if (!inner) break;
    m = obj(inner);
  }
  return m;
}

/**
 * Tipo e texto a partir do objeto "message" do Baileys.
 * Devolve null para o que não é mensagem de conversa (reação, apagar, enquete, avisos internos).
 */
export function readMessage(raw: unknown): { type: MessageType; text: string } | null {
  const message = unwrap(obj(raw));
  if (Object.keys(message).length === 0) return null;
  if (message.protocolMessage || message.reactionMessage || message.pollUpdateMessage) return null;
  if (typeof message.conversation === 'string') return { type: 'texto', text: message.conversation };
  if (message.extendedTextMessage) return { type: 'texto', text: String(obj(message.extendedTextMessage).text ?? '') };
  if (message.imageMessage) return { type: 'imagem', text: String(obj(message.imageMessage).caption ?? '') };
  if (message.videoMessage) return { type: 'video', text: String(obj(message.videoMessage).caption ?? '') };
  if (message.audioMessage) return { type: 'audio', text: '' };
  if (message.documentMessage) return { type: 'documento', text: String(obj(message.documentMessage).fileName ?? '') };
  if (message.stickerMessage) return { type: 'figurinha', text: '' };
  const contact = obj(message.contactMessage ?? obj(list(obj(message.contactsArrayMessage).contacts)[0]));
  if (typeof contact.vcard === 'string') {
    const waid = /waid=(\d+)/.exec(contact.vcard)?.[1] ?? /TEL[^:]*:([+\d\s()-]+)/.exec(contact.vcard)?.[1]?.replace(/\D/g, '');
    const phone = waid ? normalizePhone(`+${waid}`) : null;
    const name = String(contact.displayName ?? /FN:(.*)/.exec(contact.vcard)?.[1] ?? 'Contato').trim();
    return phone ? { type: 'contato', text: contactBody(name, phone) } : { type: 'outro', text: '' };
  }
  const loc = obj(message.locationMessage ?? message.liveLocationMessage);
  if (typeof loc.degreesLatitude === 'number') {
    return { type: 'localizacao', text: locationBody(loc.degreesLatitude, Number(loc.degreesLongitude), String(loc.name ?? loc.address ?? '')) };
  }
  // Só a chave de criptografia, sem conteúdo: não é mensagem.
  const keys = Object.keys(message).filter((k) => k !== 'messageContextInfo' && k !== 'senderKeyDistributionMessage');
  if (keys.length === 0) return null;
  return { type: 'outro', text: '' };
}

/** Id da mensagem citada (quando a cliente responde uma mensagem específica). */
export function quotedIdOf(raw: unknown): string | null {
  const message = unwrap(obj(raw));
  for (const part of Object.values(message)) {
    const id = obj(obj(part).contextInfo).stanzaId;
    if (typeof id === 'string' && id) return id;
  }
  return null;
}

/** Reação, "apagar para todos" ou edição: não viram mensagem nova, mexem numa que já existe. */
export function specialOf(
  raw: unknown,
):
  | { kind: 'reaction'; targetId: string; emoji: string }
  | { kind: 'revoke'; targetId: string }
  | { kind: 'edit'; targetId: string; text: string }
  | { kind: 'pin'; targetId: string; seconds: number }
  | null {
  const message = unwrap(obj(raw));
  // Fixar/desafixar para todos: tipo 1 fixa (pelo tempo em messageAddOnDurationInSecs), 2 desafixa.
  const pin = obj(message.pinInChatMessage);
  const pinId = obj(pin.key).id;
  if (typeof pinId === 'string') {
    const fixing = pin.type === 1 || pin.type === 'PIN_FOR_ALL';
    const secs = Number(obj(message.messageContextInfo).messageAddOnDurationInSecs ?? 0);
    return { kind: 'pin', targetId: pinId, seconds: fixing ? secs || 604_800 : 0 };
  }
  // Edição: protocolMessage do tipo MESSAGE_EDIT (14) com o conteúdo novo.
  const edit = obj(message.protocolMessage);
  const editId = obj(edit.key).id;
  if ((edit.type === 14 || edit.type === 'MESSAGE_EDIT') && typeof editId === 'string') {
    const content = readMessage(edit.editedMessage);
    return content ? { kind: 'edit', targetId: editId, text: content.text } : null;
  }
  const reaction = obj(message.reactionMessage);
  const reactionId = obj(reaction.key).id;
  if (typeof reactionId === 'string') return { kind: 'reaction', targetId: reactionId, emoji: String(reaction.text ?? '') };
  const protocol = obj(message.protocolMessage);
  const revokeId = obj(protocol.key).id;
  if ((protocol.type === 0 || protocol.type === 'REVOKE') && typeof revokeId === 'string') return { kind: 'revoke', targetId: revokeId };
  return null;
}

/** Tipo do arquivo e nome (quando houver) de uma mensagem com mídia. */
export function mediaInfo(raw: unknown): { mime: string; fileName: string | null } | null {
  const message = unwrap(obj(raw));
  const fallback: Record<string, string> = {
    imageMessage: 'image/jpeg',
    videoMessage: 'video/mp4',
    audioMessage: 'audio/ogg',
    documentMessage: 'application/octet-stream',
    stickerMessage: 'image/webp',
  };
  for (const key of Object.keys(fallback)) {
    const part = message[key];
    if (!part) continue;
    const p = obj(part);
    const mime = typeof p.mimetype === 'string' && p.mimetype ? p.mimetype.split(';')[0]!.trim() : fallback[key]!;
    return { mime, fileName: typeof p.fileName === 'string' && p.fileName ? p.fileName : null };
  }
  return null;
}

/** Status de entrega do WhatsApp (numérico ou em texto) para o do sistema. */
export const STATUS_MAP: Record<string, MessageStatus> = {
  SERVER_ACK: 'enviada',
  DELIVERY_ACK: 'entregue',
  READ: 'lida',
  PLAYED: 'lida',
  ERROR: 'falhou',
  '2': 'enviada',
  '3': 'entregue',
  '4': 'lida',
  '5': 'lida',
  '0': 'falhou',
};

/** Telefone a partir do JID de pessoa; grupos, canais e status do WhatsApp ficam de fora. */
export function phoneFromJid(jid: unknown): string | null {
  const value = String(jid ?? '');
  if (!value.endsWith('@s.whatsapp.net')) return null;
  return normalizePhone(`+${value.split('@')[0]!.split(':')[0]}`);
}

/** Prévia do link que veio no texto (título e descrição gerados por quem mandou). */
export function linkPreviewOf(raw: unknown): { url: string; title: string; description: string } | null {
  const ext = obj(unwrap(obj(raw)).extendedTextMessage);
  const url = String(ext.canonicalUrl ?? ext.matchedText ?? '');
  const title = String(ext.title ?? '');
  if (!url || !title) return null;
  return { url, title: title.slice(0, 300), description: String(ext.description ?? '').slice(0, 500) };
}

/** Encaminhada (o WhatsApp marca no contextInfo do conteúdo). */
export function isForwarded(raw: unknown): boolean {
  const message = unwrap(obj(raw));
  return Object.values(message).some((part) => obj(obj(part).contextInfo).isForwarded === true);
}

/** Foto ou vídeo de visualização única (vem embrulhada ou com a marca viewOnce). */
export function isViewOnce(raw: unknown): boolean {
  let m = obj(raw);
  for (let i = 0; i < 4; i++) {
    if (m.viewOnceMessage || m.viewOnceMessageV2 || m.viewOnceMessageV2Extension) return true;
    if (obj(m.imageMessage).viewOnce === true || obj(m.videoMessage).viewOnce === true) return true;
    const inner = obj(m.ephemeralMessage).message ?? obj(m.documentWithCaptionMessage).message;
    if (!inner) break;
    m = obj(inner);
  }
  return false;
}

/** Vídeo marcado como GIF (toca sozinho, sem som). */
export const isGif = (raw: unknown) => obj(unwrap(obj(raw)).videoMessage).gifPlayback === true;
