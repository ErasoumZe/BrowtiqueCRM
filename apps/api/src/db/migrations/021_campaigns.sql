-- Quem pediu para não receber mensagens de divulgação (LGPD). Lembretes de horário continuam.
CREATE TABLE opt_outs (
  phone text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Campanhas (envio em massa).
CREATE TABLE campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  audience jsonb NOT NULL,
  text text NOT NULL DEFAULT '',
  quick_reply_id uuid REFERENCES quick_replies (id) ON DELETE SET NULL,
  min_gap_seconds int NOT NULL,
  max_gap_seconds int NOT NULL,
  pause_every int NOT NULL DEFAULT 0,
  pause_minutes int NOT NULL DEFAULT 10,
  status text NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho', 'enviando', 'pausada', 'concluida', 'cancelada')),
  -- Próximo envio permitido (intervalo e pausas).
  next_send_at timestamptz,
  created_by uuid REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz
);

CREATE TABLE campaign_recipients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES campaigns (id) ON DELETE CASCADE,
  phone text NOT NULL,
  name text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'enviada', 'falhou', 'pulada')),
  note text,
  position int NOT NULL,
  sent_at timestamptz,
  conversation_id uuid REFERENCES conversations (id) ON DELETE SET NULL,
  UNIQUE (campaign_id, phone)
);
CREATE INDEX campaign_recipients_pending_idx ON campaign_recipients (campaign_id, status, position);
