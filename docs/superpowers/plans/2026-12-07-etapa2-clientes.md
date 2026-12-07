# Etapa 2 — Clientes e importação do WaSeller: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Cadastro de clientes (nome, telefone e CPF opcional) com busca, aviso de nome parecido, edição, anonimização (LGPD) e importação da planilha do WaSeller.

**Architecture:** Segue a etapa 1.
- Regras puras (telefone, CPF, normalização de nome) ficam em `packages/shared`, testadas sem banco.
- A API ganha o módulo `clients`, com rotas, serviço e repositório, protegido pela tela `clientes`.
- A importação é lida no navegador (`.xlsx` com `read-excel-file`, `.csv` com `papaparse`). Linhas já mapeadas vão em JSON para a API, que valida, junta duplicados e grava numa transação.

**Spec:** `docs/superpowers/specs/2026-12-07-browtique-crm-fase1-design.md`, seção 5.

## Global Constraints

- Os mesmos da etapa 1 (português, `{ code, message }`, permissão conferida no backend, auditoria).
- **Telefone:** guardado em E.164 (`+5532991181088`) e único. Um celular brasileiro de 8 dígitos ganha o 9.
- **CPF:** guardado só com dígitos, validado pelos dígitos verificadores, único quando preenchido.
- **Busca:** sem diferenciar acentos nem maiúsculas, via coluna `search_name` mantida pela aplicação. Não usa extensões do Postgres, para rodar igual no PGlite e no Supabase.
- **Permissões:**
  - Criar, editar e buscar exigem a tela `clientes`.
  - Importar e anonimizar são só para Admin.
- **Limites da importação:** 5.000 linhas por envio.

## Arquivos

```
packages/shared/src/clients.ts          normalizePhone, formatPhone, normalizeCpf, isValidCpf,
                                        searchKey, schemas e tipos de cliente/importação
packages/shared/src/clients.test.ts
apps/api/src/db/migrations/002_clients.sql
apps/api/src/modules/clients/{clients.repo,clients.service,clients.routes}.ts
apps/api/test/clients.test.ts
apps/api/test/clients-import.test.ts
apps/web/src/sheet.ts                   leitura de .xlsx/.csv em linhas de texto
apps/web/src/sheet.test.ts
apps/web/src/pages/ClientsPage.tsx      lista, busca e nova cliente
apps/web/src/pages/ClientPage.tsx       edição e anonimização
apps/web/src/pages/ImportClientsPage.tsx
e2e/clientes.spec.ts
```

## Interfaces

**Shared (`clients.ts`)**
- `normalizePhone(raw: string): string | null`
  - `"(32) 99118-1088"` → `"+5532991181088"`
  - `"32 9118-1088"` → `"+5532991181088"` (ganha o 9)
  - `"5532991181088"` → `"+5532991181088"`
  - `"+351 912 345 678"` → `"+351912345678"`
  - `"123"` → `null`
- `formatPhone(e164: string): string`
  - `"+5532991181088"` → `"(32) 99118-1088"`
  - número estrangeiro: devolve o E.164
- `normalizeCpf(raw)`: só dígitos.
- `isValidCpf(digits: string): boolean`
- `searchKey(name)`: minúsculas, sem acento, espaços simples.
- `clientInputSchema`: `{ name, phone, cpf? }`.
  - Transforma `phone` com `normalizePhone`. Erro: "Telefone inválido."
  - Transforma `cpf`: vazio vira `null`. Erro: "CPF inválido."
- `clientPatchSchema`: o mesmo schema com todos os campos opcionais.
- `importRowsSchema`: `{ rows: { line: number; name: string; phone: string; cpf?: string }[] }`, com até 5.000 linhas.
- Tipo `Client`: `{ id, name, phone, cpf, anonymized, createdAt, updatedAt }`.
- Tipo `ClientList`: `{ items: Client[]; total: number }`.
- Tipo `ImportPreview`:
  ```
  {
    toCreate: number,
    toMerge: number,
    invalid: { line: number; reason: string }[],
    duplicatesInFile: number
  }
  ```

**API**

