-- Obrigatória no cadastro pela tela; pode faltar em clientes importadas do WaSeller.
ALTER TABLE clients ADD COLUMN birth_date date;
