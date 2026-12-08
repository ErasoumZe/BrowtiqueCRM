-- Respostas rápidas do studio, como a Julya mostrou no vídeo de 08/12 (WaSeller). Só cria se ainda não existirem.
INSERT INTO quick_reply_categories (name, color)
SELECT v.name, v.color FROM (VALUES ('Atendimento / Agendamento', 'bordo'), ('Design de Sobrancelhas', 'rosa'), ('Endereço', 'dourado')) AS v(name, color)
WHERE NOT EXISTS (SELECT 1 FROM quick_reply_categories c WHERE c.name = v.name);

INSERT INTO quick_replies (title, shortcut, category_id, steps)
SELECT 'Início 1', 'inicio-1', (SELECT id FROM quick_reply_categories WHERE name = 'Atendimento / Agendamento' LIMIT 1),
       '[{"kind":"texto","text":"Olá, tudo bem? 😊\nAqui é a #atendente, da equipe Browtique!","typingSeconds":1}]'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM quick_replies WHERE shortcut = 'inicio-1');

INSERT INTO quick_replies (title, shortcut, category_id, steps)
SELECT 'Informações (Design de Sobrancelhas)', 'design-info', (SELECT id FROM quick_reply_categories WHERE name = 'Design de Sobrancelhas' LIMIT 1),
       '[{"kind":"texto","text":"Nosso Design de Sobrancelhas é realizado com o Método Browtique®, que inclui *diagnóstico facial, epilação egípcia (linha) para maior durabilidade e uma finalização especial para realçar o resultado* 😉\n\nO valor é de R$50 no dinheiro ou R$52 no cartão.","typingSeconds":2},{"kind":"texto","text":"E no seu primeiro atendimento de sobrancelhas, *vc ganha de presente a Epilação do Buço!* 💝","typingSeconds":2},{"kind":"texto","text":"Estamos localizados no Calçadão da Rua Halfeld, bem no Centro 😊\nEssa localização é de fácil acesso para você?","typingSeconds":2}]'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM quick_replies WHERE shortcut = 'design-info');

INSERT INTO quick_replies (title, shortcut, category_id, steps)
SELECT 'Endereço', 'endereco', (SELECT id FROM quick_reply_categories WHERE name = 'Endereço' LIMIT 1),
       '[{"kind":"texto","text":"Nosso endereço: Rua Halfeld 525 loja 116 - Galeria Comercial Solar (próximo a Mega Vale do calçadão) 📍","typingSeconds":1}]'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM quick_replies WHERE shortcut = 'endereco');
