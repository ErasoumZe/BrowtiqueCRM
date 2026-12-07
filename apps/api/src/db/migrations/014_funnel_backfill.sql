-- Conversas que já existiam antes do funil entram em "Novo contato" do funil padrão.
INSERT INTO deals (funnel_id, stage_id, phone, name, stage_entered_at, created_at)
SELECT f.id, s.id, cv.phone, COALESCE(cv.contact_name, ''), COALESCE(cv.last_message_at, cv.created_at), cv.created_at
  FROM conversations cv
  JOIN funnels f ON f.is_default
  JOIN LATERAL (
    SELECT id FROM funnel_stages WHERE funnel_id = f.id AND kind = 'entrada' ORDER BY position LIMIT 1
  ) s ON true
 WHERE NOT EXISTS (SELECT 1 FROM deals d WHERE d.funnel_id = f.id AND d.phone = cv.phone);

INSERT INTO deal_stage_history (deal_id, from_stage_id, to_stage_id, reason, at)
SELECT d.id, NULL, d.stage_id, 'conversa', d.created_at
  FROM deals d
 WHERE NOT EXISTS (SELECT 1 FROM deal_stage_history h WHERE h.deal_id = d.id);
