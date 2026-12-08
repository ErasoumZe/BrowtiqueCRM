# Browtique CRM — estado do projeto

Atualizado em 08/12/2026. Repositório: https://github.com/ErasoumZe/BrowtiqueCRM

CRM da **Browtique — Sobrancelhas & Estética** (Loren Freitas). Objetivo: atendimento mais rápido no WhatsApp,
captação e gestão interna, substituindo o WaSeller por completo.

Legenda: ✅ pronto e testado · 🟡 parcial / pronto mas não ligado · ⬜ falta fazer · ➖ não se aplica ao studio · 🙋 depende de você

---

## 0. O que depende de você (onde atacar agora)

Tudo o que dava para construir sem você está pronto. Isto é o que trava o resto:

| # | O quê | Por que só você | O que destrava |
|---|---|---|---|
| 1 | 🙋 **Acesso ao GitHub neste computador** | O Windows está logado no GitHub como **CicluzSistemaEquipe**, que não tem permissão no repositório **ErasoumZe/BrowtiqueCRM**. Os commits mais novos estão salvos aqui, mas não subiram. | Subir o código (backup e hospedagem). Basta entrar com a conta ErasoumZe no Git do Windows ou dar acesso à outra conta no repositório. |
| 2 | 🙋 **Expediente do studio e das profissionais de 07:00 às 20:00** | É a configuração real do studio (Serviços e horários). A agenda já mostra 07:00–20:00, mas só aceita marcar dentro do expediente cadastrado (hoje começa às 09:00). | Marcar das 07:00 às 20:00, como a Julya pediu. |
| 3 | 🙋 **Ligar as mensagens da Julya** em Automações | Tudo começa desligado para nada sair sem querer pelo seu chip. | Mensagem ao agendar (políticas / retorno) e lembrete da véspera (primeiro atendimento / lembrete). |
| 4 | 🙋 **Chave da IA (Anthropic)** | Precisa de conta e cartão no Console da Anthropic. Vai no arquivo `apps/api/.env` como `ANTHROPIC_API_KEY`. | Botão ✨ de sugerir resposta e o resumo da conversa. Custo estimado: menos de 1 centavo de dólar por sugestão. |
| 5 | 🙋 **Decidir o número do studio** | Conexão direta (grátis, risco de bloqueio do número) × API oficial da Meta (verificação da empresa; 1.000 conversas de atendimento grátis/mês, depois ≈ R$ 0,035 cada). | Usar no número de verdade, robô e campanhas no dia a dia. |
| 6 | 🙋 **Hospedagem e domínio** | Conta e pagamento (ex.: Railway/Hostinger + Supabase). | Usar fora do seu computador, no celular da equipe. |
| 7 | 🙋 **Testes reais** | Precisam de pessoas e aparelhos reais: Pix lido por app de banco, voz no celular, confirmação 1/2, robô e SAIR com uma cliente de teste. | Confiança para desligar o WaSeller. |
| 8 | 🙋 **Pagamento por cartão (link)** | Saber qual maquininha/banco o studio usa (Mercado Pago, Stone, InfinitePay…). | Cliente pagar com cartão pelo chat. |
| 9 | 🙋 **Revisar a base de conhecimento da IA e o menu do robô** | São informações do studio (valores, cuidados, formas de pagamento). | Respostas certas do robô e da IA. |
| 10 | 🙋 **Fonte Blacker Sans** | É paga; só se a Loren tiver a licença. | Títulos com a fonte oficial da marca. |

---

## 1. Como o projeto é feito

| Parte | Tecnologia |
|---|---|
| Monorepo | npm workspaces: `packages/shared` (regras e validações), `apps/api`, `apps/web` |
| API | Node + TypeScript, Fastify 5, Zod 4 |
| Telas | React 19 + TypeScript, React Router, Vite, Tailwind 4, ícones Lucide, arrastar com dnd-kit |
| Banco | PostgreSQL (Supabase em produção); PGlite (Postgres embutido) no desenvolvimento e nos testes |
| WhatsApp | Simulador (testes), **conexão direta Baileys** (em uso no chip de teste), API oficial da Meta (pronta, não ligada), Evolution API (legado) |
| IA | Claude (Anthropic), modelo Claude Opus 5.5, só com chave configurada |
| Testes | Vitest (regras e API) + Playwright (ponta a ponta no navegador) |

