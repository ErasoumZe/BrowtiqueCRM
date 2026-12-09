-- Agenda por profissional: quem tem profissional ligada ao login vê só a própria agenda,
-- a não ser que a administradora ligue "ver a agenda de todas" na tela Permissões.
ALTER TABLE users ADD COLUMN agenda_all boolean NOT NULL DEFAULT false;
