-- Visita com mais de um serviço (ex.: Design + Henna + Buço): cada serviço continua sendo um horário
-- (preço, comissão e pagamento por serviço), mas todos ficam ligados e aparecem como um bloco só na agenda.
ALTER TABLE appointments ADD COLUMN visit_id uuid;
CREATE INDEX appointments_visit_idx ON appointments (visit_id);
