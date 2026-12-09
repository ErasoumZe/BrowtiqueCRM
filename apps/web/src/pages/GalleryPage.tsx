import { GALLERY_ALBUMS, type GalleryPhoto } from '@browtique/shared';
import { Check, ChevronLeft, ChevronRight, Copy, Download, ImagePlus, Images, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { toPng } from '../components/dashboard/GallerySlideshow';
import { Modal, Select } from '../components/Modal';
import { Alert, Button, Empty, Field, PageTitle, ScrollRow } from '../components/ui';

const NEW_ALBUM = '__novo__';
const brDate = (iso: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short' }).format(new Date(iso));

/** Galeria do studio: fotos do espaço, eventos, trabalhos, equipe… Toda a equipe vê e envia. */
export function GalleryPage() {
  const { me } = useAuth();
  const [photos, setPhotos] = useState<GalleryPhoto[] | null>(null);
  const [album, setAlbum] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<File[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setPhotos(await api<GalleryPhoto[]>('/gallery'));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);
  useEffect(() => void load(), [load]);

  const albums = useMemo(() => {
    const used = new Set((photos ?? []).map((p) => p.album));
    return [...used].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [photos]);
  const shown = (photos ?? []).filter((p) => !album || p.album === album);

  function pick(files: FileList | File[] | null) {
    const imgs = [...(files ?? [])].filter((f) => f.type.startsWith('image/'));
    if (imgs.length) setPending(imgs);
  }
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    pick(e.dataTransfer.files);
  };

  return (
    <section
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      className="relative"
    >
      <PageTitle
        subtitle="Fotos do studio, eventos, trabalhos e equipe. Toda a equipe vê; dá para arrastar fotos para cá."
        actions={
          <Button onClick={() => input.current?.click()}>
            <ImagePlus className="size-4" /> Enviar fotos
          </Button>
        }
      >
        Galeria
      </PageTitle>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        hidden
        aria-label="Escolher fotos"
        onChange={(e) => {
          pick(e.target.files);
          e.target.value = '';
        }}
      />
      {error && <Alert>{error}</Alert>}

      {albums.length > 0 && (
        <ScrollRow label="Álbuns" className="mb-4">
          {['', ...albums].map((a) => (
            <button
              key={a || 'todas'}
              type="button"
              aria-pressed={album === a}
              onClick={() => setAlbum(a)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm font-medium whitespace-nowrap transition ${
                album === a ? 'bg-bordo text-white' : 'bg-tinta/[0.06] text-tinta/70 hover:bg-tinta/[0.1]'
              }`}
            >
              {a || 'Todas'}{' '}
              <span className="opacity-60">{a ? (photos ?? []).filter((p) => p.album === a).length : (photos ?? []).length}</span>
            </button>
          ))}
        </ScrollRow>
      )}

      {photos && shown.length === 0 ? (
        <Empty icon={<Images className="size-8" />}>
          <p>Nenhuma foto ainda.</p>
          <Button variant="ghost" onClick={() => input.current?.click()}>
            <ImagePlus className="size-4" /> Enviar as primeiras fotos
          </Button>
        </Empty>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {shown.map((p, i) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setOpen(i)}
              className="group relative aspect-square overflow-hidden rounded-2xl bg-offwhite ring-1 ring-linha/70"
              aria-label={`Abrir foto ${p.caption || p.album}`}
            >
              <img src={p.url} alt={p.caption || p.album} loading="lazy" className="size-full object-cover transition duration-500 ease-apple group-hover:scale-105" />
              {(p.caption || !album) && (
                <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/55 to-transparent px-2.5 pt-6 pb-1.5 text-left text-[12px] text-white">
                  {p.caption || p.album}
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-bordo/15 backdrop-blur-sm">
          <p className="rounded-2xl bg-white px-6 py-4 text-lg font-medium shadow-float">Solte as fotos para enviar</p>
        </div>
      )}

      {pending && (
        <UploadDialog
          files={pending}
          albums={albums}
          initialAlbum={album || albums[0] || 'Studio'}
          onClose={() => setPending(null)}
          onDone={async () => {
            setPending(null);
            await load();
          }}
        />
      )}

      {open !== null && shown[open] && (
        <Viewer
          photos={shown}
          index={open}
          onIndex={setOpen}
          canEdit={(p) => p.author?.id === me?.id || me?.role === 'admin'}
          onClose={() => setOpen(null)}
          onChanged={load}
        />
      )}
    </section>
  );
}

function AlbumPicker({ value, onChange, albums }: { value: string; onChange: (v: string) => void; albums: string[] }) {
  const options = [...new Set([...GALLERY_ALBUMS, ...albums])];
  const [custom, setCustom] = useState(!options.includes(value));
  return (
    <>
      <Select
        label="Álbum"
        value={custom ? NEW_ALBUM : value}
        onChange={(e) => {
          if (e.target.value === NEW_ALBUM) {
            setCustom(true);
            onChange('');
          } else {
            setCustom(false);
            onChange(e.target.value);
          }
        }}
      >
        {options.map((a) => (
          <option key={a} value={a}>
            {a}
          </option>
        ))}
        <option value={NEW_ALBUM}>Novo álbum…</option>
      </Select>
      {custom && <Field label="Nome do novo álbum" required maxLength={40} placeholder="ex.: Natal 2026" value={value} onChange={(e) => onChange(e.target.value)} />}
    </>
  );
}

function UploadDialog({
  files,
  albums,
  initialAlbum,
  onClose,
  onDone,
}: {
  files: File[];
  albums: string[];
  initialAlbum: string;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const [album, setAlbum] = useState(initialAlbum);
  const [caption, setCaption] = useState('');
  const [sent, setSent] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const previews = useMemo(() => files.slice(0, 8).map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);

  async function send() {
    if (!album.trim()) return setError('Escolha o álbum.');
    setBusy(true);
    setError(null);
    let failed = 0;
    for (const f of files) {
      const form = new FormData();
      form.append('album', album.trim());
      form.append('caption', caption.trim());
      form.append('file', f);
      const res = await fetch('/api/gallery', { method: 'POST', body: form, credentials: 'include' }).catch(() => null);
      if (!res?.ok) failed++;
      setSent((n) => n + 1);
    }
    setBusy(false);
    if (failed) setError(`${failed} ${failed === 1 ? 'foto não foi enviada' : 'fotos não foram enviadas'} (só JPG, PNG ou WebP, até 16 MB).`);
    else await onDone();
  }

  return (
    <Modal title={`Enviar ${files.length} ${files.length === 1 ? 'foto' : 'fotos'}`} onClose={busy ? () => {} : error ? () => void onDone() : onClose}>
      {error && <Alert>{error}</Alert>}
      <div className="mb-4 flex gap-1.5 overflow-hidden">
        {previews.map((u) => (
          <img key={u} src={u} alt="" className="size-14 shrink-0 rounded-xl object-cover" />
        ))}
        {files.length > 8 && <span className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-tinta/[0.06] text-sm">+{files.length - 8}</span>}
      </div>
      <AlbumPicker value={album} onChange={setAlbum} albums={albums} />
      <Field label="Legenda (opcional)" maxLength={200} placeholder="ex.: Inauguração da sala nova" value={caption} onChange={(e) => setCaption(e.target.value)} />
      <Button className="w-full" disabled={busy} onClick={() => void (error ? onDone() : send())}>
        {busy ? `Enviando ${sent} de ${files.length}…` : error ? 'Ok' : 'Enviar'}
      </Button>
    </Modal>
  );
}

function Viewer({
  photos,
  index,
  onIndex,
  canEdit,
  onClose,
  onChanged,
}: {
  photos: GalleryPhoto[];
  index: number;
  onIndex: (i: number) => void;
  canEdit: (p: GalleryPhoto) => boolean;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const p = photos[index]!;
  const [copied, setCopied] = useState<'idle' | 'ok' | 'erro'>('idle');
  const [caption, setCaption] = useState(p.caption);
  const [album, setAlbum] = useState(p.album);
  const [error, setError] = useState<string | null>(null);
  const editable = canEdit(p);
  const go = useCallback((d: number) => onIndex((index + d + photos.length) % photos.length), [index, photos.length, onIndex]);

  useEffect(() => {
    setCopied('idle');
    setCaption(p.caption);
    setAlbum(p.album);
    setError(null);
  }, [p]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select')) return;
      if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, onClose]);

  async function copy() {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': toPng(p.url) })]);
      setCopied('ok');
    } catch {
      setCopied('erro');
    }
  }
  async function save() {
    try {
      await api(`/gallery/${p.id}`, { method: 'PATCH', body: { caption, album } });
      await onChanged();
    } catch (err) {
      setError(errorMessage(err));
    }
  }
  async function remove() {
    if (!window.confirm('Apagar esta foto da galeria?')) return;
    try {
      await api(`/gallery/${p.id}`, { method: 'DELETE' });
      onClose();
      await onChanged();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const round = 'flex size-10 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur transition hover:bg-white/25';
  return (
    <div role="dialog" aria-modal="true" aria-label="Foto da galeria" className="fixed inset-0 z-50 flex flex-col bg-black/90">
      <div className="flex items-center gap-2 p-3 text-white">
        <p className="min-w-0 flex-1 truncate text-sm">
          <span className="font-medium">{p.album}</span> · {index + 1} de {photos.length} · {brDate(p.createdAt)}
          {p.author && <span className="opacity-60"> · enviada por {p.author.name.split(' ')[0]}</span>}
        </p>
        <button type="button" onClick={() => void copy()} className={round} aria-label="Copiar foto" title="Copiar (depois é só colar no chat)">
          {copied === 'ok' ? <Check className="size-5" /> : <Copy className="size-5" />}
        </button>
        <a href={p.url} download={`browtique-${p.id.slice(0, 8)}.jpg`} className={round} aria-label="Baixar foto" title="Baixar">
          <Download className="size-5" />
        </a>
        {editable && (
          <button type="button" onClick={() => void remove()} className={round} aria-label="Apagar foto" title="Apagar">
            <Trash2 className="size-5" />
          </button>
        )}
        <button type="button" onClick={onClose} className={round} aria-label="Fechar">
          <X className="size-5" />
        </button>
      </div>
      {copied !== 'idle' && (
        <p role="status" className="mx-auto rounded-full bg-white/15 px-3 py-1 text-sm text-white">
          {copied === 'ok' ? 'Copiada! Cole no chat com Ctrl+V' : 'Não deu para copiar neste navegador; use Baixar'}
        </p>
      )}
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 py-2 sm:px-16">
        <img src={p.url} alt={p.caption || p.album} className="max-h-full max-w-full rounded-lg object-contain" />
        {photos.length > 1 && (
          <>
            <button type="button" onClick={() => go(-1)} className={`${round} absolute left-3 top-1/2 -translate-y-1/2`} aria-label="Foto anterior">
              <ChevronLeft className="size-6" />
            </button>
            <button type="button" onClick={() => go(1)} className={`${round} absolute right-3 top-1/2 -translate-y-1/2`} aria-label="Próxima foto">
              <ChevronRight className="size-6" />
            </button>
          </>
        )}
      </div>
      <div className="mx-auto w-full max-w-xl p-3">
        {error && <p className="mb-2 text-sm text-rose-300">{error}</p>}
        {editable ? (
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={caption}
              maxLength={200}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Legenda"
              aria-label="Legenda"
              className="h-10 min-w-0 flex-1 rounded-full bg-white/10 px-4 text-sm text-white outline-none placeholder:text-white/40 focus:bg-white/15"
            />
            <input
              value={album}
              maxLength={40}
              onChange={(e) => setAlbum(e.target.value)}
              aria-label="Álbum"
              list="galeria-albuns"
              className="h-10 w-36 rounded-full bg-white/10 px-4 text-sm text-white outline-none focus:bg-white/15"
            />
            <datalist id="galeria-albuns">
              {[...new Set([...GALLERY_ALBUMS, ...photos.map((x) => x.album)])].map((a) => (
                <option key={a} value={a} />
              ))}
            </datalist>
            {(caption !== p.caption || album !== p.album) && album.trim() && (
              <button type="button" onClick={() => void save()} className="h-10 rounded-full bg-white px-4 text-sm font-medium text-bordo">
                Salvar
              </button>
            )}
          </div>
        ) : (
          p.caption && <p className="text-center text-white">{p.caption}</p>
        )}
      </div>
    </div>
  );
}
