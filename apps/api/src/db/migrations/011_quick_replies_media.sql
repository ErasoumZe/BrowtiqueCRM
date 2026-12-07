-- Respostas rápidas (com scripts de várias partes) e mídia nas conversas.
CREATE TABLE quick_reply_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  color text NOT NULL DEFAULT 'rosa',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Arquivos das respostas rápidas (tabela de preços, cuidados pós...).
CREATE TABLE media_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  storage_key text NOT NULL UNIQUE,
  mime text NOT NULL,
  size int NOT NULL,
  file_name text NOT NULL,
  created_by uuid REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE quick_replies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  shortcut text NOT NULL UNIQUE,
  category_id uuid REFERENCES quick_reply_categories (id) ON DELETE SET NULL,
  -- [{ "kind": "texto", "text": ... } | { "kind": "midia", "mediaId": ..., "caption": ... }]
  steps jsonb NOT NULL,
  usage_count int NOT NULL DEFAULT 0,
  created_by uuid REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE messages
  ADD COLUMN media_key text,
  ADD COLUMN media_mime text,
  ADD COLUMN media_name text;
