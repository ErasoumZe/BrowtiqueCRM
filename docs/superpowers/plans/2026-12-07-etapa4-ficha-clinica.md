# Etapa 4 — Ficha clínica, anamnese e fotos: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Anamnese versionada e imutável, fotos de antes e depois protegidas e autorização de uso de imagem, tudo atrás da permissão `ficha_clinica`, com auditoria de quem abriu cada ficha.

**Spec:** seção 6 de `docs/superpowers/specs/2026-12-07-browtique-crm-fase1-design.md`.

## Decisões

- **Modelo de anamnese versionado** (`anamnesis_templates`). A versão 1 é criada pela migração com as 8 perguntas da especificação. A Admin edita as perguntas pelo sistema, e cada edição gera uma versão nova.
- **Tipos de pergunta:**
  - `sim_nao`: Sim ou Não, com campo de detalhe opcional.
  - `texto`: resposta livre.
  - `confirmacao`: precisa estar marcada.
- **Anamnese preenchida** guarda a versão do modelo e as respostas em JSON, e não tem rota de edição.
- **Fotos:**
  - Formatos JPEG, PNG ou WebP, até 10 MB. O tipo é conferido pelos primeiros bytes do arquivo.
  - Cada foto é marcada como `antes` ou `depois` e pode ser ligada a um atendimento.
  - Ficam numa interface `Storage`, com duas versões: pasta local (desenvolvimento e testes) e S3 (Supabase em produção).
  - São entregues pela própria API, com conferência de permissão.
- **Autorização de imagem:** colunas `image_consent` e `image_consent_at` em `clients`.
- **Auditoria:** abrir a ficha grava `clinical.viewed`. Criar anamnese, enviar ou apagar foto e mudar a autorização também ficam registrados.
- **LGPD:** anonimizar a cliente também apaga anamneses, fotos (do banco e do armazenamento) e a autorização de imagem.

## Tasks

- [ ] **1. Shared:** tipos e schemas de pergunta, modelo, respostas e foto, mais a validação das respostas contra o modelo (TDD).
- [ ] **2. API:**
  - Migração `004_clinical.sql`.
  - Interface `Storage` com as versões local e S3.
  - Módulo `clinical` com as rotas:

    | Método | Rota |
    |---|---|
    | GET | `/api/anamnesis/template` |
    | PUT | `/api/anamnesis/template` (Admin) |
    | GET | `/api/clients/:id/clinical` |
    | POST | `/api/clients/:id/anamneses` |
    | PUT | `/api/clients/:id/image-consent` |
    | POST | `/api/clients/:id/photos` (multipart) |
    | GET | `/api/photos/:id` |
    | DELETE | `/api/photos/:id` |

  - Anonimização ampliada.
  - Testes de permissão, imutabilidade, versão, tipo real do arquivo, tamanho, auditoria e LGPD.
- [ ] **3. Web:**
  - `/ficha-clinica`: busca da cliente.
  - `/ficha-clinica/:id`: autorização de imagem, nova anamnese, histórico de anamneses, envio de fotos pela câmera e galeria.
  - Editor de perguntas (Admin).
  - Link para a ficha a partir da página da cliente.
- [ ] **4. E2E:** preencher anamnese, enviar foto, conferir a autorização de imagem e verificar que a usuária sem a permissão não vê a foto.
