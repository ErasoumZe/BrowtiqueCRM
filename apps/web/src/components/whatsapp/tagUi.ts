import type { TagColor } from '@browtique/shared';

/** Cores das etiquetas (fundo claro e texto escuro, legíveis na lista). */
export const TAG_STYLE: Record<TagColor, string> = {
  bordo: 'bg-bordo/12 text-bordo',
  rosa: 'bg-rosa/18 text-bordo',
  dourado: 'bg-[#b08d57]/18 text-[#6f5427]',
  verde: 'bg-[#4f8a6b]/16 text-[#2f5d45]',
  azul: 'bg-[#5b7fa6]/16 text-[#33527a]',
  cinza: 'bg-tinta/[0.08] text-tinta/70',
};
