# Backend (Fastify) e CLI di gestione (migrate, admin:create, keys:rotate...): TypeScript eseguito con tsx.
# Build dalla radice del repository: docker build -f docker/backend.Dockerfile .

# --- Dipendenze di produzione dei soli workspace shared e backend ---
FROM node:24.21.0-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/backend/package.json apps/backend/
# Il lockfile descrive tutti i workspace: serve anche il package.json del frontend, che però non viene installato.
COPY apps/frontend/package.json apps/frontend/
RUN npm ci --omit=dev --workspace @palle/shared --workspace @palle/backend --no-audit --no-fund \
  && npm cache clean --force

# --- Immagine finale ---
FROM node:24.21.0-alpine
# Il filesystem del container è in sola lettura: cache e log di npm vanno sul tmpfs /tmp.
ENV NODE_ENV=production \
    NPM_CONFIG_CACHE=/tmp/.npm \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false
WORKDIR /app
# File di proprietà di root: l'utente node li legge ma non li modifica.
COPY --from=deps /app ./
COPY tsconfig.base.json ./
COPY packages/shared/tsconfig.json packages/shared/
COPY packages/shared/src packages/shared/src
COPY apps/backend/tsconfig.json apps/backend/
COPY apps/backend/src apps/backend/src
WORKDIR /app/apps/backend
USER node
EXPOSE 3000
CMD ["/app/node_modules/.bin/tsx", "--conditions=development", "src/server.ts"]
