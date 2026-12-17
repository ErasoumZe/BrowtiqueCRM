import { EDIT_WINDOW_MINUTES, parseCoordinates, type ChatMessage } from '@browtique/shared';
import { LocateFixed, MapPin, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { api, errorMessage } from '../../api';
import { Modal } from '../Modal';
import { Alert, Button, Field } from '../ui';

/** Editar o texto (ou a legenda) de uma mensagem enviada, até 15 minutos depois. */
export function EditMessageDialog({ message, onClose, onDone }: { message: ChatMessage; onClose: () => void; onDone: (m: ChatMessage) => void }) {
  const [text, setText] = useState(message.body);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    setError(null);
    try {
      onDone(await api<ChatMessage>(`/whatsapp/messages/${message.id}/edit`, { method: 'POST', body: { text } }));
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }
  return (
    <Modal title="Editar mensagem" onClose={onClose}>
      {error && <Alert>{error}</Alert>}
      <p className="mb-2 text-[13px] text-tinta/55">A cliente vê a mensagem trocada, com "Editada". Dá para editar até {EDIT_WINDOW_MINUTES} minutos depois de enviar.</p>
      <textarea
        autoFocus
        aria-label="Texto da mensagem"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={4}
        className="mb-4 w-full rounded-xl border border-linha bg-white px-3 py-2 text-[15px] outline-none focus:border-rosa"
      />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancelar
        </Button>
        <Button disabled={busy || !text.trim() || text.trim() === message.body} onClick={() => void save()}>
          Salvar
        </Button>
      </div>
    </Modal>
  );
}

/** Enquete: pergunta e de 2 a 12 opções; os votos voltam como mensagem com a opção escolhida. */
export function PollDialog({ conversationId, onClose, onSent }: { conversationId: string; onClose: () => void; onSent: (m: ChatMessage) => void }) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const filled = options.map((o) => o.trim()).filter(Boolean);
  async function send() {
    setBusy(true);
    setError(null);
    try {
      onSent(await api<ChatMessage>(`/whatsapp/conversations/${conversationId}/poll`, { method: 'POST', body: { question, options: filled } }));
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }
  return (
    <Modal title="Criar enquete" onClose={onClose}>
      {error && <Alert>{error}</Alert>}
      <Field label="Pergunta" autoFocus value={question} maxLength={255} onChange={(e) => setQuestion(e.target.value)} placeholder="Qual dia fica melhor?" />
      <p className="mb-1.5 text-[13px] font-medium text-tinta/70">Opções</p>
      <ul className="mb-3 space-y-2">
        {options.map((o, i) => (
          <li key={i} className="flex items-center gap-2">
            <input
              aria-label={`Opção ${i + 1}`}
              value={o}
              maxLength={100}
              onChange={(e) => setOptions(options.map((x, j) => (j === i ? e.target.value : x)))}
              placeholder={`Opção ${i + 1}`}
              className="h-10 min-w-0 flex-1 rounded-xl border border-linha bg-white px-3 text-[15px] outline-none focus:border-rosa"
            />
            {options.length > 2 && (
              <button type="button" aria-label={`Tirar opção ${i + 1}`} onClick={() => setOptions(options.filter((_, j) => j !== i))} className="rounded-lg p-1.5 text-tinta/50 hover:text-bordo">
                <X className="size-4" />
              </button>
            )}
          </li>
        ))}
      </ul>
      <Button variant="ghost" disabled={options.length >= 12} onClick={() => setOptions([...options, ''])}>
        <Plus className="size-4" /> Opção
      </Button>
      <p className="mt-3 text-[12px] text-tinta/50">A cliente escolhe uma opção; o voto aparece na conversa como mensagem.</p>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancelar
        </Button>
        <Button disabled={busy || !question.trim() || filled.length < 2} onClick={() => void send()}>
          Enviar enquete
        </Button>
      </div>
    </Modal>
  );
}

const STUDIO_KEY = 'browtique:localizacao-studio';
const STUDIO_DEFAULT = { name: 'Browtique', address: 'Rua Halfeld, 525 – loja 116, Galeria Comercial Solar – Centro, Juiz de Fora' };
type Place = { lat: number; lng: number; name: string; address: string };
function readStudio(): Place | null {
  try {
    const v = JSON.parse(localStorage.getItem(STUDIO_KEY) ?? 'null') as Place | null;
    return v && Number.isFinite(v.lat) && Number.isFinite(v.lng) ? v : null;
  } catch {
    return null;
  }
}

/**
 * Enviar localização (pino no mapa): a do studio (guardada neste computador), a localização atual
 * do aparelho ou um link do Google Maps / coordenadas coladas.
 */
export function LocationDialog({ conversationId, onClose, onSent }: { conversationId: string; onClose: () => void; onSent: (m: ChatMessage) => void }) {
  const studio = readStudio();
  const [text, setText] = useState('');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(studio ? { lat: studio.lat, lng: studio.lng } : null);
  const [name, setName] = useState(studio?.name ?? STUDIO_DEFAULT.name);
  const [address, setAddress] = useState(studio?.address ?? STUDIO_DEFAULT.address);
  const [remember, setRemember] = useState(!studio);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function paste(value: string) {
    setText(value);
    const c = parseCoordinates(value);
    if (c) setCoords(c);
  }
  function here() {
    setError(null);
    if (!navigator.geolocation) return setError('Este aparelho não informa a localização.');
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setCoords({ lat: Number(p.coords.latitude.toFixed(6)), lng: Number(p.coords.longitude.toFixed(6)) });
        setBusy(false);
      },
      () => {
        setError('Não deu para pegar a localização. Permita a localização no navegador ou cole um link do Google Maps.');
        setBusy(false);
      },
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  }
  async function send() {
    if (!coords) return;
    setBusy(true);
    setError(null);
    try {
      const place = { ...coords, name: name.trim(), address: address.trim() };
      const m = await api<ChatMessage>(`/whatsapp/conversations/${conversationId}/location`, { method: 'POST', body: place });
      if (remember) localStorage.setItem(STUDIO_KEY, JSON.stringify(place));
      onSent(m);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }
  return (
    <Modal title="Enviar localização" onClose={onClose}>
      {error && <Alert>{error}</Alert>}
      <div className="mb-3 flex flex-wrap gap-2">
        {studio && (
          <Button variant="ghost" onClick={() => (setCoords({ lat: studio.lat, lng: studio.lng }), setName(studio.name), setAddress(studio.address))}>
            <MapPin className="size-4" /> Localização do studio
          </Button>
        )}
        <Button variant="ghost" disabled={busy} onClick={here}>
          <LocateFixed className="size-4" /> Usar minha localização atual
        </Button>
      </div>
      <Field
        label="Ou cole um link do Google Maps (ou as coordenadas)"
        value={text}
        onChange={(e) => paste(e.target.value)}
        placeholder="https://maps.google.com/… ou -21.7615, -43.3496"
      />
      {text && !parseCoordinates(text) && <p className="-mt-2 mb-3 text-[12.5px] text-bordo">Não achei as coordenadas nesse texto. Abra o lugar no Google Maps e copie o link do navegador.</p>}
      <Field label="Nome do lugar" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
      <Field label="Endereço" value={address} maxLength={200} onChange={(e) => setAddress(e.target.value)} />
      <p className={`mb-3 text-[13px] ${coords ? 'text-tinta/70' : 'text-tinta/45'}`}>
        {coords ? (
          <>
            📍 {coords.lat}, {coords.lng} ·{' '}
            <a href={`https://www.google.com/maps?q=${coords.lat},${coords.lng}`} target="_blank" rel="noreferrer" className="text-bordo underline">
              conferir no mapa
            </a>
          </>
        ) : (
          'Escolha a localização acima.'
        )}
      </p>
      <label className="mb-4 flex items-center gap-2 text-[13.5px] text-tinta/70">
        <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="size-4 accent-bordo" />
        Guardar como localização do studio neste computador
      </label>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancelar
        </Button>
        <Button disabled={busy || !coords} onClick={() => void send()}>
          Enviar localização
        </Button>
      </div>
    </Modal>
  );
}