| Rota | Permissão | Resposta |
|---|---|---|
| `GET /api/clients?q=&offset=` | `clientes` | `ClientList`, 50 por página, ordenada por nome |
| `GET /api/clients/similar?name=` | `clientes` | `Client[]`, até 5 nomes parecidos |
| `POST /api/clients` | `clientes` | 201 `Client`; 409 `phone_taken` ou `cpf_taken` |
| `GET /api/clients/:id` | `clientes` | `Client`, ou 404 |
| `PATCH /api/clients/:id` | `clientes` | `Client`; 409 `phone_taken` ou `cpf_taken` |
| `POST /api/clients/:id/anonymize` | Admin | `Client`, com nome "Cliente removida", telefone `+000<id curto>` e CPF nulo |
| `POST /api/clients/import/preview` | Admin | `ImportPreview` |
| `POST /api/clients/import` | Admin | `ImportPreview` do que foi gravado |

**Regras de importação:** linha inválida = nome vazio ou telefone inválido; CPF inválido vira vazio e não invalida a linha.

**Duplicados:**
- **No arquivo:** vale a primeira linha de cada telefone.
- **Já cadastrado:** a cliente existente é juntada (o CPF é preenchido se ela não tiver). O nome existente não muda.

**"Nome parecido":** mesma `searchKey`, ou mesmo primeiro e último nome.

## Tasks

### Task 1: Regras puras no shared (TDD)
- [ ] Testes de `normalizePhone`, `formatPhone`, `isValidCpf` (CPFs válidos conhecidos, todos dígitos iguais, dígito errado), `searchKey` e dos schemas.
- [ ] Implementar e passar. Commit.

### Task 2: Migração e módulo de clientes na API (TDD)
- [ ] Migração `002_clients.sql`:
  - Tabela `clients (id, name, search_name, phone UNIQUE, cpf, anonymized_at, created_at, updated_at)`.
  - Índice único parcial em `cpf WHERE cpf IS NOT NULL`.
  - Índice em `search_name`.
- [ ] Testes:
  - Sem a tela `clientes` → 403.
  - Cria com telefone normalizado.
  - Telefone repetido → 409 `phone_taken`.
  - CPF repetido → 409 `cpf_taken`.
  - CPF inválido → 400.
  - Busca por "jose" acha "José".
  - Busca por parte do telefone.
  - Paginação com `total`.
  - `similar` acha "Maria Silva" para "maria  da silva".
  - PATCH altera e respeita unicidade.
  - Anonimizar exige Admin e apaga nome, telefone e CPF.
  - Auditoria `client.created`.
- [ ] Implementar e passar. Commit.

### Task 3: Importação na API (TDD)
- [ ] Testes:
  - Preview conta novas, juntadas, inválidas (com linha e motivo) e duplicadas no arquivo, sem gravar nada.
  - Importar grava e preenche CPF vazio de cliente existente.
  - Usuária comum → 403.
  - Mais de 5.000 linhas → 400.
- [ ] Implementar e passar. Commit.

### Task 4: Frontend
- [ ] `sheet.ts`: `readSheet(file): Promise<string[][]>`, com testes para CSV com `;` e `,`; `guessColumns(header)` acha colunas como NOMES/NUMEROS/NOME/TELEFONE/CPF.
- [ ] Lista de clientes: busca com atraso de 300 ms, botão "Nova cliente" com formulário (nome, telefone, CPF), aviso de nome parecido ao sair do campo nome, telefone exibido formatado.
- [ ] Tela da cliente: editar, e, para Admin, "Remover dados (LGPD)" com confirmação.
- [ ] Importar (Admin): escolher arquivo, mapear colunas, ver o resumo e confirmar.
- [ ] Rotas `/clientes`, `/clientes/:id` e `/clientes/importar`. A tela de clientes deixa de ser "em breve".
- [ ] Conferir no navegador (computador e celular). Commit.

### Task 5: E2E e verificação
- [ ] `e2e/clientes.spec.ts`: a admin cadastra a cliente, busca sem acento, edita o telefone e vê o aviso de duplicado.
- [ ] `npm test`, `npm run typecheck`, `npm run build`, `npm run e2e`. Commit.
