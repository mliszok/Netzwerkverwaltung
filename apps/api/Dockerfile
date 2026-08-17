# syntax=docker/dockerfile:1

# ---------------------------------------------------------------------------
# Build-Stage: Abhaengigkeiten installieren, Prisma-Client generieren, API bauen
# ---------------------------------------------------------------------------
FROM node:20-alpine AS build
WORKDIR /app

# Manifeste zuerst kopieren (besseres Layer-Caching)
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN --mount=type=cache,id=netzwerkverwaltung-npm,target=/root/.npm,sharing=locked \
    npm ci --prefer-offline \
      --fetch-retries=5 \
      --fetch-retry-mintimeout=5000 \
      --fetch-retry-maxtimeout=30000 \
      --fetch-timeout=60000

# Restlichen Quellcode kopieren
COPY . .

# Prisma-Client AUS DEM ROOT generieren – so wird prisma.config.ts nicht geladen
# und es ist zur Build-Zeit keine DATABASE_URL noetig. Danach die API bauen.
RUN npx prisma generate --schema apps/api/prisma/schema.prisma \
 && npm run build --workspace apps/api

# ---------------------------------------------------------------------------
# Runtime-Stage: nur das Noetige zum Ausfuehren
# ---------------------------------------------------------------------------
FROM node:20-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app

# Abhaengigkeiten (inkl. Prisma-CLI fuer Migrationen) + Build-Artefakte uebernehmen
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY --from=build /app/apps/api/tsconfig.json ./apps/api/tsconfig.json
COPY --from=build /app/apps/api/prisma ./apps/api/prisma
COPY --from=build /app/apps/api/prisma.config.ts ./apps/api/prisma.config.ts

COPY apps/api/docker-entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh

WORKDIR /app/apps/api
EXPOSE 3000
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
