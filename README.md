# Browtique CRM

Sistema de gestão da Browtique — Sobrancelhas & Estética.
Especificação: `docs/superpowers/specs/2026-12-07-browtique-crm-fase1-design.md`.

## Rodar localmente

Requisito: Node 24.

```
npm install
npm run create-admin -w @browtique/api -- "Loren" loren@browtique.test senha-local-123
npm run dev
```

Abra http://localhost:5173. Sem `DATABASE_URL`, os dados ficam em `apps/api/.data/pglite`.

## Testes

```
npm test           # unitários e integração
npm run typecheck
npm run e2e        # ponta a ponta (Playwright)
```

## Produção (Railway ou Render + Supabase)

1. No Supabase, crie um projeto e copie a connection string do **Session pooler** (porta 5432).
2. No Railway/Render, crie um serviço a partir deste repositório:
   - Build: `npm ci && npm run build`
   - Start: `npm start`
   - Variáveis:
     - `DATABASE_URL` (do Supabase)
     - `NODE_ENV=production`
     - `APP_URL=https://<domínio do serviço>`
     - `WEB_DIST_DIR=../web/dist`
3. Crie a primeira admin rodando, com as mesmas variáveis:
   `npm run create-admin -w @browtique/api -- "Loren" <email>`
   O comando imprime o link para ela criar a senha.

As migrações rodam sozinhas quando o servidor inicia.
