import {
  formatPhone,
  parseContactBody,
  parseLocationBody,
  type ChatMessage,
  type ClientList,
  type Conversation,
} from '@browtique/shared';
import { MapPin, MessageCircle, Plus, UserRound } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { api, errorMessage, upload } from '../../api';
import { useAuth } from '../../auth';
import { maskPhone } from '../../masks';
import { Modal } from '../Modal';
import { Alert, Button, Field, SearchField } from '../ui';

/** Cartão de contato dentro da bolha, com "Conversar" (abre ou cria a conversa). */
export function ContactCard({ m }: { m: ChatMessage }) {
  const navigate = useNavigate();
  const contact = parseContactBody(m.body);
  const out = m.direction === 'out';
  if (!contact) return null;
  async function open() {
    const c = await api<Conversation>('/whatsapp/conversations', { method: 'POST', body: { phone: contact!.phone } });
    void navigate(`/whatsapp/${c.id}`);
  }
  return (
    <div className="-mx-1 mb-1 w-64 max-w-full">
      <div className="flex items-center gap-3 px-1 py-1.5">
        <span className={`flex size-10 shrink-0 items-center justify-center rounded-full ${out ? 'bg-white/15' : 'bg-tinta/[0.08]'}`}>
          <UserRound className="size-5 opacity-70" />
        </span>
        <span className="min-w-0">
          <span className="block truncate font-semibold">{contact.name}</span>
          <span className={`block text-sm ${out ? 'text-white/70' : 'text-tinta/55'}`}>{formatPhone(contact.phone)}</span>
        </span>
      </div>
      <button
        type="button"
        onClick={() => void open()}
        className={`mt-1 flex w-full items-center justify-center gap-1.5 border-t py-2 text-sm font-medium ${out ? 'border-white/20 text-white' : 'border-linha text-bordo'}`}
      >
        <MessageCircle className="size-4" /> Conversar
      </button>
    </div>
  );
}

/** Localização dentro da bolha, com link para o mapa. */
export function LocationCard({ m }: { m: ChatMessage }) {
  const loc = parseLocationBody(m.body);
  const out = m.direction === 'out';
  if (!loc) return null;
  return (
    <a
      href={`https://www.google.com/maps?q=${loc.lat},${loc.lng}`}
      target="_blank"
      rel="noreferrer"
      className={`-mx-1 mb-1 flex w-64 max-w-full items-center gap-3 rounded-xl px-2 py-2.5 ${out ? 'bg-white/10' : 'bg-fundo'}`}
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#e0245e]/15 text-[#e0245e]">
        <MapPin className="size-5" />
      </span>
      <span className="min-w-0">
        <span className="block truncate font-semibold">{loc.label || 'Localização'}</span>
        <span className={`block text-sm underline ${out ? 'text-white/70' : 'text-tinta/55'}`}>Abrir no mapa</span>
      </span>
    </a>
  );
}