**Rodar local:** `npm run dev` (API em :3333, telas em :5173). Login de teste: `loren@browtique.test`.
**Testes:** `npm test` (376 testes) · `npx playwright test` (14 fluxos completos) · `npm run typecheck` · `npm run build`.

**Configuração (arquivo `apps/api/.env`, nunca vai para o GitHub):** `WHATSAPP_PROVIDER` (simulador | baileys | meta),
`WHATSAPP_AUTH_DIR`, `WHATSAPP_WEBHOOK_SECRET`, `META_*`, `DATABASE_URL`, `S3_*`, `ANTHROPIC_API_KEY`. Modelo em `apps/api/.env.example`.

---

## 2. O que já foi feito

### Fase 1 — Base e agenda
- ✅ Login, convite por link, usuárias, **permissões por tela**.
- ✅ Clientes: cadastro com máscaras, busca sem acento, LGPD (anonimizar), importação da planilha do WaSeller,
  **e-mail, cidade e "como conheceu o studio"** (novo), **exportar para planilha** (novo, só admin).
- ✅ Agenda por profissional, expedientes, bloqueios, sem horário sobreposto.
  **Novo:** grade de **30 em 30 min das 07:00 às 20:00**, **prévia do horário vago ao passar o mouse**,
  **duração editável** ao marcar e ao remarcar.
- ✅ Ficha clínica: anamnese, fotos protegidas, autorização de imagem.
- ✅ **Tela inicial em widgets estilo iPhone**: arrastar, tamanhos P/M/G, tirar e pôr widgets, salva por pessoa;
  vendas, desempenho da equipe, calendário com próximos horários, clientes sem resposta, galeria, funil, serviços mais vendidos,
  aniversários, estoque baixo e atalhos; filtros por período e por profissional.

### Fase 2 — Financeiro
- ✅ Caixa, repasses por profissional e acerto do mês, estoque com venda pelo carrinho.

### Fase 3 — WhatsApp, funil, automações, robô, IA, campanhas e multiatendimento
- ✅ Caixa de entrada em tempo real, conexão direta por QR Code, conector Meta pronto, chat completo no estilo WhatsApp
  (citar, reagir, apagar, voz, figurinha, contato, emojis), respostas rápidas e scripts, funil kanban, Pix pelo chat.
- ✅ **Filtros novos:** Sem atendente, Robô atendendo. **Marcar como não lida.**
- ✅ **Avisos de mensagem nova** (som, contador na aba e notificação do navegador); cada aparelho liga em WhatsApp › "Ligar avisos".
- ✅ **Automações** com as **mensagens da Julya** (pedido de 08/12):
  - **Ao agendar:** cliente nova recebe a confirmação com **Políticas de Atendimento** e endereço; quem já veio recebe a mensagem de **retorno**
    ("⏰ Próximo agendamento…").
  - **Na véspera:** cliente nova recebe **Primeiro atendimento** (com serviço, valor e "Podemos confirmar?"); quem já veio recebe o **Lembrete**.
  - Variáveis novas: `#dia` (Hoje/Amanhã/Quarta), `#diaSemana` (Quarta), `#dataExtenso` (9 de Dezembro), `#valor` (R$ 50,00).
  - "Cliente nova" = sem horário anterior e cadastrada até 7 dias antes de marcar (as importadas do WaSeller contam como quem já veio).
  - Também: aniversário, pós-atendimento, follow-up do funil, mensagens agendadas; janela, teto por dia, intervalo, pausar tudo.
