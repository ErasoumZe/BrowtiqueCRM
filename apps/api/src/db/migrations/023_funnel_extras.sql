-- Etapa oculta: some do quadro (fica uma faixa fininha com o número de cartões).
ALTER TABLE funnel_stages ADD COLUMN hidden boolean NOT NULL DEFAULT false;
