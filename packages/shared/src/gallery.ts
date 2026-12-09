import { z } from 'zod';

/** Álbuns sugeridos da galeria do studio (dá para criar outros). */
export const GALLERY_ALBUMS = ['Studio', 'Eventos', 'Trabalhos', 'Equipe', 'Produtos'] as const;

export const galleryPhotoPatchSchema = z
  .object({
    album: z.string().trim().min(1, 'Escolha o álbum.').max(40, 'Nome do álbum muito longo.').optional(),
    caption: z.string().trim().max(200, 'Legenda muito longa.').optional(),
  })
  .refine((v) => v.album !== undefined || v.caption !== undefined, 'Nada para alterar.');

export interface GalleryPhoto {
  id: string;
  url: string;
  album: string;
  caption: string;
  createdAt: string;
  author: { id: string; name: string } | null;
}
