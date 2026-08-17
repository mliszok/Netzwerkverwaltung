#!/bin/sh
set -eu

. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/common.sh"

[ "$#" -eq 1 ] || die "Aufruf: sh scripts/deploy/rollback.sh VERSION"
target=$(normalize_version "$1")

echo "Hinweis: Ein Container-Rollback macht Datenbankmigrationen nicht automatisch rueckgaengig."
printf 'Rollback auf %s fortsetzen? [j/N] ' "$target"
IFS= read -r answer
case "$answer" in
  j|J|ja|JA) ;;
  *) echo "Abgebrochen."; exit 0 ;;
esac

exec sh "$SCRIPT_DIR/update.sh" "$target"
