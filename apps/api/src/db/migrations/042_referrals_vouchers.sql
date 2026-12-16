-- Indicação: a cliente que chegou por indicação ou voucher guarda quem a indicou.
ALTER TABLE clients ADD COLUMN referred_by_id uuid REFERENCES clients (id) ON DELETE SET NULL;
ALTER TABLE clients ADD CONSTRAINT clients_not_self_referred CHECK (referred_by_id IS NULL OR referred_by_id <> id);
CREATE INDEX clients_referred_by_idx ON clients (referred_by_id) WHERE referred_by_id IS NOT NULL;

-- Vouchers de papel entregues a uma cliente para ela distribuir: quantos, por qual profissional e quando.
CREATE TABLE voucher_handouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES clients (id) ON DELETE CASCADE,
  professional_id uuid REFERENCES professionals (id) ON DELETE SET NULL,
  quantity int NOT NULL CHECK (quantity BETWEEN 1 AND 100),
  given_on date NOT NULL DEFAULT (now() AT TIME ZONE 'America/Sao_Paulo')::date,
  created_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX voucher_handouts_client_idx ON voucher_handouts (client_id);
CREATE INDEX voucher_handouts_given_idx ON voucher_handouts (given_on);
