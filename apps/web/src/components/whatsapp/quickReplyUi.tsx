import type { MediaFile, QrColor } from '@browtique/shared';
import { FileText, Film, Music } from 'lucide-react';

export const QR_COLOR_STYLE: Record<QrColor, { dot: string; chip: string; label: string }> = {
  bordo: { dot: 'bg-bordo', chip: 'bg-bordo/10 text-bordo', label: 'Bordô' },
  rosa: { dot: 'bg-rosa', chip: 'bg-rosa/15 text-bordo', label: 'Rosa' },
  'rosa-claro': { dot: 'bg-rosa-claro', chip: 'bg-rosa-claro/35 text-bordo', label: 'Rosa claro' },
  dourado: { dot: 'bg-[#b08d57]', chip: 'bg-[#b08d57]/15 text-[#7a5f33]', label: 'Dourado' },
  cinza: { dot: 'bg-tinta/35', chip: 'bg-tinta/[0.07] text-tinta/70', label: 'Cinza' },
};

/** Miniatura do arquivo: a própria foto ou um ícone pelo tipo. */
export function MediaThumb({ media, className = 'size-12' }: { media: MediaFile; className?: string }) {
  if (media.kind === 'imagem') {
    return <img src={`/api/whatsapp/media/${media.id}`} alt="" className={`${className} shrink-0 rounded-xl object-cover ring-1 ring-linha`} />;
  }
  const Icon = media.kind === 'video' ? Film : media.kind === 'audio' ? Music : FileText;
  return (
    <span className={`${className} flex shrink-0 items-center justify-center rounded-xl bg-rosa-claro/30 text-bordo`}>
      <Icon className="size-5" strokeWidth={1.8} />
    </span>
  );
}

export const VARIABLES = [
  { token: '#primeiroNome', label: 'Primeiro nome' },
  { token: '#nome', label: 'Nome completo' },
  { token: '#atendente', label: 'Atendente' },
];
