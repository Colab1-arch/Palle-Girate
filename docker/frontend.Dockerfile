# Frontend: build di Vite servita da nginx (utente non-root, porta 8080), che fa anche da proxy per /api.
# Build dalla radice del repository: docker build -f docker/frontend.Dockerfile .

# --- Build ---
FROM node:24.21.0-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/frontend/package.json apps/frontend/
# Il lockfile descrive tutti i workspace: serve anche il package.json del backend, che però non viene installato.
COPY apps/backend/package.json apps/backend/
# Servono anche le dipendenze di sviluppo (Vite, TypeScript) e quelle della radice.
RUN npm ci --workspace @palle/shared --workspace @palle/frontend --include-workspace-root --no-audit --no-fund
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/frontend apps/frontend
RUN npm run build -w @palle/frontend

# --- Immagine finale ---
FROM nginxinc/nginx-unprivileged:1.30.6-alpine
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/frontend/dist /usr/share/nginx/html
EXPOSE 8080
