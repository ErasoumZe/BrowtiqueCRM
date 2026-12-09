import type { Professional } from '@browtique/shared';
import { Camera, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { api, errorMessage } from '../../api';
import { Initials } from '../ui';

/** Foto da profissional (ou as iniciais), como no topo das colunas da agenda antiga. */
export function ProfessionalAvatar({ name, photoUrl, className = 'size-7 text-[11px]' }: { name: string; photoUrl: string | null; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!photoUrl || failed) return <Initials name={name} className={className} />;
  return <img src={photoUrl} alt="" onError={() => setFailed(true)} className={`${className} shrink-0 rounded-full object-cover`} />;
}

/** Trocar ou tirar a foto da profissional (tela Serviços e horários). */
export function ProfessionalPhotoField({ professional, onChanged }: { professional: Professional; onChanged: (p: Professional) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Muda a URL depois de trocar a foto, para o navegador não mostrar a antiga do cache.
  const [version, setVersion] = useState(0);

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch(`/api/professionals/${professional.id}/photo`, { method: 'POST', body: form, credentials: 'include' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message ?? 'Não deu para enviar a foto.');
      setVersion((v) => v + 1);
      onChanged(data as Professional);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    try {
      onChanged(await api<Professional>(`/professionals/${professional.id}/photo`, { method: 'DELETE' }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const url = professional.photoUrl ? `${professional.photoUrl}?v=${version}` : null;
  return (
    <div className="mb-4 flex items-center gap-4">
      <ProfessionalAvatar key={url ?? 'sem'} name={professional.name} photoUrl={url} className="size-16 text-lg" />
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => input.current?.click()}
          className="inline-flex h-9 items-center gap-1.5 rounded-full bg-tinta/[0.06] px-3.5 text-sm font-medium transition hover:bg-tinta/[0.1] disabled:opacity-50"
        >
          <Camera className="size-4" /> {professional.photoUrl ? 'Trocar foto' : 'Colocar foto'}
        </button>
        {professional.photoUrl && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void remove()}
            className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm text-bordo hover:bg-bordo/[0.06] disabled:opacity-50"
          >
            <Trash2 className="size-4" /> Tirar
          </button>
        )}
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void upload(f);
            e.target.value = '';
          }}
        />
        {error && <p className="w-full text-sm text-bordo">{error}</p>}
        <p className="w-full text-xs text-tinta/45">Aparece no topo da coluna dela na agenda.</p>
      </div>
    </div>
  );
}
