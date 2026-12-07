ALTER TABLE clients
  ADD COLUMN image_consent boolean NOT NULL DEFAULT false,
  ADD COLUMN image_consent_at timestamptz;

-- Cada edição do questionário gera uma versão nova; respostas apontam para a versão usada.
CREATE TABLE anamnesis_templates (
  version int PRIMARY KEY,
  questions jsonb NOT NULL,
  created_by uuid REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE anamneses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES clients (id) ON DELETE CASCADE,
  template_version int NOT NULL REFERENCES anamnesis_templates (version),
  answers jsonb NOT NULL,
  filled_by uuid REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX anamneses_client_idx ON anamneses (client_id, created_at);

CREATE TABLE client_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES clients (id) ON DELETE CASCADE,
  appointment_id uuid REFERENCES appointments (id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('antes', 'depois')),
  storage_key text NOT NULL UNIQUE,
  content_type text NOT NULL,
  size_bytes int NOT NULL,
  created_by uuid REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX client_photos_client_idx ON client_photos (client_id, created_at);
