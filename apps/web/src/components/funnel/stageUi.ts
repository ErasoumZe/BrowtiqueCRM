import type { StageColor } from '@browtique/shared';

/** Cores das etapas, dentro da paleta da marca (com verde/azul só para "atendida" e "novo"). */
export const STAGE_COLOR: Record<StageColor, { dot: string; bar: string; soft: string; label: string }> = {
  bordo: { dot: 'bg-bordo', bar: 'bg-bordo', soft: 'bg-bordo/10 text-bordo', label: 'Bordô' },
  rosa: { dot: 'bg-rosa', bar: 'bg-rosa', soft: 'bg-rosa/15 text-bordo', label: 'Rosa' },
  'rosa-claro': { dot: 'bg-rosa-claro', bar: 'bg-rosa-claro', soft: 'bg-rosa-claro/35 text-bordo', label: 'Rosa claro' },
  dourado: { dot: 'bg-[#b08d57]', bar: 'bg-[#b08d57]', soft: 'bg-[#b08d57]/15 text-[#7a5f33]', label: 'Dourado' },
  verde: { dot: 'bg-[#4f8a6b]', bar: 'bg-[#4f8a6b]', soft: 'bg-[#4f8a6b]/15 text-[#2f5d45]', label: 'Verde' },
  azul: { dot: 'bg-[#5b7fa6]', bar: 'bg-[#5b7fa6]', soft: 'bg-[#5b7fa6]/15 text-[#36557a]', label: 'Azul' },
  cinza: { dot: 'bg-tinta/35', bar: 'bg-tinta/35', soft: 'bg-tinta/[0.07] text-tinta/70', label: 'Cinza' },
};
