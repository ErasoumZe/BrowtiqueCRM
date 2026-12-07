# Browtique CRM — Fase 1: base + agenda

**Data:** 07/12/2026
**Status:** aprovado em conversa, aguardando implementação

## 1. Contexto

A Browtique — Sobrancelhas & Estética fica na Galeria Comercial Solar (R. Halfeld, 525, loja 116, Centro, Juiz de Fora). Tem nota 5,0 no Google com 220 avaliações, e o Instagram (@browtique.br) direciona o agendamento para o WhatsApp.

**Equipe**

| Profissional | Serviços |
|---|---|
| Loren (dona) | Micropigmentação |
| Julya | Design e buço |
| Yara | Design e buço |
| Raissa | Design e buço |
| Elisangela | Depilação |

Loren e Julya atendem o WhatsApp do studio, no mesmo número. Cada profissional tem a própria maca.

**Situação atual:** o atendimento roda na extensão WaSeller (ver `WaSeller-funcionalidades.md`). Ela guarda os dados no navegador do PC do studio e bloqueia o acesso em dois lugares ao mesmo tempo, então a Loren não consegue usar o CRM de casa.

**Objetivo do projeto:** substituir o WaSeller por um sistema próprio, com dados na nuvem e acesso simultâneo pelo computador e pelo celular, somando ferramentas de gestão.

## 2. Fases do projeto

| Fase | Conteúdo |
|---|---|
| **1 (este documento)** | Base (login, permissões, clientes, ficha clínica) + agenda |
| 2 | Financeiro: caixa, despesas, comissões, metas, estoque de cosméticos |
| 3 | Funil (Kanban), respostas rápidas, follow-up, agendamento de mensagens, campanhas |
| 4 | WhatsApp: camada de conexão com dois provedores, API oficial da Meta e Evolution API |

Durante as fases 1 a 3, o WaSeller continua em uso para o atendimento no WhatsApp.

## 3. Arquitetura

**Peças**
- **Frontend:** React + TypeScript (Vite), como PWA. Funciona no navegador do computador e pode ser instalado no celular.
- **Backend:** Node.js + TypeScript (Fastify), com todas as regras de negócio.
- **Banco:** PostgreSQL hospedado no Supabase e acessado **somente pelo backend**.
- **Arquivos (fotos):** Supabase Storage pelo protocolo S3, em bucket privado. As fotos nunca têm endereço público, nem temporário: a API entrega cada foto (`GET /api/photos/:id`) conferindo a sessão e a permissão `ficha_clinica` a cada pedido. Em desenvolvimento e nos testes, os arquivos ficam numa pasta local.
- **Login:** feito no próprio backend, com e-mail, senha (hash argon2) e sessão em cookie httpOnly. O Supabase Auth **não** é usado.

**Regra de portabilidade:** nenhum recurso exclusivo do Supabase (Auth, RLS, Edge Functions, Realtime, SDK do Supabase). Só Postgres padrão e S3. A migração futura para servidor próprio (Hostinger) deve se resumir a copiar o banco, copiar os arquivos e trocar variáveis de ambiente.

**Repositório:** monorepo com npm workspaces.
- `apps/web`: telas.
- `apps/api`: backend.
- `packages/shared`: tipos e validações (zod) usados pelas duas pontas.

**Backend organizado por módulo:** `auth`, `users` (usuárias e permissões), `clients`, `clinical` (ficha clínica e fotos), `catalog` (serviços e horários) e `schedule` (agenda). Cada módulo tem rotas, serviço (regras) e repositório (SQL) separados.

**Hospedagem atual:** um único serviço Node em Railway ou Render, que serve a API em `/api` e os arquivos já compilados do frontend no mesmo domínio. Banco e arquivos ficam no Supabase. Com frontend e API no mesmo domínio, o cookie de sessão (`SameSite=Lax`) funciona sem configuração de CORS.

