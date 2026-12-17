-- Os "parecidos" do comparativo com o WhatsApp Web (17/12/2026): o que ficava só no sistema passa a ir para o celular.

-- Mensagem: encaminhada (selo "Encaminhada"), ver uma vez, fixada até quando (24h, 7 ou 30 dias)
-- e, no histórico antigo, o que o WhatsApp precisa para baixar a mídia quando a equipe pedir.
ALTER TABLE messages
  ADD COLUMN forwarded boolean NOT NULL DEFAULT false,
  ADD COLUMN view_once boolean NOT NULL DEFAULT false,
  ADD COLUMN pin_until timestamptz,
  ADD COLUMN media_ref text;

-- Etiqueta ligada à etiqueta do WhatsApp Business (o mesmo id dos dois lados).
ALTER TABLE tags ADD COLUMN wa_label_id text;
CREATE UNIQUE INDEX tags_wa_label_idx ON tags (wa_label_id) WHERE wa_label_id IS NOT NULL;
