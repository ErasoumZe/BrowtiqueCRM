-- Medir a velocidade da conexão: quando o WhatsApp confirmou a entrega no celular da cliente.
ALTER TABLE messages ADD COLUMN delivered_at timestamptz;
