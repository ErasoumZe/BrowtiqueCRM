-- Acerto do mês: cada repasse lançado vira uma despesa; apagar a despesa desfaz o acerto.
CREATE TABLE payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  professional_id uuid NOT NULL REFERENCES professionals (id),
  period_from date NOT NULL,
  period_to date NOT NULL,
  amount_cents int NOT NULL CHECK (amount_cents > 0),
  expense_id uuid NOT NULL REFERENCES expenses (id) ON DELETE CASCADE,
  created_by uuid REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payouts_period_idx ON payouts (period_from, period_to, professional_id);

-- Estoque de cosméticos. A quantidade é sempre a soma dos movimentos.
CREATE TABLE products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  price_cents int NOT NULL CHECK (price_cents >= 0),
  min_stock int NOT NULL DEFAULT 2 CHECK (min_stock >= 0),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX products_name_key ON products (lower(name));

CREATE TABLE stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  quantity int NOT NULL CHECK (quantity <> 0),
  kind text NOT NULL CHECK (kind IN ('entrada', 'venda', 'ajuste')),
  note text NOT NULL DEFAULT '',
  -- Venda: apagar o recebimento devolve os produtos ao estoque.
  payment_id uuid REFERENCES payments (id) ON DELETE CASCADE,
  created_by uuid REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX stock_movements_product_idx ON stock_movements (product_id);