**Desenvolvimento e testes sem Supabase:** sem `DATABASE_URL`, o backend usa PGlite (Postgres real compilado para WebAssembly) gravando numa pasta local. Os testes de integração usam PGlite em memória.

## 4. Usuárias, perfis e permissões

**Profissional ≠ usuária**
- **Profissional** aparece na agenda e atende.
- **Usuária** tem login.
- Uma profissional pode existir sem login, e uma usuária pode estar ligada a uma profissional.

**Perfis**
- **Admin:** vê tudo e é o único perfil que abre a tela de permissões. O sistema impede desativar ou rebaixar o último Admin.
- **Usuária:** acessa só as telas liberadas para ela.

**Tela de permissões:** uma grade com usuárias × telas e um liga/desliga em cada cruzamento.

Telas da fase 1:
- `agenda`
- `clientes`
- `ficha_clinica` (anamnese e fotos)
- `servicos_horarios`

Regras da grade:
- Telas de fases futuras entram na grade desligadas por padrão.
- A mudança vale na próxima requisição da usuária.
- O menu esconde as telas desligadas, e o **backend confere a permissão em toda rota**: acesso direto pelo endereço responde 403.
- Quem tem `agenda` vê a agenda de todas as profissionais.

**Auditoria:** fica registrado quem alterou cada permissão e quem abriu a ficha clínica de cada cliente, com data e hora.

**Entrada e saída**
- A Admin cadastra a usuária, e o sistema gera um link de convite (válido por 72 h) para a pessoa criar a própria senha. A Admin copia o link e envia por conta própria (WhatsApp, por exemplo), porque a fase 1 não envia e-mails.
- A Admin também pode gerar um novo link para redefinir a senha de uma usuária.
- Usuárias são **desativadas**, nunca apagadas: o login para de funcionar, e o histórico continua.

## 5. Clientes

**Campos**
- Nome e telefone são obrigatórios.
- CPF é opcional.

**Telefone**
- Normalizado para o formato E.164 (`+5532991181088`) e único.
- Um número local de 8 dígitos ganha o 9 na frente quando é celular brasileiro.

**CPF:** os dígitos verificadores são validados, e o CPF é único quando preenchido.

**Duplicidade:** ao cadastrar, o sistema avisa quando o nome é parecido com o de uma cliente existente. É só um aviso e não bloqueia o cadastro.

**Busca:** por nome (sem diferenciar acentos nem maiúsculas) ou por parte do telefone.

**Histórico:** linha do tempo de atendimentos vinda da agenda, com data do último atendimento por serviço. A profissional de preferência é deduzida pelo histórico e não existe como campo.

**Importação do WaSeller**
- Upload de planilha `.xlsx` ou `.csv`, com tela de mapeamento de colunas.
- Duplicados (mesmo telefone) são juntados.
- Antes de gravar, a Admin vê um resumo: quantas clientes são novas, quantas serão juntadas e quantas linhas são inválidas.

**Exclusão (LGPD):** a Admin pode anonimizar uma cliente. Nome, CPF e telefone são substituídos, e anamneses e fotos são apagadas. Os atendimentos continuam como "Cliente removida".

## 6. Ficha clínica (permissão `ficha_clinica`)

**Anamnese**
- O formulário segue um modelo de perguntas que a Admin pode editar. Cada alteração do modelo gera uma nova versão.
- Cada resposta guarda a versão do modelo usada e **nunca é alterada** depois de salva. Um retoque gera uma anamnese nova.

**Modelo inicial**
1. Tem alergia a algum produto, cosmético ou medicamento? Qual?
2. Está grávida ou amamentando?
3. Usa anticoagulante, isotretinoína (Roacutan) ou outro medicamento contínuo?
4. Tem diabetes, problema de cicatrização ou queloide?
5. Tem alguma doença de pele na região (dermatite, psoríase)?
6. Fez algum procedimento na região nos últimos 6 meses (micro, peeling, botox)?
7. Observações da profissional.
8. Confirmação da cliente de que as respostas são verdadeiras, com data.

