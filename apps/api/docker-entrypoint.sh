#!/bin/sh
set -e

node /app/scripts/check-node-version.mjs

cd /app/apps/api

echo "[entrypoint] Wende Datenbank-Migrationen an (prisma migrate deploy)..."
npx prisma migrate deploy

# Sicherer Erstinstallationsweg fuer Produktionssysteme. Das Kommando legt nur
# dann einen Admin + Standard-Mandanten an, wenn noch kein Benutzer existiert.
if [ "${1:-}" = "bootstrap-admin" ]; then
  echo "[entrypoint] Lege initialen Administrator an..."
  exec node dist/src/bootstrap-admin.js
fi

# Beim allerersten Start kann ein Admin-Benutzer + Beispieldaten angelegt werden.
# Dazu im Compose/Container RUN_SEED=true setzen, danach wieder auf false.
# In Produktion (NODE_ENV=production) ist der Seed gesperrt, weil er Demo-Daten
# und einen Admin mit Standardpasswort anlegt; nur mit SEED_ALLOW_PRODUCTION=true
# und gesetztem SEED_ADMIN_PASSWORD. Das Seed-Skript liegt kompiliert unter
# dist/prisma/seed.js (ts-node ist im Laufzeit-Image nicht enthalten).
if [ "$RUN_SEED" = "true" ]; then
  if [ "${NODE_ENV:-}" = "production" ] && [ "${SEED_ALLOW_PRODUCTION:-}" != "true" ]; then
    echo "[entrypoint] RUN_SEED=true ignoriert: Seed ist in Produktion gesperrt (SEED_ALLOW_PRODUCTION=true + SEED_ADMIN_PASSWORD zum Freigeben; fuer die Erstinstallation 'bootstrap-admin' verwenden)."
  else
    echo "[entrypoint] RUN_SEED=true -> Seed (Admin + Beispiel-Verbindungskette)..."
    node dist/prisma/seed.js || echo "[entrypoint] Seed uebersprungen/fehlgeschlagen (evtl. bereits vorhanden)."
  fi
fi

echo "[entrypoint] Starte API auf Port ${API_PORT:-3000}..."
exec node dist/src/main.js
