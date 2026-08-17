#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
INSTALL_DIR=$(CDPATH= cd -- "$SCRIPT_DIR/../.." && pwd)
COMPOSE_FILE=${NV_COMPOSE_FILE:-$INSTALL_DIR/docker-compose.prod.yml}
ENV_FILE=${NV_ENV_FILE:-$INSTALL_DIR/.env}

die() {
  echo "Fehler: $*" >&2
  exit 1
}

require_docker() {
  command -v docker >/dev/null 2>&1 || die "Docker wurde nicht gefunden."
  docker compose version >/dev/null 2>&1 || die "Docker Compose v2 wurde nicht gefunden."
}

require_installation() {
  [ -f "$COMPOSE_FILE" ] || die "Compose-Datei fehlt: $COMPOSE_FILE"
  [ -f "$ENV_FILE" ] || die ".env fehlt: $ENV_FILE"
}

compose() {
  docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"
}

env_get() {
  key=$1
  sed -n "s/^${key}=//p" "$ENV_FILE" | tail -n 1
}

env_set() {
  key=$1
  value=$2
  tmp="${ENV_FILE}.tmp.$$"
  awk -v key="$key" -v value="$value" '
    BEGIN { found = 0 }
    index($0, key "=") == 1 { print key "=" value; found = 1; next }
    { print }
    END { if (!found) print key "=" value }
  ' "$ENV_FILE" > "$tmp"
  mv "$tmp" "$ENV_FILE"
}

random_hex() {
  bytes=${1:-32}
  if command -v od >/dev/null 2>&1; then
    od -An -N "$bytes" -tx1 /dev/urandom | tr -d ' \n'
  else
    # Einige NAS-Systeme (unter anderem QNAP) liefern kein `od` mit. Die
    # gefilterten Zeichen aus /dev/urandom ergeben weiterhin exakt dieselbe
    # hexadezimale Laenge und benoetigen nur POSIX-Basiswerkzeuge.
    LC_ALL=C tr -dc '0123456789abcdef' </dev/urandom | head -c "$((bytes * 2))"
  fi
}

normalize_version() {
  version=${1#v}
  echo "$version" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$' || \
    die "Version muss SemVer entsprechen, z.B. 1.43.0."
  printf '%s\n' "$version"
}
