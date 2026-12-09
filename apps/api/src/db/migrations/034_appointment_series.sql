-- Horário que se repete (estilo Calendário do iPhone): os horários da série ficam ligados,
-- para cancelar "este e os próximos" de uma vez.
ALTER TABLE appointments ADD COLUMN series_id uuid;
CREATE INDEX appointments_series_idx ON appointments (series_id);
