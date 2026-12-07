-- Configurações do studio (chave → valor). Primeira: a chave Pix.
CREATE TABLE settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_by uuid REFERENCES users (id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Cobranças por Pix enviadas pelo chat. Confirmação manual: ao marcar "recebida", vira lançamento no caixa.
CREATE TABLE charges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid REFERENCES conversations (id) ON DELETE SET NULL,
  phone text NOT NULL,
  appointment_id uuid REFERENCES appointments (id) ON DELETE SET NULL,
  description text NOT NULL,
  amount_cents int NOT NULL CHECK (amount_cents > 0),
  txid text NOT NULL UNIQUE,
  br_code text NOT NULL,
  status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'paga', 'cancelada')),
  payment_id uuid REFERENCES payments (id) ON DELETE SET NULL,
  created_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  paid_by uuid REFERENCES users (id) ON DELETE SET NULL
);
CREATE INDEX charges_conversation_idx ON charges (conversation_id, created_at DESC);
CREATE INDEX charges_status_idx ON charges (status, created_at DESC);
