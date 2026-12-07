# Fase 3 · Etapa 1 — Respostas rápidas e mídia

Aprovado pelo usuário em 07/12/2026. Primeira das 6 etapas da Fase 3 (respostas rápidas → funil → automações → chatbot/IA → campanhas → multiatendimento).

## Respostas rápidas
- Cada resposta: título, atalho único (`/precos`, só letras minúsculas, números e `-`), categoria opcional e **partes** (1 a 10).
- Parte = texto, ou mídia (imagem, vídeo, áudio, documento) com legenda opcional. Uma resposta com várias partes é o "script" do WaSeller.
- Variáveis: `#primeiroNome`, `#nome`, `#atendente`. Nome vem da ficha da cliente ligada à conversa; sem ficha, do nome no WhatsApp; sem nenhum, "tudo bem" vira texto sem nome (variável some).
- Categorias: nome e cor (paleta da marca). Excluir categoria deixa as respostas sem categoria.
- Uso: `/` no campo de digitar abre a lista (filtra por atalho e título; mais usadas primeiro).
  - Uma parte só de texto → vai para o campo, com variáveis já trocadas, para editar e enviar.
  - Demais → prévia e envio de todas as partes em sequência, com "digitando…" de 1 a 2 s entre elas.
- Contador de uso por resposta. Quem tem a tela WhatsApp cria, edita, exclui e usa.

## Mídia
- Enviar: foto, vídeo, áudio, documento, até 16 MB, com legenda (não em áudio).
- Receber: a mídia que chega é baixada e guardada no armazenamento (local/S3); a conversa mostra foto, player de áudio/vídeo e link do documento.
- Arquivos servidos só para quem tem a tela WhatsApp. Imagem/áudio/vídeo de tipos conhecidos abrem na tela; o resto sempre como download (`attachment`), com `nosniff`.
- Conexões: Baileys e Meta enviam e recebem; simulador registra; Evolution segue só com texto.
- Fica para depois: gravar áudio no navegador como mensagem de voz (precisa de ffmpeg no servidor).

## Dados
- `quick_reply_categories (id, name, color)`, `quick_replies (id, title, shortcut UNIQUE, category_id, steps jsonb, usage_count, created_by, timestamps)`.
- `media_files (id, storage_key, mime, size, file_name, created_by, created_at)` — biblioteca das mídias das respostas.
- `messages` ganha `media_key`, `media_mime`, `media_name`.
