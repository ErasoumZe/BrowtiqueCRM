-- Painel inicial personalizado por pessoa (widgets, tamanhos e ordem).
CREATE TABLE user_dashboards (
  user_id uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  layout jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
