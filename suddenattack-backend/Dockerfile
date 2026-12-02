# syntax=docker/dockerfile:1

# ---- build: instala tudo, gera o Prisma Client e compila o Nest ----
# Também é usado pelo serviço "migrate" do docker-compose.prod.yml (precisa do Prisma CLI).
FROM node:22-slim AS build
WORKDIR /app

COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
RUN npm ci

COPY . .
RUN npm run build

# ---- runtime: só dependências de produção + dist ----
FROM node:22-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
# --ignore-scripts: o postinstall roda "prisma generate", mas o client já vem compilado em dist/.
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

COPY --from=build /app/dist ./dist

USER node
EXPOSE 3000
CMD ["node", "dist/main"]
