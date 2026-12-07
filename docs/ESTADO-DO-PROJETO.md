# Browtique CRM — estado do projeto

Atualizado em 07/12/2026. Repositório: https://github.com/ErasoumZe/BrowtiqueCRM

CRM da **Browtique — Sobrancelhas & Estética** (Loren Freitas). Objetivo: atendimento mais rápido no WhatsApp,
captação e gestão interna, substituindo o WaSeller por completo.

Legenda: ✅ pronto e testado · 🟡 parcial / pronto mas não ligado · ⬜ falta fazer · ➖ não se aplica ao studio

---

## 1. Como o projeto é feito

| Parte | Tecnologia |
|---|---|
| Monorepo | npm workspaces: `packages/shared` (regras e validações), `apps/api`, `apps/web` |
| API | Node + TypeScript, Fastify 5, Zod 4 |
| Telas | React 19 + TypeScript, React Router, Vite, Tailwind 4, ícones Lucide |
| Banco | PostgreSQL (Supabase em produção); PGlite (Postgres embutido) no desenvolvimento e nos testes |
| WhatsApp | Simulador (testes), **conexão direta Baileys** (em uso no chip de teste), API oficial da Meta (pronta, não ligada), Evolution API (legado) |
| Testes | Vitest (regras e API) + Playwright (ponta a ponta no navegador) |

**Rodar local:** `npm run dev` (API em :3333, telas em :5173). Login de teste: `loren@browtique.test`.
**Testes:** `npm test` (≈346 testes) · `npx playwright test` (13 fluxos completos) · `npm run typecheck` · `npm run build`.

**Configuração (arquivo `apps/api/.env`, nunca vai para o GitHub):** `WHATSAPP_PROVIDER` (simulador | baileys | meta),
`WHATSAPP_AUTH_DIR`, `WHATSAPP_WEBHOOK_SECRET`, `META_*`, `DATABASE_URL`, `S3_*`. Modelo em `apps/api/.env.example`.

**Documentos de desenho** (cada etapa foi aprovada antes de construir): `docs/superpowers/specs/` e `docs/superpowers/plans/`.

---

## 2. O que já foi feito

### Fase 1 — Base e agenda
- ✅ Login com sessão segura, convite por link, usuárias (Loren = admin), trava para não ficar sem admin.
- ✅ **Permissões por tela** (liga/desliga por pessoa): Agenda, Clientes, Ficha clínica, Serviços e horários, Caixa, Estoque, WhatsApp, Funil.
- ✅ Clientes: nome, telefone e nascimento obrigatórios, CPF opcional, máscaras, busca sem acento, aviso de nome parecido,
  telefone repetido, LGPD (anonimizar), **importação da planilha do WaSeller**.
- ✅ Agenda por profissional: serviços, expediente do studio e de cada profissional, bloqueios, trava contra horário
  sobreposto (inclusive duas pessoas marcando ao mesmo tempo), histórico da cliente.
- ✅ Ficha clínica: anamnese versionada, fotos pela câmera (protegidas), autorização de imagem.
- ✅ Identidade visual oficial (logo vetorizado, paleta bordô/rosa/off-white, Poppins), visual no estilo Apple, celular e computador.

### Fase 2 — Financeiro
- ✅ Caixa: recebimentos e despesas, resumo do dia e do mês, receber pela agenda.
- ✅ Repasses por profissional (% por serviço, padrão 50%, maquiagem/brow lamination configuráveis) e acerto do mês.
- ✅ Estoque de cosméticos com venda pelo carrinho (baixa do estoque e entra no caixa).

### Fase 3 — WhatsApp, funil e automações
- ✅ **Caixa de entrada** em tempo real: lista com busca e filtros (Todas, Não lidas, Minhas), conversa ligada à ficha da cliente,
  "quem responde primeiro assume", assumir/liberar, encerrar/reabrir.
- ✅ **Conexão direta** por QR Code (Baileys), sessão salva, reconexão automática, números antigos sem o 9, tempo até a entrega
  em cada mensagem (medido: 0,9 a 2,5 s). ✅ Conector da **API oficial da Meta** pronto (só trocar a configuração).
