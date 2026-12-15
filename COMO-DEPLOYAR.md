# Deploy no Coolify (produção)

Mesmo caminho do Pralis: **Docker → Coolify**, banco Postgres no próprio Coolify, domínio na **Cloudflare**
e e-mail pelo **Resend**. Os arquivos já estão prontos:

- `Dockerfile`: imagem do sistema (API em `/api` e telas no mesmo endereço). Aplica as migrações e sobe.
- `docker-compose.coolify.yaml`: Postgres + sistema.
- `.dockerignore`: não envia node_modules, .env, dados locais, documentos.

## O que precisa existir antes

| O quê | Quem | Custo |
|---|---|---|
| Servidor com Coolify (conta própria, e-mail de administrador do José) | José cria a conta no primeiro acesso | grátis (Oracle Always Free) |
| Domínio (ex.: `browtique.com.br`) com DNS na Cloudflare | José registra | ≈ R$ 40/ano |
| Conta no Resend com o domínio verificado | José cria | grátis (3.000 e-mails/mês) |

## Passos no Coolify

1. **Código no GitHub:** https://github.com/ErasoumZe/BrowtiqueCRM (branch `main`).
2. No Coolify: **New Resource → Docker Compose**, repositório `BrowtiqueCRM`, branch `main`,
   arquivo compose = `docker-compose.coolify.yaml`.
3. **Variáveis de ambiente** (painel do Coolify):

   | Variável | Observação |
   |---|---|
   | `DB_USER` `DB_PASSWORD` `DB_NAME` | credenciais do Postgres; senha forte (ex.: `openssl rand -hex 24`) |
   | `APP_URL` | endereço público, ex.: `https://sistema.browtique.com.br` (vai nos links de convite e senha) |
   | `WHATSAPP_PROVIDER` | `simulador` até decidir o número; `baileys` (QR Code) ou `meta` (API oficial) |
   | `ANTHROPIC_API_KEY` | opcional: liga a IA |
   | `RESEND_API_KEY` | opcional: liga os e-mails (convite e nova senha) pela Resend |
   | `EMAIL_FROM` | remetente, com domínio verificado na Resend. Ex.: `Browtique <nao-responda@emails.seudominio.com.br>` |
   | `GMAIL_USER` | **provisório**, só sem a Resend: Gmail que envia os e-mails |
   | `GMAIL_APP_PASSWORD` | **provisório**: senha de app de 16 letras desse Gmail (não é a senha do Gmail) |
   | `META_*` e `WHATSAPP_WEBHOOK_SECRET` | só se usar a API oficial da Meta |
   | `S3_*` | opcional: fotos num bucket (Cloudflare R2). Sem isso, ficam no volume `browtique_data` |

4. **Domínio:** no serviço **`app`**, coloque o domínio (= `APP_URL`). O proxy do Coolify cuida do HTTPS.
   O compose usa `expose`, sem porta fixa no servidor: não conflita com outros sistemas.
5. **Deploy.** O Coolify compila a imagem e sobe o Postgres e o sistema.
6. **Primeira administradora:** no terminal do serviço `app` no Coolify:
   `npm run create-admin -- "Loren" <email-da-loren>`. O comando mostra o link para ela criar a senha.
7. **Cloudflare:** aponte o domínio para o servidor (registro `A`), com o proxy laranja ligado.

## Volumes (não apagar)

- `browtique_pg`: o banco de dados.
- `browtique_data`: a sessão do WhatsApp (para não pedir QR Code de novo) e as fotos.

## Deploy automático

Ligue no Coolify o **redeploy automático no push da branch `main`**: cada atualização no GitHub
publica sozinha. As migrações do banco rodam ao subir.

## Testar localmente como em produção

```powershell
docker compose -p browtique-teste -f docker-compose.coolify.yaml --env-file .env.producao-teste up -d --build
```

O compose não publica portas no computador (é feito para o Coolify). Para o dia a dia, use `npm run dev`.

## Produção atual (fase de aprovação, 12/2026)

- **Servidor:** AWS, conta do José (plano gratuito de 6 meses, créditos), região São Paulo, `t4g.small` (Arm, 2 GB)
  com 2 GB de swap, disco de 30 GB criptografado, IP fixo `54.21.42.215`. Alerta de gasto zero ligado.
- **Acesso ao servidor:** só por chave (`C:\Users\José\.ssh\browtique.pem`, nunca compartilhar). Desde 14/12/2026 a porta 22
  aceita qualquer endereço (o IP de casa muda toda hora); senha desligada e fail2ban bloqueia quem erra.
- **Coolify:** v4, painel **fechado para a internet**. Para abrir: `ssh -i C:\Users\José\.ssh\browtique.pem -N -L 8000:localhost:8000 ubuntu@54.21.42.215`
  e depois http://localhost:8000.
- **Endereço do sistema:** https://browtique.54.21.42.215.sslip.io (grátis, HTTPS da Let's Encrypt pelo Coolify).
  Quando houver domínio: trocar o domínio do serviço `app` no Coolify e o `APP_URL`, e ligar Cloudflare e Resend.
- **Atualizar o sistema:** no Coolify, abrir o recurso `browtique` e clicar em **Deploy** (ou ligar o redeploy automático).
- **WhatsApp:** `WHATSAPP_PROVIDER=baileys` (conexão direta por QR Code), sessão guardada no volume `/data`.
- **Backup:** todo dia às 03:00 (`/usr/local/bin/browtique-backup`), em `/home/ubuntu/backups` no servidor, 14 dias.
  Para baixar uma cópia para o computador: `scp -i C:\Users\José\.ssh\browtique.pem ubuntu@54.21.42.215:backups/* .`
- **Cópia fora do servidor:** tarefa do Windows "Browtique - backup para o PC" (todo dia às 09:00 e ao ligar o
  computador) roda [`scripts/puxar-backup.ps1`](scripts/puxar-backup.ps1), instalado em
  `C:\Users\José\Backups\Browtique`. Guarda 30 dias no computador (`copias`) e os 7 mais recentes no OneDrive
  (`OneDrive\Backups Browtique`, que vai para a nuvem). Registro em `Backups\Browtique\backup.log`.
  Se aparecer "nao conectou no servidor", conferir a internet e se o servidor está no ar.

## E-mail (convite e nova senha)

**Hoje (provisório):** os e-mails saem por um Gmail pessoal (`GMAIL_USER` + `GMAIL_APP_PASSWORD`), com o nome
"Browtique" e o endereço desse Gmail como remetente. Para criar a senha de app: ligar a verificação em duas etapas
na conta Google e gerar em myaccount.google.com/apppasswords.

**Quando a Browtique tiver domínio próprio (ex.: browtique.com.br):**
1. Na Resend, adicionar o domínio, colocar os registros DNS na Cloudflare e esperar ficar *Verified*.
2. Criar a chave (*Sending access*) e, no Coolify, pôr `RESEND_API_KEY` e
   `EMAIL_FROM=Browtique <nao-responda@browtique.com.br>`. Com a chave, a Resend passa na frente do Gmail.
3. Tirar `GMAIL_USER` e `GMAIL_APP_PASSWORD` do Coolify e apagar a senha de app na conta Google.
4. Limpar o código provisório: apagar `apps/api/src/modules/email/gmail.provisorio.ts`, o campo `gmail`
   em `config.ts` (e em `test/helpers.ts`), o ramo do Gmail em `defaultMailer` (`app.ts`), o teste
   "Gmail provisório" em `test/email.test.ts` e a dependência: `npm rm nodemailer @types/nodemailer -w @browtique/api`.
