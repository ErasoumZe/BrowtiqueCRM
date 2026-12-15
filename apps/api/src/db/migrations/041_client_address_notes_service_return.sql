-- Como no MinhaAgenda: endereço e observação no cadastro da cliente,
-- e o "retorno sugerido" de cada serviço (para a lista de clientes que estão na hora de voltar).
ALTER TABLE clients ADD COLUMN address text, ADD COLUMN notes text;
ALTER TABLE services ADD COLUMN return_days int CHECK (return_days BETWEEN 1 AND 730);
