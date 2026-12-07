-- Caixa: recebimentos e despesas, por dia (paid_on, no fuso de São Paulo).
CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  paid_on date NOT NULL,
  amount_cents int NOT NULL CHECK (amount_cents > 0),
  method text NOT NULL CHECK (method IN ('pix', 'dinheiro', 'debito', 'credito')),
  description text NOT NULL,
  client_id uuid REFERENCES clients (id) ON DELETE SET NULL,
  appointment_id uuid REFERENCES appointments (id) ON DELETE SET NULL,
  created_by uuid REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payments_paid_on_idx ON payments (paid_on);
CREATE INDEX payments_appointment_idx ON payments (appointment_id);

CREATE TABLE expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  paid_on date NOT NULL,
  amount_cents int NOT NULL CHECK (amount_cents > 0),
  method text NOT NULL CHECK (method IN ('pix', 'dinheiro', 'debito', 'credito')),
  category text NOT NULL
    CHECK (category IN ('produtos', 'aluguel', 'contas', 'marketing', 'pessoal', 'manutencao', 'outros')),
  description text NOT NULL,
  created_by uuid REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX expenses_paid_on_idx ON expenses (paid_on);
