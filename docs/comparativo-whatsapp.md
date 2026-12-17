# Comparativo: chat do Browtique × WhatsApp Web (17/12/2026)

Legenda — **Tem**: igual ou melhor que o WhatsApp · **Parecido**: existe, mas com diferença · **Não tem**.
Coluna "Dá para fazer?": se a conexão que usamos (Baileys, a mesma do WhatsApp Web) permite.

## Urgente (antes de qualquer função nova)
| # | Item | Situação |
|---|---|---|
| U1 | **Atualizar o Baileys** | Usamos a versão 7.1.1, que tem uma falha de segurança crítica. O próprio Baileys pede 7.2.2 ou mais nova (atual: 7.2.3). |
| U2 | **Reenviar mensagem que falhou** | Hoje fica "Não enviada", sem botão para tentar de novo, e o texto digitado some do campo. |
| U3 | **Registrar por que o WhatsApp desconectou** | Ontem a sessão caiu entre 16:12 e 16:22 e o log não guarda horário nem motivo. |

## 1. Lista de conversas
| # | Função | Nosso chat | Dá para fazer? | Observação |
|---|---|---|---|---|
| 1 | Buscar por nome/telefone | Tem | — | Ctrl+K |
| 2 | Buscar no conteúdo das mensagens (todas as conversas) | Não tem | Sim (no nosso banco) | |
| 3 | Filtros (Todas, Não lidas, Minhas, Sem atendente, Robô) | Tem (mais que o WhatsApp) | — | + abas por etapa do funil e por etiqueta |
| 4 | Fixar conversa | Parecido | Sim | Fixa só no sistema, não no celular |
| 5 | Arquivar conversa | Não tem | Sim | "Encerrar atendimento" é o mais próximo |
| 6 | Silenciar conversa | Não tem | Sim | |
| 7 | Marcar como não lida | Parecido | Sim | Só no sistema |
| 8 | **Apagar conversa** | Não tem | Sim | |
| 9 | Limpar conversa (apagar as mensagens e manter o contato) | Não tem | Sim | |
| 10 | Etiquetas | Parecido | Sim (WhatsApp Business) | Só no sistema; não sincroniza com as etiquetas do celular |
| 11 | Bloquear contato | Não tem | Sim | |
| 12 | Grupos | Não tem | Sim | Hoje são descartados |
| 13 | Foto de perfil | Tem | — | |
| 14 | Mais de 100 conversas na lista (paginação) | Não tem | Sim (nosso banco) | Hoje a lista mostra só as 100 mais recentes |

## 2. Mensagens
| # | Função | Nosso chat | Dá para fazer? | Observação |
|---|---|---|---|---|
| 15 | Texto, emojis, Enter para enviar | Tem | — | |
| 16 | **Formatação** (*negrito*, _itálico_, ~tachado~, ```mono```) | Não tem | Sim (só na tela) | Hoje aparecem os símbolos crus |
| 17 | Links clicáveis + prévia do link | Não tem | Sim | |
| 18 | Foto, vídeo, documento, áudio, câmera | Tem | — | Até 16 MB, colar imagem funciona |
| 19 | Mensagem de voz | Tem | — | Sem pausar nem ouvir antes de enviar |
| 20 | Figurinhas | Tem | — | |
| 21 | GIF | Não tem | Sim | |
| 22 | Responder (citar) | Tem | — | |
| 23 | Encaminhar | Parecido | Sim | Vai sem o selo "Encaminhada" |
| 24 | Reagir | Parecido | Sim | Só 6 reações rápidas, sem o seletor completo |
| 25 | **Editar mensagem** (até 15 min) | Não tem | Sim | |
| 26 | Apagar para todos (até 2 dias) | Parecido | Sim | Nosso limite é 48h, só no Baileys |
| 27 | **Apagar para mim** | Não tem | Sim | |
| 28 | Favoritar (estrela) | Parecido | Sim | Só no sistema |
| 29 | Fixar mensagem | Parecido | Sim | Só no sistema, uma por conversa |
| 30 | Copiar | Tem | — | |
| 31 | Selecionar várias (apagar/encaminhar em lote) | Não tem | Sim | |
| 32 | Tiques (enviada, entregue, lida) e dados da mensagem | Tem | — | Não grava a hora em que foi lida |
| 33 | **Reenviar a que falhou** | Não tem | Sim | Ver U2 |
| 34 | Mensagem apagada pela cliente | Tem | — | "Esta mensagem foi apagada" |
| 35 | Edição feita pela cliente | Não tem | Sim | Hoje fica o texto antigo |
| 36 | Reação da cliente | Tem | — | |
| 37 | Enquete criada pela atendente | Não tem | Sim | Só a automação usa |
| 38 | Localização | Parecido | Sim | Recebe; não envia |
| 39 | Cartão de contato | Tem | — | |
| 40 | Ver uma vez / vídeo redondo | Parecido | Sim | Só pelas respostas rápidas |
| 41 | Mensagens temporárias | Não tem | Sim | |

