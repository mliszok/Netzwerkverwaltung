#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
INSTALL_DIR=${NV_INSTALL_DIR:-$(CDPATH= cd -- "$SCRIPT_DIR/../.." && pwd)}
COMPOSE_FILE=${NV_COMPOSE_FILE:-$INSTALL_DIR/docker-compose.prod.yml}
ENV_FILE=${NV_ENV_FILE:-$INSTALL_DIR/.env}

# Dateien, die zur Installation und nicht zur Anwendung gehoeren. Die Liste
# muss mit DEPLOY_FILES in apps/updater/server.py uebereinstimmen, sonst
# stellen Weboberflaechen- und Kommandozeilen-Update unterschiedliche Staende
# her. `scripts/deploy` wird gesondert behandelt, weil sich die laufenden
# Skripte darin selbst ersetzen.
DEPLOY_FILES='docker-compose.prod.yml docker-compose.cs.yml docker-compose.updater.yml .env.production.example INSTALLATION.md release-notes.json'
RELEASE_DIR_IN_IMAGE=/opt/netzwerkverwaltung/release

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

require_tar() {
  command -v tar >/dev/null 2>&1 || \
    die "tar wurde nicht gefunden; es wird zum Entpacken der Deployment-Dateien benoetigt."
}

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d' ' -f1
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | cut -d' ' -f1
  elif command -v openssl >/dev/null 2>&1; then
    openssl dgst -sha256 "$1" | sed 's/.*= *//'
  else
    die "Kein Pruefsummenwerkzeug gefunden (sha256sum, shasum oder openssl)."
  fi
}

updater_image_ref() {
  registry=$(env_get IMAGE_REGISTRY)
  [ -n "$registry" ] || registry=ghcr.io
  namespace=$(env_get IMAGE_NAMESPACE)
  [ -n "$namespace" ] || namespace=mliszok
  printf '%s/%s/netzwerkverwaltung-updater:%s\n' "$registry" "$namespace" "$1"
}

# Holt die Deployment-Dateien der Zielversion aus dem Updater-Image; genau
# diese Quelle nutzt auch der Dienst nv-updater.
extract_release_bundle() {
  version=$1
  destination=$2
  image_ref=$(updater_image_ref "$version")

  docker pull "$image_ref" >/dev/null || \
    die "Updater-Image $image_ref konnte nicht geladen werden. Mit NV_SKIP_DEPLOY_FILES=1 laesst sich das Erneuern der Deployment-Dateien ueberspringen."
  container_id=$(docker create "$image_ref") || \
    die "Temporaerer Container fuer $image_ref konnte nicht erstellt werden."
  case "$container_id" in
    *[!0-9a-f]*|'') die "Temporaerer Container fuer $image_ref konnte nicht erstellt werden." ;;
  esac

  mkdir -p "$destination"
  archive="$destination.tar"
  error_log="$destination.err"
  # Bewusst der Strom-Weg statt `docker cp <ctr>:<pfad> <ziel>`: die Docker-CLI
  # setzt beim Schreiben Dateirechte ueber fchmodat2 und scheitert auf
  # NAS-Kernen vor Linux 6.6 mit "bad address". Das tar auf stdout kommt ohne
  # diese Rechtelogik aus.
  status=0
  docker cp "$container_id:$RELEASE_DIR_IN_IMAGE/." - >"$archive" 2>"$error_log" || status=$?
  docker rm -f "$container_id" >/dev/null 2>&1 || true
  if [ "$status" -ne 0 ] || [ ! -s "$archive" ]; then
    detail=$(tail -c 500 "$error_log" 2>/dev/null || true)
    die "Deployment-Dateien konnten nicht gelesen werden: $detail"
  fi

  tar -x -f "$archive" -C "$destination" || die "Deployment-Paket konnte nicht entpackt werden."
  rm -f "$archive" "$error_log"
}