**Fotos**
- Antes e depois, ligadas a um atendimento, enviadas pela câmera do celular.
- JPEG, PNG ou WebP, com até 10 MB cada. O backend confere o tipo real do arquivo, não só a extensão.

**Autorização de uso de imagem:** um campo por cliente que indica se as fotos podem ser usadas em divulgação.

## 7. Agenda

**Serviços:** nome, duração em minutos, preço e quais profissionais fazem. Podem ser desativados, nunca apagados.

**Expediente**
- Horário de funcionamento do studio por dia da semana.
- Jornada de cada profissional por dia da semana.
- Bloqueios (folga, almoço, férias) com início e fim.

**Agendamento**
- Campos: cliente, serviço, profissional, início e fim. O fim é calculado pela duração do serviço e pode ser ajustado.
- A cliente pode ser criada na hora, só com nome e telefone.

**Regras**
- **Sem sobreposição para a mesma profissional.** A trava fica no banco, com uma *exclusion constraint* do Postgres (`btree_gist`) sobre profissional e intervalo, ignorando agendamentos cancelados. Isso garante que, se duas usuárias marcarem ao mesmo tempo, só uma consiga.
- O horário precisa estar dentro da jornada da profissional e fora dos bloqueios.
- A profissional precisa fazer o serviço escolhido.
- Não há controle de sala, porque cada profissional tem a própria maca.

**Situações:** agendado → confirmado → atendido; ou faltou; ou cancelado. Faltas aparecem no histórico da cliente.

**Fuso:** todos os horários são gravados em UTC e exibidos em `America/Sao_Paulo`.

**Telas**
- **Computador:** visão do dia com uma coluna por profissional, e visão da semana.
- **Celular:** lista do dia, com ações de marcar, remarcar e mudar a situação.

## 8. Erros

- As validações zod do `packages/shared` rodam na tela e no backend.
- O backend responde erros num formato único `{ code, message }`, com a mensagem em português pronta para exibir. Exemplo: "A Yara já tem cliente das 14h às 14h40".
- Sem conexão, a tela avisa e não simula que salvou. Não há modo offline na fase 1.

## 9. Backup

- Além do backup do Supabase, um `pg_dump` noturno é gravado num bucket separado, com retenção de 30 dias.
- A restauração deve ser testada uma vez antes do lançamento.

## 10. Testes

- **Unitários (Vitest):** normalização de telefone, validação de CPF, cálculo de fim do horário, regras de jornada e bloqueio.
- **Integração (Vitest + PGlite em memória):** rotas da API, conflito de horário (incluindo duas gravações simultâneas), permissões (cada rota testada com a tela desligada deve responder 403), importação e anonimização.
- **Ponta a ponta (Playwright):** login, convite, marcar e remarcar horário, e Admin desligando uma tela de uma usuária.
- **Ambientes:** teste e produção separados. Dados reais nunca vão para o ambiente de teste.

## 11. Entrega

Quatro etapas. Cada uma fica no ar para validação antes da próxima:

1. Login, usuárias e tela de permissões.
2. Clientes e importação do WaSeller.
3. Serviços, horários e agenda.
4. Ficha clínica, anamnese e fotos.

## 12. Critérios de sucesso

- Loren e Julya usam a agenda do sistema por duas semanas sem voltar ao método anterior.
- Nenhum horário marcado em duplicidade.
- A Loren ajusta permissões sozinha.

## 13. Fora do escopo da fase 1

- Financeiro, comissões, metas e estoque (fase 2).
- Funil, respostas rápidas, automações e campanhas (fase 3).
- Integração com WhatsApp (fase 4).
- Modo offline.
- Agendamento feito pela própria cliente.
- Notificações por WhatsApp ou e-mail.
