-- Cores automáticas: "Cliente nova" (ao cadastrar), "Cliente do studio" (depois do primeiro atendimento)
-- e "Aniversariante" (na agenda, no dia do aniversário). Nome e tom continuam editáveis; o papel não.
ALTER TABLE client_colors ADD COLUMN role text UNIQUE CHECK (role IN ('nova', 'studio', 'aniversario'));

UPDATE client_colors SET role = 'nova'
 WHERE id = (SELECT id FROM client_colors WHERE name = 'Cliente nova' ORDER BY created_at LIMIT 1);
UPDATE client_colors SET role = 'studio'
 WHERE id = (SELECT id FROM client_colors WHERE name = 'Cliente do studio' ORDER BY created_at LIMIT 1);
UPDATE client_colors SET role = 'aniversario'
 WHERE id = (SELECT id FROM client_colors WHERE name = 'Aniversariante' ORDER BY created_at LIMIT 1);

INSERT INTO client_colors (name, color, position, role)
SELECT 'Cliente nova', '#3b82f6', 1, 'nova' WHERE NOT EXISTS (SELECT 1 FROM client_colors WHERE role = 'nova');
INSERT INTO client_colors (name, color, position, role)
SELECT 'Aniversariante', '#eab308', 2, 'aniversario' WHERE NOT EXISTS (SELECT 1 FROM client_colors WHERE role = 'aniversario');
INSERT INTO client_colors (name, color, position, role)
SELECT 'Cliente do studio', '#bb6572', 3, 'studio' WHERE NOT EXISTS (SELECT 1 FROM client_colors WHERE role = 'studio');

-- Clientes que já foram atendidas (e estavam sem cor ou como nova) viram "Cliente do studio"; as demais sem cor, "Cliente nova".
UPDATE clients c SET color_id = (SELECT id FROM client_colors WHERE role = 'studio')
 WHERE (c.color_id IS NULL OR c.color_id = (SELECT id FROM client_colors WHERE role = 'nova'))
   AND EXISTS (SELECT 1 FROM appointments a WHERE a.client_id = c.id AND a.status = 'atendido');
UPDATE clients SET color_id = (SELECT id FROM client_colors WHERE role = 'nova') WHERE color_id IS NULL;
