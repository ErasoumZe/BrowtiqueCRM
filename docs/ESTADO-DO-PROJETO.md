# Browtique CRM — estado do projeto

Atualizado em 08/12/2026. Repositório: https://github.com/ErasoumZe/BrowtiqueCRM

CRM da **Browtique — Sobrancelhas & Estética** (Loren Freitas). Objetivo: atendimento mais rápido no WhatsApp,
captação e gestão interna, substituindo o WaSeller por completo.

Legenda: ✅ pronto e testado · 🟡 parcial / pronto mas não ligado · ⬜ falta fazer · ➖ não se aplica ao studio · 🙋 depende de você

---

## 0. O que depende de você (onde atacar agora)

Todo o mapa do WaSeller que dava para construir sem você está pronto (seção 3). Isto é o que trava o resto:

| # | O quê | Por que só você | O que destrava |
|---|---|---|---|
| 1 | 🙋 **Chave da IA (Anthropic)** | Precisa de conta e cartão no Console da Anthropic. Vai no arquivo `apps/api/.env` como `ANTHROPIC_API_KEY`. | Sugerir resposta, resumo, corrigir/variar/traduzir e a IA respondendo sozinha. Custo estimado: menos de 1 centavo de dólar por uso. |
| 2 | 🙋 **Decidir o número do studio** | Conexão direta (grátis, risco de bloqueio do número) × API oficial da Meta (verificação da empresa; 1.000 conversas de atendimento grátis/mês, depois ≈ R$ 0,035 cada). | Usar no número de verdade; botões de toque e gatilho por anúncio só existem na API oficial. |
| 3 | 🙋 **Hospedagem (gratuita) e domínio** | Criar as contas (pedem cartão ou identidade) e o domínio. O servidor precisa ficar **sempre ligado** (WhatsApp, automações e lembretes), então Vercel (funções que desligam; plano grátis não pode uso comercial) e os grátis de Render/Railway/Koyeb (dormem ou pouco crédito) não servem para a API. Proposta (12/2026): **Oracle Cloud Always Free** (servidor sempre ligado, São Paulo) com **Coolify** (painel grátis instalado nele: deploy pelo GitHub, variáveis, logs) + **Supabase grátis** (banco e fotos, São Paulo) + **Cloudflare** grátis (DNS, HTTPS, proteção e Tunnel, sem portas abertas) + **Resend** grátis (3.000 e-mails/mês, 100/dia; e-mail de senha e convites). **Enquanto o CRM não é aprovado, tudo grátis (decisão de 08/12):** sem domínio próprio. Endereço grátis `browtique.duckdns.org` (DuckDNS) apontando para o servidor da Oracle, com HTTPS grátis (Let's Encrypt pelo Coolify); e-mails de senha e convite pelo Gmail do studio (senha de app, até ~500 por dia). Cloudflare e Resend entram quando houver domínio (`browtique.com.br` estava livre, R$ 40/ano). Plano B: Railway Hobby (≈ US$ 5/mês). Hostinger fora por agora. | Usar fora do seu computador, no celular da equipe, e backup automático. |
| 4 | 🙋 **Testes reais** | Precisam de pessoas e aparelhos reais: Pix lido por app de banco, voz no celular, confirmação 1/2, robô, SAIR, visualização única e vídeo redondo com uma cliente de teste. | Confiança para desligar o WaSeller. |
| 5 | 🙋 **Maquininha e taxas reais** (a Loren cadastra) | Estão no aplicativo/contrato da maquininha do studio. A Loren cadastra em **Pagamentos › Nova maquininha** (taxa de débito, crédito à vista e cada parcela; por bandeira, se for diferente). | Caixa descontando a taxa certa, saldo líquido real e o simulador "quanto fica". Depois disso dá para pensar no link de cartão pelo chat. |
| 5b | 🙋 **Valores reais dos serviços** (a Loren cadastra em Serviços e horários) | Só o Design tem valor (R$ 50 no dinheiro/Pix, R$ 52 no cartão). Os outros estão "sob consulta" para a cliente. | Valores certos na agenda, no robô, na IA e nas mensagens. |
| 6 | 🙋 **Meta Pixel** (se for anunciar) | ID do Pixel e token do Gerenciador de Eventos da sua conta Meta. | Anúncios aprendem com quem virou cliente, marcou e pagou (Integrações › Meta Pixel). |
| 7 | 🙋 **Transcrever áudio** | Precisa de outro serviço com conta própria (Gemini ou Whisper da OpenAI); o Claude não ouve áudio. | Áudio da cliente vira texto na conversa. |
| 8 | 🙋 **Revisar o menu do robô e a base de conhecimento da IA** | São informações do studio (valores, cuidados, formas de pagamento). | Respostas certas do robô e da IA. |
| 9 | 🙋 **Fonte Blacker Sans** | É paga; só se a Loren tiver a licença. | Títulos com a fonte oficial da marca. |

**Pedidos da Julya (vídeos e áudios de 08/12):** tudo transcrito, comparado com o sistema e implementado — ver
[`docs/julya/README.md`](julya/README.md) (o que ela pediu, como ficou e o que confirmar com ela). Os prints dos vídeos ficam só no
computador, em `docs/julya/prints/` (têm dados de clientes).

**Dados zerados em 08/12** para a apresentação/entrega: clientes, conversas, mensagens, horários, funil, pagamentos, produtos e histórico.
Ficaram só a configuração (usuárias, profissionais, serviços, expedientes, funil e etapas, respostas rápidas, automações, robô).
Cópia de segurança do que havia: `apps/api/.data/backup-2026-12-08-antes-de-zerar` (fora do GitHub).
**Serviços como no studio (08/12):** Design, Buço, Henna e Tintura com Yara, Raissa e Julya; Brow Lamination com a Yara; Limpeza de
Pele e Micropigmentação (Brows e Labial) com a Loren. Durações pela média de mercado (a Julya ajusta ao agendar ou em Serviços).
Serviço sem valor aparece como "sob consulta" para a cliente.

**Já resolvido nesta rodada:** expediente voltou ao normal e a agenda aceita marcar das 07:00 às 20:00 (com aviso quando a profissional
precisa chegar mais cedo); as mensagens da Julya estão **ligadas** em Automações; as clientes de teste "Fictícia" foram removidas.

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
**Testes:** `npm test` (389 testes) · `npx playwright test` (14 fluxos completos) · `npm run typecheck` · `npm run build`.

**Configuração (arquivo `apps/api/.env`, nunca vai para o GitHub):** `WHATSAPP_PROVIDER` (simulador | baileys | meta),
`WHATSAPP_AUTH_DIR`, `WHATSAPP_WEBHOOK_SECRET`, `META_*`, `DATABASE_URL`, `S3_*`, `ANTHROPIC_API_KEY`. Modelo em `apps/api/.env.example`.

---

## 2. O que já foi feito

### Fase 1 — Base e agenda
- ✅ Login, convite por link, usuárias, **permissões por tela**.
- ✅ Clientes: cadastro com máscaras, busca sem acento, LGPD (anonimizar), importação da planilha do WaSeller,
  **e-mail, cidade e "como conheceu o studio"** (novo), **exportar para planilha** (novo, só admin).
- ✅ Agenda por profissional, expedientes, bloqueios, sem horário sobreposto.
  **Novo:** grade de **30 em 30 min das 07:00 às 20:00**; marcar vale das 07:00 às 20:00 **mesmo fora do expediente**
  (aviso de que a profissional chega mais cedo); **prévia do horário vago** ao passar o mouse; **arrastar** nos horários vagos
  escolhe início e fim; **puxar a borda** de um horário muda a duração; no formulário, **"Termina às"** com botões 30 min / 40 min / 1h / 1h30 / 2h.
- ✅ Ficha clínica: anamnese, fotos protegidas, autorização de imagem.
- ✅ **Tela inicial em widgets estilo iPhone**: arrastar, tamanhos P/M/G, tirar e pôr widgets, salva por pessoa;
  vendas, desempenho da equipe, calendário com próximos horários, clientes sem resposta, galeria, funil, serviços mais vendidos,
  aniversários, estoque baixo e atalhos; filtros por período e por profissional.

### Fase 2 — Financeiro
- ✅ Caixa, repasses por profissional e acerto do mês, estoque com venda pelo carrinho.
- ✅ **Pagamentos** (menu da administradora): maquininhas com a logo da empresa (Stone, PagBank, Cielo, Getnet, Rede, Mercado Pago,
  InfinitePay, Ton, SumUp, SafraPay), taxas de Pix, débito, crédito à vista e 2x–12x, iguais ou por bandeira (Visa, Mastercard, Elo,
  Hipercard, Amex); simulador "quanto fica" (taxa, quanto cai e quanto cobrar para repassar a taxa, com valor da parcela); valor no
  cartão por serviço com sugestão. No Caixa e na agenda, o recebimento no cartão pede maquininha, bandeira e parcelas e desconta a
  taxa (guardada no dia; mudar a taxa depois não mexe no passado). O saldo do Caixa é líquido: entradas − taxas − despesas.
  As logos são desenhadas no sistema nas cores de cada marca; se quiser as oficiais, é só mandar os arquivos.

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
- ✅ **Pendências do WaSeller (rodada final):**
  - Funil: **selecionar vários** cartões (mover, **copiar para outro funil**, excluir), **ocultar etapa**, **limpar etapa**, **pirâmide** no relatório.
  - Respostas rápidas: passos de **Pix** e **cartão de contato**; arquivos como **figurinha**, **visualização única** ou **vídeo redondo**;
    **"gravando áudio…"** antes de áudios.
  - Mensagens agendadas que **se repetem** (todo dia, semana, mês, ano). **Atalhos de teclado** no WhatsApp (Ctrl+K, Alt+↑/↓, Alt+1…5).
  - Robô com **submenus** (até 3 níveis; "0" volta). IA: **corrigir, deixar mais simpática, encurtar, variar, traduzir** e
    **responder sozinha** quando o robô não entende (só com a base de conhecimento; desligado por padrão).
  - **Integrações** (tela própria): backup completo, **contatos .vcf para o Google Contatos**, **webhooks** assinados,
    **API própria** com chave, **Meta Pixel** (API de Conversões, telefone só em hash).

---

## 3. Mapa do WaSeller → Browtique

Baseado no documento `WaSeller-funcionalidades.md` (fica fora do GitHub).

### CRM / Kanban
| Funcionalidade do WaSeller | Status | Observação |
|---|---|---|
| Vários CRMs com abas coloridas; criar, renomear, ordenar, excluir | ✅ | Funis com etapas |
| Cards, arrastar entre abas, busca | ✅ | |
| Exportar aba (planilha) | ✅ | Exporta o funil inteiro com a etapa de cada contato |
| Ocultar aba, duplicar ao mover, ações em lote, limpar aba | ✅ | "Selecionar vários" (mover/copiar/excluir), menu da etapa |
| Etiquetas do WhatsApp Business | ➖ | O funil substitui |
| Atalhos de teclado | ✅ | No WhatsApp: Ctrl+K, Alt+↑/↓, Alt+1…5 |
| Zoom, posição do menu | ➖ | O navegador já faz (Ctrl + / Ctrl −); o menu fica fixo do lado, como em todo o sistema |

### Funil de vendas (relatórios)
| Funcionalidade | Status | Observação |
|---|---|---|
| Receita, conversão, média por etapa | ✅ | Também no widget Funil da tela inicial |
| Exportar para Excel | ✅ | |
| Gráfico pizza/pirâmide | ✅ | Pirâmide do funil no Relatório |

### Perfil do contato (lead)
| Funcionalidade | Status | Observação |
|---|---|---|
| Nome, nascimento, telefone, CPF | ✅ | |
| E-mail, cidade, origem do lead | ✅ | "Como conheceu o studio" |
| Sexo, empresa, cargo | ➖ | Não fazem sentido para o studio |
| Exportar perfis (.xlsx) | ✅ | CSV que o Excel abre direto |
| Levar contatos para o Google Contatos | ✅ | Arquivo .vcf em Integrações (o Google importa). Sincronização automática exigiria login Google 🙋 |

### Respostas rápidas
| Funcionalidade | Status |
|---|---|
| Texto, mídia, scripts, "digitando…", categorias, atalho "/", variáveis | ✅ |
| Visualização única, vídeo redondo, figurinha, "gravando áudio…", Pix e contato dentro da resposta rápida | ✅ |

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
| Fluxos com perguntas e opções | ✅ | Submenus até 3 níveis, editados em árvore na tela Robô, + agendamento |
| Follow-up, agendamento de mensagens, relatório de não enviados | ✅ | |
| Recorrência nas mensagens agendadas | ✅ | Todo dia / semana / mês / ano |
| Gatilho por anúncio da Meta | ⬜ 🙋 | Só existe na API oficial (decisão do número) |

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
| IA respondendo sozinha | ✅ 🙋 | Quando o robô não entende; só com a base; desligado por padrão |
| Tradutor, corretor, variar mensagem | ✅ 🙋 | Botão ✨ com texto escrito |
| Transcrever áudio | ⬜ 🙋 | Precisa de outro serviço (Gemini ou Whisper) com conta própria |

### Integrações e sistema
| Funcionalidade | Status | Observação |
|---|---|---|
| API oficial da Meta | 🟡 🙋 | Conector pronto; falta verificação da empresa |
| Webhooks, API própria | ✅ | Tela Integrações |
| Meta Pixel / API de Conversões | ✅ 🙋 | Pronto e desligado; falta ID do Pixel e token |
| Notificações | ✅ | No navegador (computador e celular com o app instalado) |
| Instalar como app no celular | ✅ | "Adicionar à tela de início" |
| Backup | ✅ | Download completo em Integrações; automático 🙋 junto com a hospedagem |

---

## 4. Ficou para depois (registrado)

- ⬜ 🙋 Botões e listas de toque e gatilho por anúncio (só na API oficial da Meta; na conexão direta o menu é por números).
- ⬜ 🙋 Transcrição de áudio (outro serviço, com conta).
- ⬜ 🙋 Sincronização automática com o Google Contatos (login Google); hoje é pelo arquivo .vcf.
- ⬜ Remarcar e cancelar pelo robô (hoje ele marca; remarcar segue pelo aviso para a equipe).
- ⬜ Sinal pelo Pix no agendamento do robô (o Pix já existe nas respostas rápidas e no chat).

---

## 5. Checklist geral

### Feito
- [x] Login, convite, usuárias e permissões por tela
- [x] Clientes (cadastro, busca, LGPD, importação, perfil com origem, exportação)
- [x] Agenda (30 em 30 min, marcar 07–20 h fora do expediente, prévia, arrastar para escolher a duração, puxar a borda)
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
- [x] Funil: lote, copiar para outro funil, ocultar/limpar etapa, pirâmide
- [x] Respostas rápidas: Pix, contato, figurinha, visualização única, vídeo redondo, "gravando áudio…"
- [x] Mensagens que se repetem e atalhos de teclado
- [x] Robô com submenus; IA corrige, varia, traduz e responde sozinha
- [x] Integrações: backup, contatos para o Google, webhooks, API própria, Meta Pixel
- [x] Expediente normal + marcar 07–20 h; mensagens da Julya ligadas
- [x] Serviços e quem faz cada um como no studio; "sob consulta" quando não tem valor
- [x] Pagamentos: maquininhas, taxas por bandeira e parcela, simulador, valor no cartão, taxa descontada no Caixa
- [x] Guia "Para começar" na tela inicial da Loren (valores, maquininha, WhatsApp), que some quando tudo está pronto
- [x] Elisângela: Depilação, comissão de 50% como as outras; comissão sobre o valor cobrado

### Depende de você 🙋 (ver seção 0)
- [ ] Chave da IA (Anthropic)
- [ ] Meta Pixel (se for anunciar) e transcrição de áudio (outro serviço)
- [ ] Número do studio: conexão direta × Meta
- [ ] Hospedagem e domínio
- [ ] Testes reais com cliente de teste (Pix, voz, 1/2, robô, SAIR)
- [ ] Cadastrar a maquininha do studio com as taxas reais (Pagamentos)
- [ ] Valores reais dos serviços (hoje só o Design tem valor)
- [ ] Revisar base de conhecimento da IA e o menu do robô
- [ ] Treinar a equipe e desligar o WaSeller
