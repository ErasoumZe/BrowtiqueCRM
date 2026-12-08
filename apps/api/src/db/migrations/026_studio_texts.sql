-- Texto de aniversário do studio (vídeo da Julya, 08/12): troca o padrão antigo, se ninguém tiver editado.
UPDATE settings SET value = value #- '{birthday,text}'
 WHERE key = 'automations'
   AND value #>> '{birthday,text}' LIKE 'Feliz aniversário, #primeiroNome! 🎂✨ Que seu dia seja lindo.%';
