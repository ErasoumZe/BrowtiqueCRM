-- Robô de atendimento: em que passo ele está em cada conversa.
CREATE TABLE bot_sessions (
  conversation_id uuid PRIMARY KEY REFERENCES conversations (id) ON DELETE CASCADE,
  state text NOT NULL CHECK (state IN ('menu', 'servico', 'horario', 'nome', 'nascimento', 'atendente', 'fim')),
  -- Escolhas do agendamento (serviço, horários oferecidos, nome…).
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- Quantas vezes seguidas o robô não entendeu.
  misses int NOT NULL DEFAULT 0,
  started_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
