-- Perfil da cliente: de onde veio (Instagram, indicação…), e-mail e cidade. Tudo opcional.
ALTER TABLE clients
  ADD COLUMN email text,
  ADD COLUMN city text,
  ADD COLUMN lead_source text;
