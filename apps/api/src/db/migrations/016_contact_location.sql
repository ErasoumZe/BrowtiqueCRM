-- Novos tipos de mensagem: cartão de contato e localização.
ALTER TABLE messages DROP CONSTRAINT messages_type_check;
ALTER TABLE messages ADD CONSTRAINT messages_type_check
  CHECK (type IN ('texto', 'imagem', 'audio', 'video', 'documento', 'figurinha', 'contato', 'localizacao', 'outro'));
