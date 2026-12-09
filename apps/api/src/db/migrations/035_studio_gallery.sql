-- Galeria do studio: fotos do espaço, eventos, trabalhos, equipe… (não são fotos da ficha clínica).
CREATE TABLE studio_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  storage_key text NOT NULL,
  mime text NOT NULL,
  album text NOT NULL DEFAULT 'Studio' CHECK (length(album) BETWEEN 1 AND 40),
  caption text NOT NULL DEFAULT '' CHECK (length(caption) <= 200),
  created_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX studio_photos_created_idx ON studio_photos (created_at DESC);
