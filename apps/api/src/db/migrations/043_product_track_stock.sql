-- Controle de estoque por produto (decisão da Loren em 16/12): desligado, a venda é registrada normalmente
-- (caixa e dados de venda), mas não baixa estoque, não bloqueia com estoque zerado e não avisa de estoque baixo.
-- Ligado, funciona como antes. Produtos novos começam desligados; os que já existiam continuam controlando.
ALTER TABLE products ADD COLUMN track_stock boolean NOT NULL DEFAULT false;
UPDATE products SET track_stock = true;
