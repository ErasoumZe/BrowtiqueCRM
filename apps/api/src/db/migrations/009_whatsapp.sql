-- Caixa de entrada do WhatsApp: uma conversa por telefone (E.164).
CREATE TABLE conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone text NOT NULL UNIQUE,
  contact_name text,
  last_message_at timestamptz,
  last_message_preview text NOT NULL DEFAULT '',
  unread_count int NOT NULL DEFAULT 0,
  assigned_user_id uuid REFERENCES users (id),
  status text NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta', 'encerrada')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX conversations_last_message_idx ON conversations (last_message_at DESC);

CREATE TABLE messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  direction text NOT NULL CHECK (direction IN ('in', 'out')),
  type text NOT NULL DEFAULT 'texto'
    CHECK (type IN ('texto', 'imagem', 'audio', 'video', 'documento', 'figurinha', 'outro')),
  body text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'enviada'
    CHECK (status IN ('pendente', 'enviada', 'entregue', 'lida', 'falhou')),
  -- Id do provedor: o mesmo evento chegando duas vezes não duplica a mensagem.
  provider_message_id text UNIQUE,
  sent_by uuid REFERENCES users (id),
  via_phone boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX messages_conversation_idx ON messages (conversation_id, created_at);
