-- Comissão: % por serviço (padrão 50), quem recebe e a % gravada em cada recebimento.
ALTER TABLE services
  ADD COLUMN commission_pct int NOT NULL DEFAULT 50 CHECK (commission_pct BETWEEN 0 AND 100);

ALTER TABLE professionals
  ADD COLUMN earns_commission boolean NOT NULL DEFAULT true;

-- Gravadas no momento do pagamento: mudar a % depois não altera meses fechados.
ALTER TABLE payments
  ADD COLUMN professional_id uuid REFERENCES professionals (id),
  ADD COLUMN commission_pct int CHECK (commission_pct BETWEEN 0 AND 100);
CREATE INDEX payments_professional_idx ON payments (professional_id, paid_on);
