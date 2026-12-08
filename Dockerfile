# Imagens de um módulo AppStart MFE: `--target web` e `--target api`.
# Mesmo padrão do Dockerfile do shell: vai para a raiz do repo do módulo (via MR),
# com este nginx.conf em apps/web/nginx.conf. Exige `prisma` em dependencies da API
# (o migrate deploy roda ao subir), como no shell.
#   docker build --build-arg ROUTE=schedules --target web -t <imagem> .

FROM docker.io/library/node:24-alpine AS base
RUN apk add --no-cache libc6-compat openssl
RUN corepack enable
WORKDIR /app
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./

# ---------- web ----------
FROM base AS web-build
# Rota do módulo no portal: os assets saem em /<rota>/assets e o remote em /<rota>/remoteEntry.js.
ARG ROUTE
# Vazio = mesma origem do shell (/api/v1/auth/...).
ENV VITE_SHELL_BASE_URL=""
COPY apps/web/package.json ./apps/web/
RUN pnpm install --frozen-lockfile --filter ./apps/web... --filter . --ignore-scripts \
  && pnpm --filter ./apps/web... rebuild
COPY apps/web ./apps/web
RUN test -n "$ROUTE" && pnpm --filter ./apps/web build --base=/${ROUTE}/

FROM docker.io/library/nginx:1.27-alpine AS web
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=web-build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]

# ---------- api ----------
FROM base AS api-build
COPY apps/api/package.json ./apps/api/
RUN pnpm install --frozen-lockfile --filter ./apps/api... --ignore-scripts \
  && pnpm --filter ./apps/api... rebuild
COPY apps/api ./apps/api
RUN pnpm --filter ./apps/api exec prisma generate --schema prisma/schema.prisma \
  && pnpm --filter ./apps/api build \
  && pnpm --filter ./apps/api deploy --prod /out \
  && cp -r apps/api/dist /out/ \
  && cd /out \
  && node_modules/.bin/prisma generate --schema prisma/schema.prisma

FROM docker.io/library/node:24-alpine AS api
RUN apk add --no-cache openssl
ENV NODE_ENV=production API_PORT=3000
WORKDIR /app
COPY --from=api-build --chown=node:node /out/node_modules ./node_modules
COPY --from=api-build --chown=node:node /out/package.json ./package.json
COPY --from=api-build --chown=node:node /out/dist ./dist
COPY --from=api-build --chown=node:node /out/prisma ./prisma
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${API_PORT}/health/live" >/dev/null || exit 1
CMD ["sh", "-c", "node_modules/.bin/prisma migrate deploy --schema prisma/schema.prisma && exec node dist/main.js"]