- ✅ **Etapa 4 — Robô de atendimento:** começa em conversa nova e/ou fora do horário; menu em números editável; palavras-chave;
  serviços e valores do cadastro; **agendamento pelo robô** (serviço → 3 próximos horários livres → nome e nascimento se for nova → marca na agenda);
  "falar com atendente" e "não entendeu duas vezes" chamam a equipe; fica quieto quando a equipe respondeu há pouco. Tela **Robô**.
- ✅ **Etapa 4 — IA (Claude):** botão ✨ sugere a resposta no campo (a atendente revisa e envia); resumo da conversa no painel do contato;
  base de conhecimento e jeito de escrever editáveis. 🙋 Falta a chave.
- ✅ **Etapa 5 — Campanhas:** público (todas, aniversariantes do mês, sem vir há X dias, quem fez um serviço, etapa do funil, lista colada),
  prévia, teste para mim, termo de consentimento, intervalo sorteado, pausa a cada X, horário permitido, pausar/retomar/cancelar,
  relatório por destinatária e planilha. **SAIR / VOLTAR A RECEBER** (LGPD) vale para campanhas e mensagens de divulgação.
- ✅ **Etapa 6 — Multiatendimento:** transferir com recado e "urgente", assinatura automática (*Julya:*), mensagem de encerramento,
  encerrar inativas sozinho, **painel do atendimento** (esperando agora, sem atendente, conversas, mensagens e tempo médio de resposta por atendente).

---

## 3. Mapa do WaSeller → Browtique

Baseado no documento `WaSeller-funcionalidades.md` (fica fora do GitHub).

### CRM / Kanban
| Funcionalidade do WaSeller | Status | Observação |
|---|---|---|
| Vários CRMs com abas coloridas; criar, renomear, ordenar, excluir | ✅ | Funis com etapas |
| Cards, arrastar entre abas, busca | ✅ | |
| Exportar aba (planilha) | ✅ | Exporta o funil inteiro com a etapa de cada contato |
| Ocultar aba, duplicar ao mover, ações em lote, limpar aba | ⬜ | Pouco usados; ficam para depois |
| Etiquetas do WhatsApp Business | ➖ | O funil substitui |
| Zoom, posição do menu, atalhos de teclado | ⬜ | |

### Funil de vendas (relatórios)
| Funcionalidade | Status | Observação |
|---|---|---|
| Receita, conversão, média por etapa | ✅ | Também no widget Funil da tela inicial |
| Exportar para Excel | ✅ | |
| Gráfico pizza/pirâmide | ⬜ | Tabela com barras já mostra o mesmo |

### Perfil do contato (lead)
| Funcionalidade | Status | Observação |
|---|---|---|
| Nome, nascimento, telefone, CPF | ✅ | |
| E-mail, cidade, origem do lead | ✅ | "Como conheceu o studio" |
| Sexo, empresa, cargo | ➖ | Não fazem sentido para o studio |
| Exportar perfis (.xlsx) | ✅ | CSV que o Excel abre direto |
| Sincronizar com Google Contatos | ⬜ | |

### Respostas rápidas
| Funcionalidade | Status |
|---|---|
| Texto, mídia, scripts, "digitando…", categorias, atalho "/", variáveis | ✅ |
| Visualização única, vídeo circular, "gravando áudio…", Pix/contato/figurinha dentro da resposta rápida | ⬜ |

### Envio em massa (campanhas)
| Funcionalidade | Status |
|---|---|
| Assistente (público → mensagem → ritmo → revisão → envio → resultados) | ✅ |
| Público por funil, aniversariantes, filtros, lista | ✅ |
| Intervalo, pausa a cada X, pausar/retomar, enviar teste | ✅ |
| Relatórios, termo anti-spam, SAIR | ✅ |