# Prueft das entpackte Paket vollstaendig, bevor irgendetwas kopiert wird. Der
# Abgleich der Dateianzahl stellt sicher, dass keine ungelistete und damit
# ungepruefte Datei mitkommt.
verify_release_bundle() {
  bundle=$1
  [ -f "$bundle/SHA256SUMS" ] || die "Deployment-Paket enthaelt keine SHA256SUMS-Datei."
  # Vorab pruefen: sha256_of laeuft in einer Kommandosubstitution, ein Abbruch
  # darin wuerde nur als leere Pruefsumme und damit als irrefuehrender
  # Manipulationsverdacht auffallen.
  command -v sha256sum >/dev/null 2>&1 || command -v shasum >/dev/null 2>&1 || \
    command -v openssl >/dev/null 2>&1 || \
    die "Kein Pruefsummenwerkzeug gefunden (sha256sum, shasum oder openssl)."
  checked=0
  while IFS= read -r line || [ -n "$line" ]; do
    [ -n "$line" ] || continue
    expected=${line%%  *}
    relative=${line#*  }
    case "$relative" in
      ''|/*|*..*) die "Ungueltiger Pfad im Deployment-Paket: $relative" ;;
    esac
    [ -f "$bundle/$relative" ] || die "Datei fehlt im Deployment-Paket: $relative"
    actual=$(sha256_of "$bundle/$relative")
    [ "$actual" = "$expected" ] || die "Pruefsumme stimmt nicht: $relative"
    checked=$((checked + 1))
  done < "$bundle/SHA256SUMS"
  [ "$checked" -gt 0 ] || die "SHA256SUMS im Deployment-Paket ist leer."
  present=$(find "$bundle" -type f ! -name SHA256SUMS | wc -l | tr -d ' ')
  [ "$present" -eq "$checked" ] || \
    die "Deployment-Paket enthaelt $present Dateien, SHA256SUMS listet $checked."
  echo "Deployment-Paket geprueft: $checked Dateien."
}

backup_deploy_files() {
  destination=$1
  mkdir -p "$destination"
  for relative in $DEPLOY_FILES; do
    [ -f "$INSTALL_DIR/$relative" ] || continue
    cp -p "$INSTALL_DIR/$relative" "$destination/$relative"
  done
  if [ -d "$INSTALL_DIR/scripts/deploy" ]; then
    mkdir -p "$destination/scripts"
    cp -Rp "$INSTALL_DIR/scripts/deploy" "$destination/scripts/deploy"
  fi
}

# Uebernimmt alles ausser scripts/deploy. Jede Datei wird ueber eine temporaere
# Datei umbenannt, damit ein Abbruch keine halb geschriebene Compose-Datei
# hinterlaesst. Die uebernommenen Pfade werden protokolliert, weil ein Rollback
# sonst nicht entscheiden kann, ob eine Datei vorher fehlte.
install_deploy_files() {
  source_dir=$1
  installed_list=$2
  : > "$installed_list"
  for relative in $DEPLOY_FILES; do
    [ -f "$source_dir/$relative" ] || continue
    cp -p "$source_dir/$relative" "$INSTALL_DIR/$relative.nv-neu.$$"
    mv "$INSTALL_DIR/$relative.nv-neu.$$" "$INSTALL_DIR/$relative"
    printf '%s\n' "$relative" >> "$installed_list"
  done
}

restore_deploy_files() {
  backup_dir=$1
  installed_list=$2
  [ -f "$installed_list" ] || return 0
  while IFS= read -r relative || [ -n "$relative" ]; do
    [ -n "$relative" ] || continue
    if [ -f "$backup_dir/$relative" ]; then
      cp -p "$backup_dir/$relative" "$INSTALL_DIR/$relative"
    else
      rm -f "$INSTALL_DIR/$relative"
    fi
  done < "$installed_list"
}

# Ersetzt die Skripte einzeln per mv. rename(2) loest den alten Verzeichnis-
# eintrag nur ab; ein bereits laufendes Skript liest weiter aus seiner
# urspruenglichen Datei und nicht aus der neuen Fassung.
install_deploy_scripts() {
  source_scripts=$1/scripts/deploy
  if [ ! -d "$source_scripts" ]; then
    echo "Deployment-Paket enthaelt keine Update-Skripte." >&2
    return 1
  fi
  target_scripts=$INSTALL_DIR/scripts/deploy
  mkdir -p "$target_scripts"
  for candidate in "$source_scripts"/*; do
    [ -f "$candidate" ] || continue
    name=${candidate##*/}
    cp -p "$candidate" "$target_scripts/$name.nv-neu.$$"
    case "$name" in
      *.sh) chmod +x "$target_scripts/$name.nv-neu.$$" 2>/dev/null || true ;;
    esac
    mv "$target_scripts/$name.nv-neu.$$" "$target_scripts/$name"
  done
}
