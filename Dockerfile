# Browtique CRM — imagem de produção (usada pelo Coolify).
# Um único serviço: a API em /api e as telas já compiladas no mesmo endereço.

# ——— 1. Instala e compila ———————————————————————————————————————————
FROM node:24-bookworm-slim AS build
WORKDIR /app

# Só os package.json primeiro: a instalação fica em cache enquanto as dependências não mudam.
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

# ——— 2. Imagem final, enxuta ———————————————————————————————————————
FROM node:24-bookworm-slim
ENV NODE_ENV=production \
    PORT=3333 \
    WEB_DIST_DIR=/app/apps/web/dist \
    WHATSAPP_AUTH_DIR=/data/whatsapp-auth \
    UPLOADS_DIR=/data/uploads \
    PGLITE_DIR=/data/pglite
WORKDIR /app

COPY --from=build --chown=node:node /app/package.json /app/package-lock.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/packages ./packages
COPY --from=build --chown=node:node /app/apps/api ./apps/api
COPY --from=build --chown=node:node /app/apps/web/package.json ./apps/web/package.json
COPY --from=build --chown=node:node /app/apps/web/dist ./apps/web/dist

# /data guarda o que não pode sumir entre uma atualização e outra (sessão do WhatsApp).
# No Coolify, ligue um volume persistente em /data.
RUN mkdir -p /data && chown node:node /data
VOLUME /data

USER node
EXPOSE 3333
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3333)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

WORKDIR /app/apps/api
CMD ["node", "--import", "tsx", "src/server.ts"]
