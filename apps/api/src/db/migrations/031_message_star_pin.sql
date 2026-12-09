-- Mensagem favoritada (estrela) e fixada no topo da conversa, como no WhatsApp. Só no sistema: a cliente não vê.
ALTER TABLE messages ADD COLUMN starred boolean NOT NULL DEFAULT false;
ALTER TABLE messages ADD COLUMN pinned_at timestamptz;
CREATE INDEX messages_starred_idx ON messages (conversation_id) WHERE starred;
CREATE INDEX messages_pinned_idx ON messages (conversation_id) WHERE pinned_at IS NOT NULL;
