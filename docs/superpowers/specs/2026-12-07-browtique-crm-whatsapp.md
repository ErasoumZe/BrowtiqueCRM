# Browtique CRM — Módulo WhatsApp (etapa 1: caixa de entrada)

**Data:** 07/12/2026
**Status:** em implementação

## Objetivo

Substituir o atendimento do WaSeller por uma caixa de entrada no próprio CRM:
- conversas ligadas à ficha da cliente pelo telefone;
- Loren e Julya atendendo ao mesmo tempo, do computador ou do celular, sabendo quem está com cada conversa;
- conexão trocável entre provedores.

## Estratégia de conexão

1. **Agora:** simulador (desenvolvimento e testes) e conector da Evolution API, num chip de teste. **Nunca no número do studio.**
2. **Em paralelo:** verificação da Browtique na Meta.
3. **Depois:** número do studio pela API oficial da Meta, com coexistência (o app do celular continua funcionando).

O provedor é escolhido por variável de ambiente (`WHATSAPP_PROVIDER = simulador | evolution | meta`). As credenciais ficam só em variáveis de ambiente, nunca no banco nem no código.

## Camada de conexão (`WhatsAppProvider`)

- `sendText(phoneE164, text)` devolve o id da mensagem no provedor.
- `parseWebhook(body)` devolve uma lista de eventos normalizados:
  - `message`: telefone, nome do contato, id, tipo, texto, se foi enviada pelo próprio studio e horário;
  - `status`: id e situação (`enviada`, `entregue`, `lida` ou `falhou`).
- Os conectores convertem tudo para esse formato. O resto do sistema não sabe qual provedor está em uso.

## Regras

**Webhook:** `POST /api/whatsapp/webhook/:segredo`.
- O segredo vem de `WHATSAPP_WEBHOOK_SECRET` e é comparado em tempo constante.
- A rota não usa sessão de usuária.

**Mensagens duplicadas:** o provedor pode reenviar a mesma mensagem. O id do provedor é único, então mensagem repetida é ignorada.

**Conversas**
- Uma por telefone.
- Liga sozinha à cliente com o mesmo telefone, inclusive cliente cadastrada depois.
- Telefone sem o 9 (formato antigo do WhatsApp) é normalizado.

**Mensagens enviadas pelo celular** chegam pelo webhook como "do studio" e entram na conversa como enviadas pelo celular, sem usuária vinculada.

**Atendimento**
- "Assumir" vincula a conversa a uma usuária.
- "Encerrar" fecha a conversa; uma mensagem nova reabre.
- Toda mensagem enviada guarda quem enviou.

**Não lidas:** contador por conversa, zerado quando alguém abre a conversa.

**Tempo real:** `GET /api/whatsapp/events` (Server-Sent Events) avisa as telas abertas quando chega mensagem ou a conversa muda.

**Permissão:** tela nova `whatsapp`, desligada para todas por padrão.

## Fora desta etapa

- Mídia (foto, áudio, documento): entra como "[foto]", "[áudio]" etc., sem o arquivo.
- Conector da API oficial da Meta (depois da verificação).
- Modelos de mensagem, respostas rápidas, automações e campanhas (fase 3).
