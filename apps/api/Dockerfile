# syntax=docker/dockerfile:1

# ---------------------------------------------------------------------------
# Build-Stage: Abhaengigkeiten installieren, Prisma-Client generieren, API bauen
# ---------------------------------------------------------------------------
FROM node:24.22.1-alpine AS build
RUN apk upgrade --no-cache && npm install --global npm@12.2.0
WORKDIR /app

# Manifeste zuerst kopieren (besseres Layer-Caching)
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

# Restlichen Quellcode kopieren
COPY . .

# Prisma-Client AUS DEM ROOT generieren – so wird prisma.config.ts nicht geladen
# und es ist zur Build-Zeit keine DATABASE_URL noetig. Danach die API bauen
# (nest build nutzt tsconfig.build.json: ohne Unit-Tests/*.spec.ts).
RUN npx prisma generate --schema apps/api/prisma/schema.prisma \
 && npm run build --workspace apps/api

# ---------------------------------------------------------------------------
# Runtime-Stage: nur produktive Abhaengigkeiten (keine devDependencies)
# ---------------------------------------------------------------------------
# Statt das komplette Build-node_modules zu kopieren und zu prunen, werden die
# produktiven Abhaengigkeiten hier frisch aus dem Lockfile installiert
# (`npm ci --omit=dev`): Nest-CLI, TypeScript-Toolchain, Vitest, ESLint, Vite usw.
# fehlen damit im Image. Die Prisma-CLI ist eine regulaere Abhaengigkeit der API
# (Entrypoint: `prisma migrate deploy`) und braucht keine Sonderbehandlung mehr.
# `-w apps/api --include-workspace-root` beschraenkt die Installation auf den
# Baum des API-Workspaces (+ Root): ~490 MB statt ~685 MB node_modules. Einzelne
# im Root gehoistete Web-Pakete (z.B. react) bleiben durch die Lockfile-Struktur
# dennoch enthalten – harmlos, aber bekannt. Die Manifeste aller Workspaces
# muessen fuer den Lockfile-Abgleich vorliegen.
FROM node:24.22.1-alpine AS runtime
RUN apk upgrade --no-cache && npm install --global npm@12.2.0
ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
COPY scripts/check-node-version.mjs ./scripts/check-node-version.mjs
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/updater/package.json apps/updater/
RUN --mount=type=cache,id=netzwerkverwaltung-npm,target=/root/.npm,sharing=locked \
    npm ci --omit=dev -w apps/api --include-workspace-root \
      --no-audit --no-fund --prefer-offline \
      --fetch-retries=5 \
      --fetch-retry-mintimeout=5000 \
      --fetch-retry-maxtimeout=30000 \
      --fetch-timeout=60000

# Build-Artefakte, Schema/Migrationen (fuer migrate deploy) und Prisma-Konfiguration
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/api/prisma ./apps/api/prisma
COPY --from=build /app/apps/api/prisma.config.ts ./apps/api/prisma.config.ts

# Prisma-Client gegen das frische node_modules generieren (Query-Engine wird
# dabei geladen; Cache beschleunigt wiederholte Builds).
RUN --mount=type=cache,id=netzwerkverwaltung-prisma,target=/root/.cache/prisma,sharing=locked \
    npx prisma generate --schema apps/api/prisma/schema.prisma \
 && npx prisma --version

COPY apps/api/docker-entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh

WORKDIR /app/apps/api
EXPOSE 3000
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
