# Etapa 3 — Serviços, horários e agenda: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Cadastro de profissionais, serviços, expediente e bloqueios, e uma agenda por profissional (dia e semana) que não permite dois horários sobrepostos.

**Architecture:**
- Regras de fuso e de horário ficam no `packages/shared`.
- A API ganha os módulos `catalog` (profissionais, serviços, expediente) e `schedule` (bloqueios e agendamentos).
- A trava contra sobreposição é uma *exclusion constraint* (`btree_gist`) no Postgres, carregada também no PGlite.
- O frontend ganha `/servicos`, com abas, e `/agenda`, com grade por profissional no computador e lista no celular.

**Spec:** seção 7 de `docs/superpowers/specs/2026-12-07-browtique-crm-fase1-design.md`.

## Decisões

- **Fuso:** o banco grava `timestamptz` em UTC. A API recebe e devolve data (`YYYY-MM-DD`) e hora (`HH:mm`) de `America/Sao_Paulo`. A conversão usa `Intl` e não supõe offset fixo.
- **Expediente:** um intervalo por dia da semana, para o studio e para cada profissional. Almoço e folga entram como bloqueio.
- **Validação ao marcar ou remarcar:**
  - a profissional faz o serviço;
  - o studio está aberto;
  - o horário está dentro da jornada da profissional;
  - não há bloqueio no período;
  - não há outro agendamento no período. Esta última regra também é garantida pelo banco, então duas pessoas marcando ao mesmo tempo não passam.
- **Mudança só de situação** (confirmado, atendido, faltou, cancelado) não revalida a jornada. Reativar um horário cancelado passa de novo pela trava.
- **Permissões:**

  | Ação | Permissão |
  |---|---|
  | Ler serviços, profissionais e expediente | `agenda` ou `servicos_horarios` |
  | Alterar serviços, profissionais e expediente | `servicos_horarios` |
  | Bloqueios e agendamentos | `agenda` |
  | Histórico da cliente | `clientes` ou `agenda` |

- **Usuária ↔ profissional:** o vínculo fica fora desta etapa. A coluna `user_id` já fica criada para uso futuro.
- **Dados iniciais:** nenhum serviço é cadastrado automaticamente. Preço e duração não são públicos, então a Loren cadastra os reais.

## Tasks

- [ ] **1. Shared (TDD).** `schedule.ts`:
  - Funções de data e hora: `spToUtc`, `utcToSp`, `addDays`, `weekdayOf`, `toMinutes`, `fromMinutes`.
  - Schemas de serviço, profissional, expediente, bloqueio e agendamento, e os tipos correspondentes.
  - Testes cobrindo fuso (UTC−3), virada de dia e validação dos schemas.
- [ ] **2. Migração `003_schedule.sql`**:
  - `CREATE EXTENSION btree_gist`.
  - Tabelas `professionals`, `services`, `professional_services`, `studio_hours`, `professional_hours`, `blocks` e `appointments`, esta com `EXCLUDE ... WHERE (status <> 'cancelado')`.
  - O PGlite passa a carregar `btree_gist`.
- [ ] **3. API `catalog` (TDD):**
  - CRUD de profissionais (com os serviços de cada uma) e de serviços.
  - `GET /api/hours`, `PUT /api/hours/studio` e `PUT /api/professionals/:id/hours`.
  - Testes de permissão, validação e substituição do expediente.
- [ ] **4. API `schedule` (TDD):**
  - Bloqueios: `GET`, `POST` e `DELETE /api/blocks`.
  - Agendamentos: `GET /api/appointments?from&to`, `POST /api/appointments` (com cliente nova opcional) e `PATCH /api/appointments/:id`.
  - Histórico: `GET /api/clients/:id/appointments`.
  - Testes:
    - conflito com mensagem "A Yara já tem cliente das 14:00 às 14:40.";
    - duas marcações simultâneas, em que só uma passa;
    - fora da jornada, studio fechado, bloqueio e serviço que a profissional não faz;
    - cancelar libera o horário;
    - remarcar revalida;
    - situação sem revalidação;
    - permissões.
- [ ] **5. Tela `/servicos`:** abas Serviços, Profissionais e Horários.
- [ ] **6. Tela `/agenda`:**
  - Visão do dia em colunas por profissional e visão da semana de uma profissional.
  - Lista no celular.
  - Diálogo para marcar, remarcar e mudar a situação.
  - Bloqueios.
  - O histórico aparece na ficha da cliente.
- [ ] **7. E2E e verificação:**
  - Cadastrar serviço, profissional e expediente.
  - Marcar horário, tentar marcar sobreposto e ver o erro.
  - Marcar como atendido e ver no histórico da cliente.
