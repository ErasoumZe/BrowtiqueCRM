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

## Produção

Hoje o sistema roda **de graça** num servidor próprio:

- **Servidor:** AWS (plano gratuito), região São Paulo, com o **Coolify** (painel de deploy, self-hosted).
- **Banco:** PostgreSQL 18 no mesmo servidor, em volume próprio, com **backup diário** e cópia
  automática para o computador e o OneDrive.
- **App:** imagem do [`Dockerfile`](Dockerfile), orquestrada pelo [`docker-compose.coolify.yaml`](docker-compose.coolify.yaml).
  As migrações rodam sozinhas quando o servidor inicia.
- **HTTPS:** certificado Let's Encrypt emitido pelo Coolify (endereço provisório `*.sslip.io` até ter domínio).
- **WhatsApp:** conexão direta por QR Code (`WHATSAPP_PROVIDER=baileys`) até a API oficial da Meta ser aprovada.

Para atualizar: no Coolify, abrir o recurso `browtique` e clicar em **Deploy**.
Passo a passo completo, variáveis, acesso e backups: [`COMO-DEPLOYAR.md`](COMO-DEPLOYAR.md).

Criar a primeira admin (dentro do contêiner do app):
`npm run create-admin -w @browtique/api -- "Loren" <email>` — o comando imprime o link para ela criar a senha.

**Depois da aprovação:** domínio próprio, Cloudflare na frente e e-mails pelo Resend (recuperação de senha).