### Automação
| Funcionalidade | Status | Observação |
|---|---|---|
| Autoatendimento (primeira mensagem, fora do horário, palavra-chave) | ✅ | Robô |
| Fluxos com perguntas e opções | 🟡 | Menu de 1 nível + agendamento; editor visual ⬜ |
| Follow-up, agendamento de mensagens, relatório de não enviados | ✅ | |
| Recorrência nas mensagens agendadas, gatilho por anúncio da Meta | ⬜ | Anúncio precisa da API oficial 🙋 |

### Multiatendimento
| Funcionalidade | Status |
|---|---|
| Identificação e assinatura da atendente | ✅ |
| Transferir com recado e urgência | ✅ |
| Sem atendimento / em atendimento | ✅ |
| Encerrar com mensagem e encerrar inativos | ✅ |
| Painel do gestor | ✅ |

### IA
| Funcionalidade | Status | Observação |
|---|---|---|
| Sugerir resposta, resumo, base de conhecimento | ✅ 🙋 | Falta a chave |
| IA respondendo sozinha | ⬜ | Só depois de testar bem a sugestão |
| Transcrever áudio | ⬜ 🙋 | Precisa de outro serviço (Gemini ou Whisper) |
| Tradutor, corretor, variar mensagem | ⬜ | |

### Integrações e sistema
| Funcionalidade | Status | Observação |
|---|---|---|
| API oficial da Meta | 🟡 🙋 | Conector pronto; falta verificação da empresa |
| Webhooks, API própria, Meta Pixel | ⬜ | Só se forem usar anúncios |
| Notificações | ✅ | No navegador (computador e celular com o app instalado) |
| Instalar como app no celular | ✅ | "Adicionar à tela de início" |
| Backup | ⬜ 🙋 | Automático no Supabase, junto com a hospedagem |

---

## 4. Ficou para depois (registrado)

- ⬜ Editor visual de fluxos do robô e submenus com vários níveis.
- ⬜ Botões e listas de toque (só na API oficial da Meta; na conexão direta o menu é por números).
- ⬜ Remarcar e cancelar pelo robô (hoje ele marca; remarcar segue pelo aviso para a equipe).
- ⬜ Sinal pelo Pix no agendamento do robô.
- ⬜ IA respondendo sozinha; transcrição de áudio; tradutor/corretor.
- ⬜ Recorrência nas mensagens agendadas; ocultar/duplicar abas; ações em lote no funil.
- ⬜ Webhooks, API própria e Meta Pixel.

---

## 5. Checklist geral

### Feito
- [x] Login, convite, usuárias e permissões por tela
- [x] Clientes (cadastro, busca, LGPD, importação, perfil com origem, exportação)
- [x] Agenda (30 em 30 min, 07–20 h, prévia ao passar o mouse, duração editável)
- [x] Ficha clínica
- [x] Tela inicial em widgets (arrastar, tamanhos, filtros)
- [x] Caixa, repasses, estoque
- [x] WhatsApp completo (tempo real, chat, mídia, voz, respostas rápidas, Pix, avisos, não lida)
- [x] Funil com relatório e exportação
- [x] Automações com as mensagens da Julya (políticas, primeiro atendimento, lembrete, retorno)
- [x] Etapa 4 — Robô de atendimento com agendamento
- [x] Etapa 4 — IA (sugestão e resumo)
- [x] Etapa 5 — Campanhas com SAIR
- [x] Etapa 6 — Multiatendimento e painel do atendimento

### Depende de você 🙋 (ver seção 0)
- [ ] Acesso ao GitHub (conta ErasoumZe neste computador)
- [ ] Expediente 07:00–20:00 em Serviços e horários
- [ ] Ligar as mensagens da Julya em Automações
- [ ] Chave da IA (Anthropic)
- [ ] Número do studio: conexão direta × Meta
- [ ] Hospedagem e domínio
- [ ] Testes reais com cliente de teste (Pix, voz, 1/2, robô, SAIR)
- [ ] Maquininha/banco para o link de cartão
- [ ] Revisar base de conhecimento da IA e o menu do robô
- [ ] Treinar a equipe e desligar o WaSeller