- ✅ Chat no estilo WhatsApp: fundo com o universo Browtique, bolhas com "rabinho", responder citando, reagir, apagar para todos
  (até 48 h), "digitando…" nos dois sentidos, fotos de perfil, fixar conversa, busca dentro da conversa, mensagens antigas ao rolar,
  painel "Dados do contato" (cadastrar como cliente na hora).
- ✅ Mídia: enviar e receber foto, vídeo, áudio e documento; **mensagem de voz** gravada no navegador; **figurinhas**
  (criar de foto e recentes); **cartão de contato**; localização recebida com mapa; **todos os emojis com busca em português**.
- ✅ **Respostas rápidas** com atalho "/", categorias, variáveis (#primeiroNome, #nome, #atendente) e scripts de várias partes
  (texto + foto) com "digitando…" entre elas.
- ✅ **Funil (kanban)**: vários funis, etapas editáveis, arrastar e soltar, valor do negócio, serviço de interesse, responsável,
  anotações, histórico; movimento automático (conversa nova → Novo contato, horário marcado → Agendada, pagamento → Atendida);
  etapa visível e editável dentro da conversa; relatório com conversão, tempo médio e valor.
- ✅ **Pix pelo chat**: QR Code + copia e cola gerados no sistema (sem taxa), "Recebido" lança no caixa, move o funil e agradece.
- ✅ **Automações**: confirmação de horário na véspera (resposta 1 confirma na agenda, 2 avisa a equipe), aniversário,
  pós-atendimento por serviço, follow-up por etapa do funil (cancela se a cliente responder), mensagens agendadas na conversa;
  janela de horário, teto por dia, intervalo entre mensagens, "pausar tudo", fila com histórico. **Tudo começa desligado.**

### Fase 3 · Etapa 4 — Chatbot e IA (em andamento)
- 🟡 Busca de **próximos horários livres** por serviço (mesmas regras da agenda) — escrita, ainda não ligada nem testada.
- ⬜ Robô de atendimento, menu, palavras-chave, agendamento pelo robô, IA. Ver seção 4.

---

## 3. Mapa do WaSeller → Browtique

Baseado no documento `WaSeller-funcionalidades.md` (engenharia reversa da extensão v7.4.3.100, fica fora do GitHub).

### CRM / Kanban
| Funcionalidade do WaSeller | Status | Observação |
|---|---|---|
| Vários CRMs com abas (colunas) coloridas | ✅ | Funis com etapas coloridas |
| Criar, renomear, recolorir, ordenar, excluir aba | ✅ | Excluir pede para onde mover os cartões |
| Ocultar aba | ⬜ | |
| Exportar aba (planilha) | ⬜ | |
| Etiquetas do WhatsApp Business | ➖ | A conexão direta e a Meta não usam as etiquetas do app; o funil substitui |
| Cards por contato, arrastar entre abas, busca | ✅ | |
| Duplicar ao mover | ⬜ | |
| Modelos de CRM por segmento | 🟡 | Funil padrão com as etapas que o studio já usava |
| Ações em lote (mover/copiar vários contatos), limpar aba | ⬜ | |
| Importar contatos de uma etiqueta | ⬜ | Importação da planilha do WaSeller já existe (clientes) |
| Zoom, posição do menu, atalhos de teclado | ⬜ | |

### Funil de vendas (relatórios)
| Funcionalidade | Status | Observação |
|---|---|---|
| Gráfico de funil, modo contatos / modo valores | 🟡 | Tabela com barras, valores e conversão; sem pizza/pirâmide |
| Receita total, média por aba, taxa de conversão | ✅ | |
| Exportar para Excel | ⬜ | |

### Perfil do contato (lead)
| Funcionalidade | Status | Observação |
|---|---|---|
| Nome, nascimento, telefone | ✅ | Ficha da cliente (CPF opcional) |
| E-mail, cidade, sexo, empresa, cargo, origem do lead | ⬜ | Origem do lead (Instagram, indicação…) é útil para o studio |
| Produtos de interesse | 🟡 | Serviço de interesse no cartão do funil |
| Valor do negócio (lançamentos) | 🟡 | Um valor por cartão; sem lista de lançamentos |
| Salvar nome do contato | ✅ | Nome do WhatsApp + "Cadastrar como cliente" |
| Sincronizar com Google Contatos | ⬜ | |
| Exportar perfis (.xlsx) | ⬜ | |

### Respostas rápidas
| Funcionalidade | Status | Observação |
|---|---|---|
| Texto, imagem, vídeo, áudio, documento | ✅ | |
| Visualização única, vídeo circular | ⬜ | |
| Áudio gravado | 🟡 | Gravação de voz no chat ✅; dentro da resposta rápida usa arquivo de áudio |
| Contato, PIX | 🟡 | Ambos no chat (cartão de contato, cobrança Pix); não dentro da resposta rápida |
| Convite de grupo, link com banner, lista | ⬜ | Lista/botões entram no chatbot |
| Figurinha | 🟡 | No chat, não na resposta rápida |
| Categorias com cor, mais usadas, atalho "/" | ✅ | |
| Variáveis #nome e #primeiroNome | ✅ | Também #atendente (e #servico, #data, #hora nas automações) |
| Scripts (sequência), editar e enviar, "digitando…" | ✅ | |
| "Gravando áudio…" | ⬜ | |

### Biblioteca de ações
| Funcionalidade | Status | Observação |
|---|---|---|
| Enviar texto/mídia/contato/figurinha/Pix | ✅ | |
| Adicionar/remover/mover no CRM | 🟡 | Mover etapa automático (agenda, caixa, follow-up); sem "adicionar a outro funil" automático |
| Timer, simular digitando | 🟡 | "Digitando…" ✅; timer entre ações só nas respostas rápidas |
| Arquivar, fixar | ✅ | Encerrar = arquivar; fixar no topo |
| Marcar como não lido, bloquear contato | ⬜ | |
| Transferir atendimento | 🟡 | Assumir/liberar ✅; transferir com recado ⬜ (etapa 6) |

### Envio em massa (campanhas) — **etapa 5**
| Funcionalidade | Status |
|---|---|
| Assistente (contatos → ações → revisão → envio → resultados) | ⬜ |
| Público: funil, aniversariantes, filtros do perfil, planilha | ⬜ |
| Intervalo, pausa a cada X, pausar/retomar, "enviar teste para mim" | ⬜ (o motor de fila e limites das automações já existe) |
| Verificar se o número tem WhatsApp | 🟡 (a conexão direta já verifica ao enviar) |
| Relatórios e termo anti-spam | ⬜ |

### Automação
| Funcionalidade | Status | Observação |
|---|---|---|
| Autoatendimento (qualquer mensagem, palavra-chave, primeira mensagem, primeira do dia) | 🟡 | Em construção (etapa 4) |
| Gatilho por ID de anúncio da Meta | ⬜ | Precisa da API oficial |
| Regras por dias/horários, conversa aberta/arquivada, incluir/excluir CRMs | 🟡 | Fora do horário entra na etapa 4; o resto depois |
| Fluxos de chatbot com editor visual, perguntas com opções, variáveis | 🟡 | Etapa 4 faz menu de 1 nível + agendamento; editor visual fica para depois |
| Follow-up (entrar na etapa / depois de X tempo, cancela se responder) | ✅ | |
| Agendamento de mensagens | ✅ | Recorrência (diária…anual) ⬜ |
| Relatório de não enviados, cancelar atrasados | ✅ | Histórico da fila com motivo |
| Status agendado | ⬜ | |

### Multiatendimento — **etapa 6**
| Funcionalidade | Status | Observação |
|---|---|---|
| Identificação do atendente | ✅ | Nome em cada mensagem enviada |
| Assinatura automática no texto | ⬜ | |
| Transferir para atendente interna (com recado, urgência) | ⬜ | |
| Em atendimento / sem atendimento | 🟡 | Filtro "Minhas" e "ninguém assumiu"; falta aba "Sem atendimento" |
| Encerrar com mensagem de finalização | 🟡 | Encerrar ✅; mensagem de finalização ⬜ |
| Encerramento automático de inativos | ⬜ | |
| Tempo real e painel do gestor | 🟡 | Tempo real ✅; painel do gestor (tempos de resposta por atendente) ⬜ |

### IA — **etapa 4 (parte 2)**
| Funcionalidade | Status |
|---|---|
| Sugerir resposta (assistente de chat) | ⬜ |
| Responder dúvidas sozinha com base de conhecimento | ⬜ |
| Transcrever áudio | ⬜ (precisa de outro serviço além do Claude) |
| Tradutor, corretor, otimizador de texto, variação de mensagens | ⬜ |

### Integrações
| Funcionalidade | Status | Observação |
|---|---|---|
| API oficial da Meta | 🟡 | Conector pronto e testado; falta a verificação da empresa |
| Webhooks por evento, API própria | ⬜ | |
| Meta Pixel / API de Conversões | ⬜ | |
| Google Agenda, Google Contatos | ⬜ | A agenda própria substitui a do Google |

### Ferramentas no chat e na lista
| Funcionalidade | Status | Observação |
|---|---|---|
| Filtros/abas na lista | 🟡 | Todas, Não lidas, Minhas; abas personalizadas ⬜ |
| Fixar conversas | ✅ | |
| Iniciar conversa com número não salvo | ✅ | |
| Gerador de link wa.me | ⬜ | |
| Notas por contato | 🟡 | Anotações no cartão do funil; notas com mídia ⬜ |
| Lembretes com notificação | ⬜ | |
| Substituição de texto por atalho | ✅ | Respostas rápidas com "/" |
| Mostrar mensagens apagadas | ➖ | Mostra "mensagem apagada", como o WhatsApp |
| Baixar mídia | ✅ | |
| Borrar tela (privacidade), tema escuro, mencionar todos no grupo, rastreio de encomendas | ➖/⬜ | Pouco úteis para o studio |

### Sistema
| Funcionalidade | Status | Observação |
|---|---|---|
| Login, acesso por pessoa | ✅ | Com permissões por tela |
| Backup | ⬜ | Em produção: backup automático do banco (Supabase) |
| Notificações | ⬜ | Aviso/som de mensagem nova no navegador e no celular |
| Plano gratuito/premium, indique e ganhe | ➖ | |

---

## 4. Etapa 4 (chatbot e IA): o que entra agora e o que fica para depois

**Entra agora (desenho aprovado):**
- Robô ligado/desligado, gatilhos: **fora do horário** (expediente do studio) e **primeira mensagem**.
- **Menu em números** com opções editáveis (responder, agendar, falar com atendente); "menu" volta ao início.
- **Palavras-chave** (preço, endereço…) com resposta em texto ou resposta rápida.
- **Agendamento pelo robô**: serviço → 3 próximos horários livres → nome e nascimento (se não for cliente) → marca na agenda.
- "Falar com atendente" / não entendeu duas vezes → aviso amarelo para a equipe e o robô para naquela conversa.
- O robô fica quieto quando alguém da equipe respondeu nas últimas horas. Filtro **"Robô atendendo"**.
- IA (Claude): sugerir resposta, base de conhecimento, resumo da conversa — **depende da chave de API**.

**Fica para depois (registrado):**
- ⬜ Editor visual de fluxos (blocos ligados) e submenus com vários níveis.
- ⬜ Botões de toque e listas da API oficial (só funcionam na Meta; na conexão direta o menu é por números).
- ⬜ Gatilhos por anúncio da Meta, "primeira mensagem do dia", por dia da semana e por etapa do funil.
- ⬜ Remarcar e cancelar pelo robô (hoje o robô só marca; remarcar continua pelo aviso "2" da confirmação).
- ⬜ Pedir sinal pelo Pix no agendamento do robô (junta com a etapa de pagamento).
- ⬜ IA respondendo sozinha (só depois de testar bem a sugestão de resposta).
- ⬜ Transcrição de áudio (precisa de outro serviço: Gemini ou Whisper).
- ⬜ Tradutor, corretor e "variar mensagem" com IA.

---

## 5. Fora das funcionalidades: o que falta para usar de verdade

- ⬜ **Hospedagem**: subir API + telas (ex.: Railway/Hostinger) e banco no Supabase; a pasta da sessão do WhatsApp precisa de
  volume persistente; domínio próprio e HTTPS.
- ⬜ **Número do studio**: decidir entre conexão direta (risco de bloqueio) e API oficial da Meta (verificação da empresa,
  1.000 mensagens de atendimento grátis/mês, depois ≈ R$ 0,035 cada; mensagens iniciadas pelo studio fora de 24 h são pagas).
- ⬜ **Testes reais pendentes**: chave Pix real lida por app de banco; mensagem de voz no celular; confirmação 1/2 com cliente de teste.
- ⬜ **Notificações** de mensagem nova (som, aviso do navegador, celular) e instalar como app no celular (PWA).
- ⬜ **LGPD nas mensagens automáticas**: opção de a cliente pedir para não receber ("SAIR").
- ⬜ **Pagamento parte B**: link de pagamento com cartão e confirmação automática (precisa saber a maquininha/banco do studio).
- ⬜ Fonte **Blacker Sans** (paga) para os títulos, se a Loren tiver a licença.
- ⬜ Backups e monitoramento em produção.
- ⬜ Treinar a equipe (Loren, Julya, Yara, Raissa, Elisangela) e migrar do WaSeller.

---

## 6. Checklist geral

### Feito
- [x] Login, convite, usuárias e permissões por tela
- [x] Clientes (cadastro, busca, LGPD, importação do WaSeller)
- [x] Agenda (profissionais, serviços, expedientes, bloqueios, sem conflito)
- [x] Ficha clínica (anamnese, fotos, autorização de imagem)
- [x] Identidade visual Browtique
- [x] Caixa, repasses e acerto do mês
- [x] Estoque e venda de cosméticos
- [x] Caixa de entrada do WhatsApp em tempo real
- [x] Conexão direta por QR Code (em uso no chip de teste) e conector Meta pronto
- [x] Chat completo no estilo WhatsApp (citar, reagir, apagar, voz, figurinha, contato, emojis, fotos de perfil)
- [x] Respostas rápidas e scripts
- [x] Funil kanban com relatório
- [x] Cobrança Pix pelo chat
- [x] Automações (confirmação, aniversário, pós-atendimento, follow-up, agendadas)

### Em andamento
- [ ] Etapa 4 — chatbot com agendamento pelo robô (busca de horários livres já escrita)
- [ ] Etapa 4 — IA com Claude (aguarda a chave de API)

### Falta (WaSeller)
- [ ] Etapa 5 — Envio em massa (campanhas) com público, intervalos e relatórios
- [ ] Etapa 6 — Multiatendimento completo (transferir com recado, assinatura, fila "sem atendimento", painel do gestor, encerrar inativos)
- [ ] Perfil do lead completo (origem do lead, e-mail, cidade…) e exportar para planilha
- [ ] Exportar abas/relatórios para Excel
- [ ] Recorrência nas mensagens agendadas e status agendado
- [ ] Lembretes e notas com mídia por contato
- [ ] Webhooks, API própria, Meta Pixel (se forem usar anúncios)

### Falta (para colocar no ar)
- [ ] Hospedagem, domínio e volume para a sessão do WhatsApp
- [ ] Decisão do número do studio (conexão direta × Meta) e verificação da empresa na Meta
- [ ] Notificações de mensagem nova e app no celular
- [ ] Testes reais: Pix, voz, confirmação 1/2
- [ ] Opção "SAIR" para as automações (LGPD)
- [ ] Pagamento parte B (link com cartão)
- [ ] Treinamento da equipe e desligar o WaSeller
