-- Automações: fila única de envios (com limites), regras de pós-atendimento e de follow-up do funil.
CREATE TABLE automation_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('confirmacao', 'aniversario', 'pos_atendimento', 'follow_up', 'agendada')),
  -- Evita mandar duas vezes a mesma coisa (ex.: confirmacao:<atendimento>, aniversario:<cliente>:<ano>).
  dedupe_key text UNIQUE,
  phone text NOT NULL,
  name text NOT NULL DEFAULT '',
  conversation_id uuid REFERENCES conversations (id) ON DELETE SET NULL,
  text text NOT NULL DEFAULT '',
  quick_reply_id uuid REFERENCES quick_replies (id) ON DELETE SET NULL,
  due_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'enviada', 'falhou', 'cancelada')),
  note text,
  -- Cancela sozinho se a cliente escrever depois deste momento (follow-up).
  cancel_if_reply_since timestamptz,
  appointment_id uuid REFERENCES appointments (id) ON DELETE CASCADE,
  deal_id uuid REFERENCES deals (id) ON DELETE CASCADE,
  move_to_stage_id uuid REFERENCES funnel_stages (id) ON DELETE SET NULL,
  -- Confirmação enviada que espera "1" ou "2".
  awaiting_reply boolean NOT NULL DEFAULT false,
  sent_at timestamptz,
  created_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX automation_queue_due_idx ON automation_queue (status, due_at);
CREATE INDEX automation_queue_phone_idx ON automation_queue (phone, sent_at DESC);

CREATE TABLE aftercare_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  days_after int NOT NULL CHECK (days_after >= 0),
  service_id uuid REFERENCES services (id) ON DELETE CASCADE,
  send_at text NOT NULL DEFAULT '10:00',
  text text NOT NULL DEFAULT '',
  quick_reply_id uuid REFERENCES quick_replies (id) ON DELETE SET NULL,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE followup_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stage_id uuid NOT NULL REFERENCES funnel_stages (id) ON DELETE CASCADE,
  after_hours int NOT NULL CHECK (after_hours > 0),
  move_to_stage_id uuid REFERENCES funnel_stages (id) ON DELETE SET NULL,
  text text NOT NULL DEFAULT '',
  quick_reply_id uuid REFERENCES quick_replies (id) ON DELETE SET NULL,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Aviso para a equipe dentro da conversa (ex.: "pediu para remarcar"); some quando alguém responde.
ALTER TABLE conversations ADD COLUMN attention text, ADD COLUMN attention_at timestamptz;
-- Mensagem enviada por automação (aparece como "Automático").
ALTER TABLE messages ADD COLUMN automation boolean NOT NULL DEFAULT false;

-- Histórico do funil: movimento feito por automação (follow-up).
ALTER TABLE deal_stage_history DROP CONSTRAINT deal_stage_history_reason_check;
ALTER TABLE deal_stage_history ADD CONSTRAINT deal_stage_history_reason_check
  CHECK (reason IN ('manual', 'conversa', 'agenda', 'caixa', 'criado', 'automacao'));