/** Enviar cartão de contato: busca nas clientes (se tiver acesso) ou digita nome e telefone. */
export function ContactDialog({ conversationId, onClose, onSent }: { conversationId: string; onClose: () => void; onSent: (m: ChatMessage) => void }) {
  const { me } = useAuth();
  const canSearch = me?.screens.some((s) => s === 'clientes' || s === 'agenda');
  const [q, setQ] = useState('');
  const [results, setResults] = useState<ClientList['items']>([]);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!canSearch || q.trim().length < 2) return setResults([]);
    const t = setTimeout(() => {
      api<ClientList>(`/clients?q=${encodeURIComponent(q)}`).then((r) => setResults(r.items.slice(0, 6)), () => {});
    }, 250);
    return () => clearTimeout(t);
  }, [q, canSearch]);

  async function send(e?: FormEvent, contact = { name, phone }) {
    e?.preventDefault();
    setError(null);
    try {
      onSent(await api<ChatMessage>(`/whatsapp/conversations/${conversationId}/contact`, { method: 'POST', body: contact }));
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Modal title="Enviar contato" onClose={onClose}>
      {error && <Alert>{error}</Alert>}
      {canSearch && (
        <>
          <SearchField placeholder="Buscar cliente pelo nome ou telefone" aria-label="Buscar cliente" value={q} onChange={(e) => setQ(e.target.value)} />
          {results.length > 0 && (
            <ul className="mb-5 list-card">
              {results.map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => void send(undefined, { name: c.name, phone: c.phone })} className="flex w-full items-center gap-3 px-4 py-3 text-left">
                    <UserRound className="size-5 text-tinta/40" />
                    <span className="flex-1">
                      <span className="block font-medium">{c.name}</span>
                      <span className="block text-sm text-tinta/50">{formatPhone(c.phone)}</span>
                    </span>
                    <span className="text-sm font-medium text-bordo">Enviar</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="mb-3 text-[13px] font-medium text-tinta/60">Ou digite</p>
        </>
      )}
      <form onSubmit={send}>
        <Field label="Nome" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Yara (design)" />
        <Field label="Telefone" required inputMode="tel" value={phone} onChange={(e) => setPhone(maskPhone(e.target.value))} />
        <Button type="submit" size="lg" className="w-full">
          Enviar contato
        </Button>
      </form>
    </Modal>
  );
}

/** Foto → figurinha do WhatsApp (WebP 512×512, até ~100 KB), feita no próprio navegador. */
export async function imageToSticker(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Não deu para abrir a imagem.'));
      i.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    const scale = Math.min(512 / img.width, 512 / img.height);
    const w = img.width * scale;
    const h = img.height * scale;
    ctx.drawImage(img, (512 - w) / 2, (512 - h) / 2, w, h);
    for (const quality of [0.9, 0.75, 0.6, 0.45, 0.3]) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
      if (!blob || blob.type !== 'image/webp') throw new Error('Este navegador não cria figurinhas (WebP).');
      if (blob.size <= 100 * 1024) return blob;
    }
    throw new Error('A imagem ficou grande demais para virar figurinha.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Aba de figurinhas: criar a partir de foto e reenviar as recentes. */
export function StickerPanel({ conversationId, onSent, onError }: { conversationId: string; onSent: (m: ChatMessage) => void; onError: (msg: string) => void }) {
  const [list, setList] = useState<{ messageId: string; url: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    api<{ messageId: string; url: string }[]>('/whatsapp/stickers').then(setList, () => setList([]));
  }, []);

  async function create(file: File) {
    setBusy(true);
    try {
      const blob = await imageToSticker(file);
      const form = new FormData();
      form.append('file', blob, 'figurinha.webp');
      onSent(await upload<ChatMessage>(`/whatsapp/conversations/${conversationId}/sticker`, form));
    } catch (err) {
      onError(err instanceof Error ? err.message : errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  async function resend(messageId: string) {
    try {
      onSent(await api<ChatMessage>(`/whatsapp/conversations/${conversationId}/sticker`, { method: 'POST', body: { messageId } }));
    } catch (err) {
      onError(errorMessage(err));
    }
  }

  return (
    <div className="grid max-h-60 grid-cols-4 gap-1.5 overflow-y-auto p-0.5">
      <button
        type="button"
        disabled={busy}
        onClick={() => input.current?.click()}
        className="flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-linha text-xs font-medium text-tinta/55 hover:border-rosa hover:text-bordo disabled:opacity-50"
      >
        <Plus className="size-5" /> {busy ? 'Criando…' : 'Nova figurinha'}
      </button>
      <input ref={input} type="file" hidden accept="image/*" aria-label="Escolher foto da figurinha" onChange={(e) => e.target.files?.[0] && void create(e.target.files[0])} />
      {list?.map((s) => (
        <button key={s.messageId} type="button" onClick={() => void resend(s.messageId)} aria-label="Enviar figurinha" className="aspect-square rounded-xl p-1 hover:bg-rosa-claro/20">
          <img src={s.url} alt="" loading="lazy" className="size-full object-contain" />
        </button>
      ))}
      {list && list.length === 0 && <p className="col-span-3 self-center text-xs text-tinta/45">As figurinhas que chegarem nas conversas aparecem aqui.</p>}
    </div>
  );
}
