-- Bloqueio que se repete (ex.: "Limpeza do Studio" todo dia 09:00–10:00): os dias da série ficam ligados.
ALTER TABLE blocks ADD COLUMN series_id uuid;
CREATE INDEX blocks_series_idx ON blocks (series_id);
-- Observação do horário (como no sistema antigo).
ALTER TABLE appointments ADD COLUMN notes text NOT NULL DEFAULT '';
