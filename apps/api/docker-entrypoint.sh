#!/bin/sh
set -e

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
if [ "$RUN_SEED" = "true" ]; then
  echo "[entrypoint] RUN_SEED=true -> Seed (Admin + Beispiel-Verbindungskette)..."
  npx prisma db seed || echo "[entrypoint] Seed uebersprungen (evtl. bereits vorhanden)."
fi

echo "[entrypoint] Starte API auf Port ${API_PORT:-3000}..."
exec node dist/src/main.js