## 3. Mídia
| # | Função | Nosso chat | Dá para fazer? | Observação |
|---|---|---|---|---|
| 42 | Visualizador de fotos (abrir grande, passar para o lado) | Parecido | Sim (tela) | Hoje abre numa aba nova |
| 43 | Abas de mídia, documentos e links no painel | Parecido | Sim (nosso banco) | Só as 9 últimas fotos já carregadas |
| 44 | Velocidade do áudio (1x / 1,5x / 2x) | Não tem | Sim (tela) | |
| 45 | Transcrição de áudio | Não tem | Sim, com IA nossa (Gemini) | O WhatsApp faz no celular; não passa pela conexão |
| 46 | Baixar arquivos | Tem | — | |

## 4. Presença e leitura
| # | Função | Nosso chat | Dá para fazer? | Observação |
|---|---|---|---|---|
| 47 | Ver "digitando…" da cliente | Tem | — | |
| 48 | Mostrar "digitando…" para a cliente | Tem | — | "Gravando áudio…" só nas respostas rápidas |
| 49 | Online / visto por último | Não tem | Sim (depende da privacidade dela) | |
| 50 | **Confirmação de leitura** (a cliente ver os tiques azuis) | Não tem | Sim | Hoje ler no sistema não avisa o WhatsApp |

## 5. Dentro da conversa
| # | Função | Nosso chat | Dá para fazer? | Observação |
|---|---|---|---|---|
| 51 | Buscar na conversa | Parecido | Sim | Só nas mensagens já carregadas |
| 52 | Ir para uma data | Não tem | Sim | |
| 53 | Divisória "mensagens não lidas" e abrir nela | Não tem | Sim | |
| 54 | Botão "ir para o fim" com contador | Tem | — | |
| 55 | Carregar mais antigas | Tem | — | |

## 6. Notificações e conexão
| # | Função | Nosso chat | Dá para fazer? | Observação |
|---|---|---|---|---|
| 56 | Som, aviso do computador, contador na aba | Tem | — | |
| 57 | Silenciar por conversa | Não tem | Sim | Junto com o 6 |
| 58 | Conectar por QR, reconectar sozinho | Tem | — | |
| 59 | Mensagem esperando a conexão voltar (fila) | Não tem | Sim | Hoje falha na hora |
| 60 | Histórico ao conectar | Parecido | Sim | 90 dias, sem mídia, sem grupos |

## 7. Coisas que só o nosso tem (o WhatsApp não tem)
Respostas rápidas com várias partes e variáveis · mensagens agendadas com repetição · campanhas · robô e conversa guiada · funil · transferência com recado · atendente responsável · notas internas · cobrança Pix · sugestão e reescrita por IA · resumo da conversa · painel da gestora · marca de quem enviou e "Automático".

## 8. Fora do escopo (não recomendo)
Chamadas de voz/vídeo, status/stories, canais, comunidades: pouco uso no atendimento e/ou exigem peças extras.

## Fontes
Inventário: código do projeto (apps/api/src/modules/whatsapp, apps/web/src/components/whatsapp).
WhatsApp/Baileys: github.com/WhiskeySockets/Baileys, baileys.wiki (sending-messages, message-actions, chat-management, events, release-notes/v7-2-3), faq.whatsapp.com (editar e apagar mensagens, listas, transcrição, etiquetas, respostas rápidas), blog.whatsapp.com (ago/2026).
