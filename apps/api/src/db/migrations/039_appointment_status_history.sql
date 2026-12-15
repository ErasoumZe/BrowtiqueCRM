-- Linha do tempo da situação de cada horário: quem mudou (equipe, a cliente pelo WhatsApp ou o sistema) e quando.
CREATE TABLE appointment_status_history (
  id bigserial PRIMARY KEY,
  appointment_id uuid NOT NULL REFERENCES appointments (id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('agendado', 'confirmado', 'atendido', 'faltou', 'cancelado')),
  source text NOT NULL CHECK (source IN ('equipe', 'cliente', 'sistema')),
  actor_user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX appointment_status_history_appt_idx ON appointment_status_history (appointment_id, changed_at);

-- Horários que já existiam: o "agendado" de quando foram criados e, se mudou, a situação atual.
INSERT INTO appointment_status_history (appointment_id, status, source, actor_user_id, changed_at)
SELECT id, 'agendado', CASE WHEN created_by IS NULL THEN 'sistema' ELSE 'equipe' END, created_by, created_at
  FROM appointments;
INSERT INTO appointment_status_history (appointment_id, status, source, actor_user_id, changed_at)
SELECT id, status, 'sistema', NULL, updated_at
  FROM appointments WHERE status <> 'agendado';
