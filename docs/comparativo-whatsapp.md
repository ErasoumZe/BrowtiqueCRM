# Comparativo: chat do Browtique × WhatsApp Web (17/12/2026)

> **Atualização 17/12:** os 3 urgentes, todos os itens que estavam como "Não tem" e os 14 "Parecido" foram feitos (marcados ✅).
> Fica de fora só o que está em "Fora do escopo".

Legenda — **Tem**: igual ou melhor que o WhatsApp · **Parecido**: existe, mas com diferença · **Não tem**.
Coluna "Dá para fazer?": se a conexão que usamos (Baileys, a mesma do WhatsApp Web) permite.

## Urgente (antes de qualquer função nova) — ✅ feitos e publicados em 17/12
| # | Item | Situação |
|---|---|---|
| U1 | **Atualizar o Baileys** | Usamos a versão 7.1.1, que tem uma falha de segurança crítica. O próprio Baileys pede 7.2.2 ou mais nova (atual: 7.2.3). |
| U2 | **Reenviar mensagem que falhou** | Hoje fica "Não enviada", sem botão para tentar de novo, e o texto digitado some do campo. |
| U3 | **Registrar por que o WhatsApp desconectou** | Ontem a sessão caiu entre 16:12 e 16:22 e o log não guarda horário nem motivo. |

## 1. Lista de conversas
| # | Função | Nosso chat | Dá para fazer? | Observação |
|---|---|---|---|---|
| 1 | Buscar por nome/telefone | Tem | — | Ctrl+K |
| 2 | Buscar no conteúdo das mensagens (todas as conversas) | ✅ Tem (17/12) | Sim (no nosso banco) | |
| 3 | Filtros (Todas, Não lidas, Minhas, Sem atendente, Robô) | Tem (mais que o WhatsApp) | — | + abas por etapa do funil e por etiqueta |
| 4 | Fixar conversa | ✅ Tem (17/12) | Sim | Fixa no sistema e no celular do studio (e o que fixarem no celular aparece aqui) |
| 5 | Arquivar conversa | ✅ Tem (17/12) | Sim | Aba "Arquivadas"; volta sozinha quando a cliente escreve |
| 6 | Silenciar conversa | ✅ Tem (17/12) | Sim | |
| 7 | Marcar como não lida | ✅ Tem (17/12) | Sim | Vale no sistema e no celular; ler no celular também limpa aqui |
| 8 | **Apagar conversa** | ✅ Tem (17/12) | Sim | |
| 9 | Limpar conversa (apagar as mensagens e manter o contato) | ✅ Tem (17/12) | Sim | |
| 10 | Etiquetas | ✅ Tem (17/12) | Sim (WhatsApp Business) | Sincronizam com as etiquetas do WhatsApp Business nos dois sentidos (conta comum: ficam só no sistema) |
| 11 | Bloquear contato | ✅ Tem (17/12) | Sim | |
| 12 | Grupos | ✅ Tem (17/12) | Sim | Recebe e responde; mostra quem mandou; sem funil, robô ou automações |
| 13 | Foto de perfil | Tem | — | |
| 14 | Mais de 100 conversas na lista (paginação) | ✅ Tem (17/12) | Sim (nosso banco) | Botão "Carregar mais conversas" |

## 2. Mensagens
| # | Função | Nosso chat | Dá para fazer? | Observação |
|---|---|---|---|---|
| 15 | Texto, emojis, Enter para enviar | Tem | — | |
| 16 | **Formatação** (*negrito*, _itálico_, ~tachado~, ```mono```) | ✅ Tem (17/12) | Sim (só na tela) | *negrito*, _itálico_, ~tachado~, ```mono```, `código`, "> citação" |
| 17 | Links clicáveis + prévia do link | ✅ Tem (17/12) | Sim | |
| 18 | Foto, vídeo, documento, áudio, câmera | Tem | — | Até 16 MB, colar imagem funciona |
| 19 | Mensagem de voz | Tem | — | Sem pausar nem ouvir antes de enviar |
| 20 | Figurinhas | Tem | — | |
| 21 | GIF | ✅ Tem (17/12) | Sim | |
| 22 | Responder (citar) | Tem | — | |
| 23 | Encaminhar | ✅ Tem (17/12) | Sim | Vai com o selo "Encaminhada"; a recebida encaminhada também mostra o selo |
| 24 | Reagir | ✅ Tem (17/12) | Sim | 6 rápidas + botão "+" com todos os emojis |
| 25 | **Editar mensagem** (até 15 min) | ✅ Tem (17/12) | Sim | |
| 26 | Apagar para todos (até 2 dias e 12 horas) | ✅ Tem (17/12) | Sim | Mesmo limite do WhatsApp (60 horas); a API oficial da Meta não permite apagar |
| 27 | **Apagar para mim** | ✅ Tem (17/12) | Sim | |
| 28 | Favoritar (estrela) | ✅ Tem (17/12) | Sim | Vai para o celular do studio e volta |
| 29 | Fixar mensagem | ✅ Tem (17/12) | Sim | Até 3 por conversa, por 24 horas, 7 ou 30 dias; a cliente também vê fixada |
| 30 | Copiar | Tem | — | |
| 31 | Selecionar várias (apagar/encaminhar em lote) | ✅ Tem (17/12) | Sim | |
| 32 | Tiques (enviada, entregue, lida) e dados da mensagem | Tem | — | Não grava a hora em que foi lida |
| 33 | **Reenviar a que falhou** | ✅ Tem (17/12) | Sim | Botões "Tentar de novo" e "Descartar" |
| 34 | Mensagem apagada pela cliente | Tem | — | "Esta mensagem foi apagada" |
| 35 | Edição feita pela cliente | ✅ Tem (17/12) | Sim | Mostra o texto novo com "editada" |
| 36 | Reação da cliente | Tem | — | |
| 37 | Enquete criada pela atendente | ✅ Tem (17/12) | Sim | Anexo › Enquete (até 12 opções) |
| 38 | Localização | ✅ Tem (17/12) | Sim | Envia: localização atual, a do studio (guardada no computador) ou link do Google Maps colado |
| 39 | Cartão de contato | Tem | — | |
| 40 | Ver uma vez / vídeo redondo | ✅ Tem (17/12) | Sim | Opções no anexo, além das respostas rápidas; selo "Visualização única" |
| 41 | Mensagens temporárias | ✅ Tem (17/12) | Sim | |

