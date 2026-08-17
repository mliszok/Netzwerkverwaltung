#!/bin/sh
set -eu

. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/common.sh"

require_docker
require_installation
[ "$#" -ge 1 ] || die "Aufruf: sh scripts/deploy/update.sh VERSION"

new_version=$(normalize_version "$1")
old_version=$(env_get APP_VERSION)
[ -n "$old_version" ] || die "APP_VERSION fehlt in .env."

if [ "$new_version" = "$old_version" ]; then
  echo "Version $new_version ist bereits konfiguriert."
  exit 0
fi

echo "Sichere Datenbank vor dem Update..."
sh "$SCRIPT_DIR/backup.sh"

env_set APP_VERSION "$new_version"
echo "Lade API und Web $new_version..."
if ! compose pull api web; then
  env_set APP_VERSION "$old_version"
  die "Download fehlgeschlagen; APP_VERSION wurde auf $old_version zurueckgesetzt."
fi

echo "Aktualisiere Dienste..."
if compose up -d --wait --wait-timeout 240; then
  if compose exec -T api node -e \
    "fetch('http://127.0.0.1:3000/api/health').then(r=>r.json()).then(v=>process.exit(v.version==='$new_version'?0:1)).catch(()=>process.exit(1))"; then
    compose ps
    echo "Update von $old_version auf $new_version erfolgreich."
    exit 0
  fi
fi

echo "Update fehlgeschlagen; versuche Container-Rollback auf $old_version..." >&2
env_set APP_VERSION "$old_version"
compose pull api web || true
compose up -d --wait --wait-timeout 240 || true
die "Rollback der Container wurde versucht. Das zuvor erstellte DB-Backup fuer einen Schema-Restore aufbewahren."
