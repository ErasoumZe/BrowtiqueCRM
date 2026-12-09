import type { DashboardData } from '@browtique/shared';
import { Check, ChevronLeft, ChevronRight, Copy, Lock, Pause, Play } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';

type Photo = NonNullable<DashboardData['photos']>[number];
const INTERVAL_MS = 6000;
const PAUSE_KEY = 'browtique:galeria-pausada';

/** Converte a foto em PNG (o formato que a área de transferência aceita em todos os navegadores). */
export async function toPng(url: string): Promise<Blob> {
  const blob = await (await fetch(url, { credentials: 'include' })).blob();
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('png'))), 'image/png'));
}

/**
 * Galeria do início como o fundo de tela do Windows: as fotos trocam sozinhas, com anterior, próxima,
 * pausar e copiar (para colar no chat e mandar para uma cliente). Só copia foto de quem autorizou o uso da imagem.
 */
export function GallerySlideshow({ photos }: { photos: Photo[] }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(() => localStorage.getItem(PAUSE_KEY) === '1');
  const [hover, setHover] = useState(false);
  const [copy, setCopy] = useState<'idle' | 'ok' | 'erro'>('idle');
  const n = photos.length;
  const photo = photos[index % n]!;

  useEffect(() => {
    if (paused || hover || n < 2) return;
    const t = window.setTimeout(() => setIndex((i) => (i + 1) % n), INTERVAL_MS);
    return () => window.clearTimeout(t);
  }, [index, paused, hover, n]);

  // Pré-carrega a próxima para a troca ficar suave.
  useEffect(() => {
    if (n > 1) new Image().src = photos[(index + 1) % n]!.url;
  }, [index, n, photos]);

  useEffect(() => setCopy('idle'), [index]);

  const go = (d: number) => setIndex((i) => (i + d + n) % n);
  const togglePause = () => {
    localStorage.setItem(PAUSE_KEY, paused ? '0' : '1');
    setPaused(!paused);
  };

  async function copyImage() {
    try {
      // O ClipboardItem precisa ser criado já no clique (Safari); o PNG fica pronto depois.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': toPng(photo.url) })]);
      setCopy('ok');
    } catch {
      setCopy('erro');
    }
  }

  const btn = 'flex size-8 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur transition hover:bg-black/60';
  return (
    <div
      className="group relative min-h-0 flex-1 overflow-hidden rounded-xl bg-offwhite"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      aria-roledescription="carrossel"
      aria-label="Galeria de antes e depois"
    >
      {photos.map((p, i) => (
        <img
          key={p.id}
          src={i === index % n || i === (index + 1) % n ? p.url : undefined}
          alt={i === index % n ? `${p.clientName}, ${p.kind}` : ''}
          aria-hidden={i !== index % n}
          className={`absolute inset-0 size-full object-cover transition-opacity duration-1000 ease-apple ${i === index % n ? 'opacity-100' : 'opacity-0'}`}
        />
      ))}

      {/* Nome da cliente e contador, embaixo. */}
      <Link
        to={photo.clientId ? `/ficha-clinica/${photo.clientId}` : '/galeria'}
        className="privado absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 bg-gradient-to-t from-black/60 to-transparent px-3 pt-8 pb-2 text-white"
        title={photo.clientId ? 'Abrir a ficha da cliente' : 'Abrir a galeria'}
      >
        <span className="min-w-0 truncate text-[12.5px] font-medium">
          {photo.clientName} {photo.kind !== 'studio' && <span className="font-normal opacity-75">· {photo.kind}</span>}
        </span>
        <span className="shrink-0 text-[11px] tabular-nums opacity-75">
          {(index % n) + 1}/{n}
        </span>
      </Link>

      {n > 1 && (
        <>
          <button type="button" aria-label="Foto anterior" onClick={() => go(-1)} className={`${btn} absolute top-1/2 left-2 -translate-y-1/2 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100`}>
            <ChevronLeft className="size-4" />
          </button>
          <button type="button" aria-label="Próxima foto" onClick={() => go(1)} className={`${btn} absolute top-1/2 right-2 -translate-y-1/2 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100`}>
            <ChevronRight className="size-4" />
          </button>
        </>
      )}

      <div className="absolute top-2 right-2 flex gap-1.5">
        {photo.consent ? (
          <button type="button" onClick={() => void copyImage()} aria-label="Copiar foto" title="Copiar a foto (depois é só colar no chat)" className={btn}>
            {copy === 'ok' ? <Check className="size-4" /> : <Copy className="size-4" />}
          </button>
        ) : (
          <span className={`${btn} cursor-help`} title="Sem autorização de imagem: não dá para copiar. A cliente autoriza na ficha clínica." aria-label="Sem autorização de imagem">
            <Lock className="size-3.5" />
          </span>
        )}
        {n > 1 && (
          <button type="button" onClick={togglePause} aria-label={paused ? 'Continuar a troca das fotos' : 'Pausar a troca das fotos'} title={paused ? 'Continuar' : 'Pausar'} className={btn}>
            {paused ? <Play className="size-4" /> : <Pause className="size-4" />}
          </button>
        )}
      </div>

      {copy !== 'idle' && (
        <p role="status" className="absolute top-12 right-2 rounded-full bg-black/60 px-2.5 py-1 text-[11px] text-white backdrop-blur">
          {copy === 'ok' ? 'Copiada! Cole no chat (Ctrl+V)' : 'Não deu para copiar aqui'}
        </p>
      )}
    </div>
  );
}
