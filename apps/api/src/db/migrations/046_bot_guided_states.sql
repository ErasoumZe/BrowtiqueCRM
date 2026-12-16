-- Conversa guiada do robô: novas etapas (nome, serviço, já é cliente, dia/período, horários).
ALTER TABLE bot_sessions DROP CONSTRAINT IF EXISTS bot_sessions_state_check;
ALTER TABLE bot_sessions ADD CONSTRAINT bot_sessions_state_check CHECK (
  state IN ('menu', 'servico', 'horario', 'nome', 'nascimento', 'atendente', 'fim', 'g_nome', 'g_servico', 'g_cliente', 'g_periodo', 'g_horario')
);
