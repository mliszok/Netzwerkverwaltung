# syntax=docker/dockerfile:1

# ---------------------------------------------------------------------------
# Build-Stage: Frontend mit Vite bauen
# ---------------------------------------------------------------------------
FROM node:24.22.1-alpine AS build
RUN apk upgrade --no-cache && npm install --global npm@12.2.0
WORKDIR /app

COPY package.json package-lock.json ./
COPY scripts/check-node-version.mjs ./scripts/check-node-version.mjs
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/updater/package.json apps/updater/
RUN --mount=type=cache,id=netzwerkverwaltung-npm,target=/root/.npm,sharing=locked \
    npm ci --prefer-offline \
      --fetch-retries=5 \
      --fetch-retry-mintimeout=5000 \
      --fetch-retry-maxtimeout=30000 \
      --fetch-timeout=60000

COPY . .

# Leere VITE_API_URL -> der Client spricht die API relativ unter "/api" an.
# nginx (siehe runtime) proxyt "/api" an den API-Container -> gleiche Origin,
# daher kein CORS noetig und unabhaengig von Hostname/Port des NAS.
ENV VITE_API_URL=""
RUN npm run build --workspace apps/web

# ---------------------------------------------------------------------------
# Runtime-Stage: statisch via nginx ausliefern + /api weiterleiten
# ---------------------------------------------------------------------------
FROM nginx:1.31-alpine AS runtime
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
