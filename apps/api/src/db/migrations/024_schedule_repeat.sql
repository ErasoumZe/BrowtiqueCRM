-- Mensagem agendada que se repete (todo dia, toda semana, todo mês, todo ano).
ALTER TABLE automation_queue
  ADD COLUMN repeat text NOT NULL DEFAULT 'nunca' CHECK (repeat IN ('nunca', 'diaria', 'semanal', 'mensal', 'anual'));
