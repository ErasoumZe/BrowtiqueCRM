-- Pós-atendimento por profissional (null = todas): a Elisangela manda as mensagens da agenda dela à mão.
ALTER TABLE aftercare_rules ADD COLUMN professional_ids uuid[];
