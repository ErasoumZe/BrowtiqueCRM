-- Foto da profissional (aparece no topo da coluna da agenda, como na agenda antiga).
ALTER TABLE professionals ADD COLUMN photo_key text;
ALTER TABLE professionals ADD COLUMN photo_mime text;

-- Notas do contato dentro da conversa (como no WaSeller): só a equipe vê.
CREATE TABLE contact_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  created_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX contact_notes_conversation_idx ON contact_notes (conversation_id, created_at DESC);