## 3. Mídia
| # | Função | Nosso chat | Dá para fazer? | Observação |
|---|---|---|---|---|
| 42 | Visualizador de fotos (abrir grande, passar para o lado) | ✅ Tem (17/12) | Sim (tela) | Abre por cima do chat, setas e ← →, miniaturas, baixar, "ver na conversa" |
| 43 | Abas de mídia, documentos e links no painel | ✅ Tem (17/12) | Sim (nosso banco) | Mídia, Documentos e Links da conversa inteira |
| 44 | Velocidade do áudio (1x / 1,5x / 2x) | ✅ Tem (17/12) | Sim (tela) | |
| 45 | Transcrição de áudio | ✅ Tem (17/12) | Sim, com IA nossa (Gemini) | Botão "Transcrever" no áudio (Gemini; a atendente decide) |
| 46 | Baixar arquivos | Tem | — | |

## 4. Presença e leitura
| # | Função | Nosso chat | Dá para fazer? | Observação |
|---|---|---|---|---|
| 47 | Ver "digitando…" da cliente | Tem | — | |
| 48 | Mostrar "digitando…" para a cliente | Tem | — | "Gravando áudio…" só nas respostas rápidas |
| 49 | Online / visto por último | ✅ Tem (17/12) | Sim (depende da privacidade dela) | |
| 50 | **Confirmação de leitura** (a cliente ver os tiques azuis) | ✅ Tem (17/12) | Sim | Abrir a conversa marca como lida no WhatsApp |

## 5. Dentro da conversa
| # | Função | Nosso chat | Dá para fazer? | Observação |
|---|---|---|---|---|
| 51 | Buscar na conversa | ✅ Tem (17/12) | Sim | Em todas as mensagens (no servidor); pula direto até a antiga |
| 52 | Ir para uma data | ✅ Tem (17/12) | Sim | |
| 53 | Divisória "mensagens não lidas" e abrir nela | ✅ Tem (17/12) | Sim | |
| 54 | Botão "ir para o fim" com contador | Tem | — | |
| 55 | Carregar mais antigas | Tem | — | |

## 6. Notificações e conexão
| # | Função | Nosso chat | Dá para fazer? | Observação |
|---|---|---|---|---|
| 56 | Som, aviso do computador, contador na aba | Tem | — | |
| 57 | Silenciar por conversa | ✅ Tem (17/12) | Sim | Junto com o 6 |
| 58 | Conectar por QR, reconectar sozinho | Tem | — | |
| 59 | Mensagem esperando a conexão voltar (fila) | ✅ Tem (17/12) | Sim | "Na fila": sai sozinha quando o WhatsApp reconecta (até 24 h) |
| 60 | Histórico ao conectar | ✅ Tem (17/12) | Sim | Até 1 ano, com grupos; fotos/áudios antigos baixam quando a equipe toca em "Baixar" (vale a partir da próxima leitura do QR) |

## 7. Coisas que só o nosso tem (o WhatsApp não tem)
Respostas rápidas com várias partes e variáveis · mensagens agendadas com repetição · campanhas · robô e conversa guiada · funil · transferência com recado · atendente responsável · notas internas · cobrança Pix · sugestão e reescrita por IA · resumo da conversa · painel da gestora · marca de quem enviou e "Automático".

## 8. Fora do escopo (não recomendo)
Chamadas de voz/vídeo, status/stories, canais, comunidades: pouco uso no atendimento e/ou exigem peças extras.

## Fontes
Inventário: código do projeto (apps/api/src/modules/whatsapp, apps/web/src/components/whatsapp).
WhatsApp/Baileys: github.com/WhiskeySockets/Baileys, baileys.wiki (sending-messages, message-actions, chat-management, events, release-notes/v7-2-3), faq.whatsapp.com (editar e apagar mensagens, listas, transcrição, etiquetas, respostas rápidas), blog.whatsapp.com (ago/2026).
