# syntax=docker/dockerfile:1

# ---------------------------------------------------------------------------
# Build-Stage: Frontend mit Vite bauen
# ---------------------------------------------------------------------------
FROM node:20-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci

COPY . .

# Leere VITE_API_URL -> der Client spricht die API relativ unter "/api" an.
# nginx (siehe runtime) proxyt "/api" an den API-Container -> gleiche Origin,
# daher kein CORS noetig und unabhaengig von Hostname/Port des NAS.
ENV VITE_API_URL=""
RUN npm run build --workspace apps/web

# ---------------------------------------------------------------------------
# Runtime-Stage: statisch via nginx ausliefern + /api weiterleiten
# ---------------------------------------------------------------------------
FROM nginx:alpine AS runtime
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
