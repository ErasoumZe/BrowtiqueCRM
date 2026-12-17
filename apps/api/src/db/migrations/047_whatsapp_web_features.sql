-- Funções do WhatsApp Web que faltavam no chat (comparativo de 17/12/2026).

-- Conversa: arquivada, silenciada, contato bloqueado, grupo e mensagens temporárias.
ALTER TABLE conversations
  ADD COLUMN archived_at timestamptz,
  ADD COLUMN muted_until timestamptz,
  ADD COLUMN blocked_at timestamptz,
  ADD COLUMN is_group boolean NOT NULL DEFAULT false,
  ADD COLUMN ephemeral_seconds integer;

-- Mensagem: editada, quem mandou (grupo), prévia de link, GIF, transcrição do áudio e fila de envio.
ALTER TABLE messages
  ADD COLUMN edited_at timestamptz,
  ADD COLUMN sender_name text,
  ADD COLUMN sender_phone text,
  -- Em grupo: quem mandou, como o WhatsApp identifica (para responder, reagir e confirmar leitura).
  ADD COLUMN provider_participant text,
  ADD COLUMN link_preview jsonb,
  ADD COLUMN gif boolean NOT NULL DEFAULT false,
  ADD COLUMN transcript text,
  ADD COLUMN queued boolean NOT NULL DEFAULT false;

-- Fila: mensagens que esperam o WhatsApp reconectar.
CREATE INDEX messages_queued_idx ON messages (created_at) WHERE queued;
