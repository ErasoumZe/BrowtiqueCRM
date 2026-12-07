import { PHOTO_KINDS, type Appointment, type Photo, type PhotoKind } from '@browtique/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage, upload } from '../../api';
import { formatNumericDate } from '../../catalog';
import { Select } from '../Modal';
import { Alert, Button } from '../ui';

const KIND_LABELS: Record<PhotoKind, string> = { antes: 'Antes', depois: 'Depois' };

export function PhotoSection({
  clientId,
  photos,
  onChange,
}: {
  clientId: string;
  photos: Photo[];
  onChange: (photos: Photo[]) => void;
}) {
  const [kind, setKind] = useState<PhotoKind>('antes');
  const [appointmentId, setAppointmentId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Só quem vê a agenda ou os clientes recebe a lista; sem ela, a foto fica sem atendimento.
    api<Appointment[]>(`/clients/${clientId}/appointments`)
      .then((list) => setAppointments(list.filter((a) => a.status !== 'cancelado')))
      .catch(() => setAppointments([]));
  }, [clientId]);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!file) return setError('Escolha uma foto.');
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('kind', kind);
      if (appointmentId) form.append('appointmentId', appointmentId);
      form.append('file', file);
      const photo = await upload<Photo>(`/clients/${clientId}/photos`, form);
      onChange([photo, ...photos]);
      setFile(null);
      (e.target as HTMLFormElement).reset();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(photo: Photo) {
    if (!window.confirm('Apagar esta foto? Não dá para desfazer.')) return;
    try {
      await api(photo.url.replace(/^\/api/, ''), { method: 'DELETE' });
      onChange(photos.filter((p) => p.id !== photo.id));
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <>
      <form onSubmit={send} className="mb-4 rounded-xl bg-white p-4 ring-1 ring-linha md:p-6">
        {error && <Alert>{error}</Alert>}
        <div className="grid gap-x-4 sm:grid-cols-2">
          <Select label="Tipo da foto" value={kind} onChange={(e) => setKind(e.target.value as PhotoKind)}>
            {PHOTO_KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </Select>
          <Select label="Atendimento (opcional)" value={appointmentId} onChange={(e) => setAppointmentId(e.target.value)}>
            <option value="">Sem atendimento</option>
            {appointments.map((a) => (
              <option key={a.id} value={a.id}>
                {formatNumericDate(a.date)} · {a.service.name}
              </option>
            ))}
          </Select>
        </div>
        <label className="mb-4 block cursor-pointer rounded-xl border border-dashed border-dourado bg-offwhite p-5 text-center text-sm">
          <span className="font-medium text-bordo">{file ? file.name : 'Tirar foto ou escolher arquivo'}</span>
          <span className="mt-1 block text-xs text-preto/50">JPG, PNG ou WebP até 10 MB</span>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture="environment"
            className="sr-only"
            aria-label="Foto"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>
        <Button type="submit" disabled={busy || !file}>
          {busy ? 'Enviando…' : 'Enviar foto'}
        </Button>
      </form>

      {photos.length === 0 ? (
        <p className="text-sm text-preto/60">Nenhuma foto ainda.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photos.map((p) => (
            <li key={p.id} className="overflow-hidden rounded-xl bg-white ring-1 ring-linha">
              <a href={p.url} target="_blank" rel="noreferrer">
                <img src={p.url} alt={`Foto de ${KIND_LABELS[p.kind].toLowerCase()}`} loading="lazy" className="aspect-square w-full object-cover" />
              </a>
              <div className="flex items-center justify-between gap-2 p-2 text-xs">
                <span>
                  <span className="font-medium">{KIND_LABELS[p.kind]}</span>
                  <span className="block text-preto/60">
                    {p.appointment
                      ? `${formatNumericDate(p.appointment.date)} · ${p.appointment.service}`
                      : formatNumericDate(p.createdAt.slice(0, 10))}
                  </span>
                </span>
                <button type="button" onClick={() => void remove(p)} className="text-bordo hover:underline">
                  Apagar
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
