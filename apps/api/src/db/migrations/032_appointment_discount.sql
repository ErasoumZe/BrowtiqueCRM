-- Desconto (%) no horário, como na agenda antiga: o valor do atendimento passa a ser o preço do serviço menos o desconto.
ALTER TABLE appointments ADD COLUMN discount_pct int NOT NULL DEFAULT 0 CHECK (discount_pct BETWEEN 0 AND 100);
