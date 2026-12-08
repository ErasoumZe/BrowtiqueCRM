-- Mensagem logo depois de marcar o horário (políticas para cliente nova, lembrete do próximo horário para quem já veio).
ALTER TABLE automation_queue DROP CONSTRAINT IF EXISTS automation_queue_kind_check;
ALTER TABLE automation_queue ADD CONSTRAINT automation_queue_kind_check
  CHECK (kind IN ('agendamento', 'confirmacao', 'aniversario', 'pos_atendimento', 'follow_up', 'agendada'));

-- Quem ainda usava o texto de confirmação antigo (padrão) passa a usar os textos do studio.
UPDATE settings SET value = value #- '{confirmation,text}'
 WHERE key = 'automations'
   AND value #>> '{confirmation,text}' LIKE 'Oi, #primeiroNome! 💕 Passando para confirmar seu *#servico*%';
