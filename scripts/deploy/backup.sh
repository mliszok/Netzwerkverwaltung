#!/bin/sh
set -eu

. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/common.sh"

require_docker
require_installation

backup_dir=${1:-$INSTALL_DIR/backups}
mkdir -p "$backup_dir"
timestamp=$(date '+%Y%m%d-%H%M%S')
target="$backup_dir/netzwerkverwaltung-$timestamp.dump"
container_file="/tmp/netzwerkverwaltung-backup.dump"

echo "Erstelle PostgreSQL-Backup..."
compose exec -T db sh -c \
  'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB" -f /tmp/netzwerkverwaltung-backup.dump'
compose cp "db:$container_file" "$target"
compose exec -T db rm -f "$container_file"

echo "$target"
