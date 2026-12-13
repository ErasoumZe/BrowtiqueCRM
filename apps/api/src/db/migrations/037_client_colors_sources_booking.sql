-- Cores da cliente na agenda: a administradora cria as opções (nome + cor) e escolhe uma para cada cliente.
CREATE TABLE client_colors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  color text NOT NULL CHECK (color ~ '^#[0-9a-fA-F]{6}$'),
  position int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO client_colors (name, color, position) VALUES
  ('Cliente nova', '#3b82f6', 1),
  ('Aniversariante', '#eab308', 2),
  ('Cliente do studio', '#bb6572', 3);
ALTER TABLE clients ADD COLUMN color_id uuid REFERENCES client_colors (id) ON DELETE SET NULL;

-- Origem da cliente (de onde conheceu o studio): lista que a equipe aumenta.
CREATE TABLE lead_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK (length(name) BETWEEN 1 AND 40),
  position int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO lead_sources (name, position) VALUES
  ('Post no Instagram', 1), ('Instagram', 2), ('Indicação', 3), ('Voucher', 4), ('Conversou com alguém', 5),
  ('Google', 6), ('Passou na frente', 7), ('Facebook', 8), ('TikTok', 9), ('WhatsApp', 10), ('Outro', 11);
-- Origens já usadas em clientes entram na lista.
INSERT INTO lead_sources (name, position)
  SELECT DISTINCT lead_source, 100 FROM clients WHERE lead_source IS NOT NULL AND lead_source <> ''
  ON CONFLICT (name) DO NOTHING;

-- Produtos que a cliente vai levar no atendimento (a venda e a baixa no estoque saem quando registrar).
CREATE TABLE appointment_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL REFERENCES appointments (id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products (id),
  quantity int NOT NULL CHECK (quantity BETWEEN 1 AND 99),
  price_cents int NOT NULL CHECK (price_cents >= 0),
  payment_id uuid REFERENCES payments (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX appointment_products_appt_idx ON appointment_products (appointment_id);
