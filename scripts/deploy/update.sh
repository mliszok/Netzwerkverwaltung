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

rollback_dir=""
bundle_dir=""
installed_list=""

undo_deploy_files() {
  [ -n "$installed_list" ] || return 0
  echo "Stelle die vorherigen Deployment-Dateien wieder her..." >&2
  restore_deploy_files "$rollback_dir/vorher" "$installed_list"
}

restore_source_for_rollback() {
  # The updater may switch registries for this release. Rollback images belong
  # to the previous source; values are passed as separate environment entries.
  [ -n "${NV_ROLLBACK_REGISTRY:-}" ] || return 0
  env_set IMAGE_REGISTRY "$NV_ROLLBACK_REGISTRY"
  env_set IMAGE_NAMESPACE "$NV_ROLLBACK_NAMESPACE"
  env_set GITHUB_REPOSITORY "$NV_ROLLBACK_REPOSITORY"
  env_set VERIFY_ATTESTATIONS "$NV_ROLLBACK_VERIFY"
}

# Die Deployment-Dateien vor dem Containeraustausch erneuern, damit
# `compose up` bereits die Compose-Datei der Zielversion verwendet. Ohne
# diesen Schritt entsteht ein Mischstand aus neuen Images und alten
# Installationsdateien - genau daran scheiterte 1.48 mit einer
# docker-compose.updater.yml aus 1.43.
if [ "${NV_SKIP_DEPLOY_FILES:-0}" = "1" ]; then
  echo "Erneuern der Deployment-Dateien ist ueber NV_SKIP_DEPLOY_FILES abgeschaltet."
else
  require_tar
  rollback_dir="$INSTALL_DIR/.update-rollback/$(date +%Y%m%d-%H%M%S)"
  bundle_dir="$rollback_dir/paket"
  installed_list="$rollback_dir/uebernommen.txt"
  mkdir -p "$rollback_dir"
  echo "Hole Deployment-Dateien der Version $new_version..."
  extract_release_bundle "$new_version" "$bundle_dir"
  verify_release_bundle "$bundle_dir"
  backup_deploy_files "$rollback_dir/vorher"
  install_deploy_files "$bundle_dir" "$installed_list"
  echo "Deployment-Dateien erneuert; vorheriger Stand liegt unter $rollback_dir/vorher."
fi

env_set APP_VERSION "$new_version"
echo "Lade API und Web $new_version..."
if ! compose pull api web; then
  env_set APP_VERSION "$old_version"
  restore_source_for_rollback
  undo_deploy_files
  die "Download fehlgeschlagen; APP_VERSION wurde auf $old_version zurueckgesetzt."
fi

echo "Aktualisiere Dienste..."
if compose up -d --wait --wait-timeout 240; then
  if compose exec -T api node -e \
    "fetch('http://127.0.0.1:3000/api/health').then(r=>r.json()).then(v=>process.exit(v.version==='$new_version'?0:1)).catch(()=>process.exit(1))"; then
    compose ps
    # Die Skripte in scripts/deploy erst hier austauschen. Dieses Skript laeuft
    # noch und wird von `sh` abschnittsweise nachgelesen; ausserdem braucht der
    # Rollback-Pfad oben die alten Skripte. Nach dem bestandenen Healthcheck
    # gibt es keinen Rollback mehr, und install_deploy_scripts ersetzt jede
    # Datei per Umbenennen, sodass der laufende Prozess seine urspruengliche
    # Datei behaelt.
    if [ -n "$bundle_dir" ]; then
      if install_deploy_scripts "$bundle_dir"; then
        rm -rf "$bundle_dir"
        echo "Update-Skripte unter scripts/deploy erneuert."
      else
        echo "Hinweis: Die Update-Skripte blieben unveraendert." >&2
      fi
    fi
    echo "Update von $old_version auf $new_version erfolgreich."
    exit 0
  fi
fi

echo "Update fehlgeschlagen; versuche Container-Rollback auf $old_version..." >&2
env_set APP_VERSION "$old_version"
restore_source_for_rollback
undo_deploy_files
compose pull api web || true
compose up -d --wait --wait-timeout 240 || true
die "Rollback der Container wurde versucht. Das zuvor erstellte DB-Backup fuer einen Schema-Restore aufbewahren."
