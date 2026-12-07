-- Recursos de conversa do WhatsApp: responder (citar), reagir, apagar para todos, fixar e foto de perfil.
ALTER TABLE messages
  ADD COLUMN reply_to_id uuid REFERENCES messages (id) ON DELETE SET NULL,
  -- Reação da cliente e do studio (uma de cada, como no WhatsApp).
  ADD COLUMN reaction_in text,
  ADD COLUMN reaction_out text,
  ADD COLUMN deleted_at timestamptz,
  -- Conversa no provedor (JID no Baileys): necessário para citar, reagir e apagar.
  ADD COLUMN provider_chat text;

ALTER TABLE conversations
  ADD COLUMN pinned_at timestamptz,
  ADD COLUMN avatar_key text,
  ADD COLUMN avatar_checked_at timestamptz;
