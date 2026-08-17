#!/bin/sh
set -eu

. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/common.sh"

require_docker
[ -f "$COMPOSE_FILE" ] || die "Compose-Datei fehlt: $COMPOSE_FILE"

if [ ! -f "$ENV_FILE" ]; then
  template="$INSTALL_DIR/.env.production.example"
  [ -f "$template" ] || die "Konfigurationsvorlage fehlt: $template"
  cp "$template" "$ENV_FILE"
  echo ".env wurde aus der Vorlage erstellt."
fi

[ -n "$(env_get POSTGRES_PASSWORD)" ] || env_set POSTGRES_PASSWORD "$(random_hex 32)"
[ -n "$(env_get JWT_ACCESS_SECRET)" ] || env_set JWT_ACCESS_SECRET "$(random_hex 48)"
[ -n "$(env_get JWT_REFRESH_SECRET)" ] || env_set JWT_REFRESH_SECRET "$(random_hex 48)"
[ -n "$(env_get NV_SECRET_KEY)" ] || env_set NV_SECRET_KEY "$(random_hex 48)"
chmod 600 "$ENV_FILE" 2>/dev/null || true

echo "Pruefe Compose-Konfiguration..."
compose config --quiet

echo "Lade Release-Images..."
if ! compose pull; then
  die "Images konnten nicht geladen werden. Bei privaten GHCR-Paketen zuerst 'docker login ghcr.io' ausfuehren."
fi

echo "Starte Netzwerkverwaltung..."
compose up -d --wait --wait-timeout 240
installed_version=$(env_get APP_VERSION)
compose exec -T api node -e \
  "fetch('http://127.0.0.1:3000/api/health').then(r=>r.json()).then(v=>process.exit(v.version==='$installed_version'?0:1)).catch(()=>process.exit(1))"
compose ps

echo
if [ -t 0 ]; then
  printf 'Initialen Administrator jetzt anlegen? [J/n] '
  IFS= read -r answer
  case "$answer" in
    n|N|nein|NEIN)
      echo "Spaeter ausfuehren: sh scripts/deploy/bootstrap-admin.sh"
      ;;
    *) sh "$SCRIPT_DIR/bootstrap-admin.sh" ;;
  esac
else
  echo "Initialen Administrator anlegen: sh scripts/deploy/bootstrap-admin.sh"
fi

echo
if [ -t 0 ]; then
  printf 'Sichere Web-Updates ueber den separaten nv-updater einrichten? [J/n] '
  IFS= read -r answer
  case "$answer" in
    n|N|nein|NEIN) echo "Spaeter ausfuehren: sh scripts/deploy/install-updater.sh" ;;
    *) sh "$SCRIPT_DIR/install-updater.sh" ;;
  esac
else
  echo "Web-Updates einrichten: sh scripts/deploy/install-updater.sh"
fi
