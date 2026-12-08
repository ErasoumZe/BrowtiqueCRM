-- Maquininhas de cartão e suas taxas (em pontos-base: 199 = 1,99%), por bandeira e parcelas.
CREATE TABLE card_machines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  provider text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  is_default boolean NOT NULL DEFAULT false,
  max_installments int NOT NULL DEFAULT 12 CHECK (max_installments BETWEEN 1 AND 12),
  same_for_all_brands boolean NOT NULL DEFAULT true,
  rates jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Recebimento na maquininha: guarda a taxa do momento (mudar a taxa depois não mexe no passado).
ALTER TABLE payments ADD COLUMN machine_id uuid REFERENCES card_machines (id) ON DELETE SET NULL;
ALTER TABLE payments ADD COLUMN machine_name text;
ALTER TABLE payments ADD COLUMN card_brand text;
ALTER TABLE payments ADD COLUMN installments int;
ALTER TABLE payments ADD COLUMN fee_cents int NOT NULL DEFAULT 0;

-- Valor no cartão, quando é diferente do dinheiro/Pix.
ALTER TABLE services ADD COLUMN card_price_cents int CHECK (card_price_cents > 0);
