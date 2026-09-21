#!/bin/sh
set -eu

. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/common.sh"

require_docker
require_installation

UPDATER_COMPOSE_FILE=${NV_UPDATER_COMPOSE_FILE:-$INSTALL_DIR/docker-compose.updater.yml}
[ -f "$UPDATER_COMPOSE_FILE" ] || die "Updater-Compose-Datei fehlt: $UPDATER_COMPOSE_FILE"
docker_socket_path=$(env_get DOCKER_SOCKET_PATH)
[ -n "$docker_socket_path" ] || docker_socket_path=/var/run/docker.sock
[ -S "$docker_socket_path" ] || die "Docker-Socket $docker_socket_path wurde nicht gefunden. DOCKER_SOCKET_PATH ggf. anpassen."
env_set DOCKER_SOCKET_PATH "$docker_socket_path"

host_uid=$(env_get UPDATER_HOST_UID)
[ -n "$host_uid" ] || host_uid=$(id -u)
host_gid=$(env_get UPDATER_HOST_GID)
[ -n "$host_gid" ] || host_gid=$(id -g)
socket_gid=$(env_get UPDATER_DOCKER_SOCKET_GID)
if [ -z "$socket_gid" ]; then
  socket_gid=$(stat -c '%g' "$docker_socket_path" 2>/dev/null || stat -f '%g' "$docker_socket_path" 2>/dev/null || echo 0)
fi
env_set UPDATER_HOST_UID "$host_uid"
env_set UPDATER_HOST_GID "$host_gid"
env_set UPDATER_DOCKER_SOCKET_GID "$socket_gid"

install_path=$(CDPATH= cd -- "$INSTALL_DIR" && pwd -P)
docker_config_path=${DOCKER_CONFIG:-$install_path/.docker-auth}
case "$docker_config_path" in
  /*) ;;
  *) docker_config_path="$install_path/$docker_config_path" ;;
esac
mkdir -p "$docker_config_path"
docker_config_path=$(CDPATH= cd -- "$docker_config_path" && pwd -P)
chmod 700 "$docker_config_path" 2>/dev/null || true
if [ ! -f "$docker_config_path/config.json" ]; then
  printf '{}\n' > "$docker_config_path/config.json"
  chmod 600 "$docker_config_path/config.json" 2>/dev/null || true
  echo "Hinweis: Keine Docker-Anmeldung in $docker_config_path/config.json gefunden."
fi

# Der Updater laeuft mit cap_drop: ALL und damit ohne CAP_DAC_OVERRIDE. Er kann
# config.json deshalb nur lesen, wenn die Datei ihm selbst gehoert - auch dann,
# wenn er als root laeuft. Passt der Besitzer nicht, scheitert jeder
# Image-Download im Container mit "unauthorized", obwohl `docker login` auf dem
# Host erfolgreich war.
config_owner=$(stat -c '%u' "$docker_config_path/config.json" 2>/dev/null || stat -f '%u' "$docker_config_path/config.json" 2>/dev/null || echo "")
if [ -n "$config_owner" ] && [ "$config_owner" != "$host_uid" ]; then
  if chown "$host_uid:$host_gid" "$docker_config_path" "$docker_config_path/config.json" 2>/dev/null; then
    echo "Besitzer der Docker-Anmeldung auf $host_uid:$host_gid korrigiert (Benutzer des Updaters)."
  else
    die "Die Docker-Anmeldung $docker_config_path/config.json gehoert UID $config_owner, der Updater laeuft als UID $host_uid und kann sie nicht lesen. Bitte ausfuehren: chown $host_uid:$host_gid '$docker_config_path' '$docker_config_path/config.json'"
  fi
fi

updater_secret=$(env_get UPDATER_SHARED_SECRET)
[ ${#updater_secret} -ge 32 ] || env_set UPDATER_SHARED_SECRET "$(random_hex 48)"
env_set UPDATER_ENABLED true
env_set UPDATER_URL http://nv-updater:8080
env_set INSTALLATION_PATH "$install_path"
env_set UPDATER_DOCKER_CONFIG_PATH "$docker_config_path"
[ -n "$(env_get VERIFY_ATTESTATIONS)" ] || env_set VERIFY_ATTESTATIONS false
[ -n "$(env_get UPDATE_CHECK_INTERVAL_SECONDS)" ] || env_set UPDATE_CHECK_INTERVAL_SECONDS 21600

release_token=$(env_get GITHUB_RELEASE_TOKEN)
if [ -z "$release_token" ] && [ -t 0 ]; then
  echo "Fuer private GitHub-Releases wird ein Fine-grained Token mit 'Contents: Read' benoetigt."
  printf 'GitHub-Release-Token eingeben (leer = spaeter konfigurieren): '
  stty -echo 2>/dev/null || true
  IFS= read -r release_token
  stty echo 2>/dev/null || true
  echo
  [ -z "$release_token" ] || env_set GITHUB_RELEASE_TOKEN "$release_token"
fi
chmod 600 "$ENV_FILE" 2>/dev/null || true

project_name=$(env_get COMPOSE_PROJECT_NAME)
[ -n "$project_name" ] || project_name=netzwerkverwaltung
app_network_name=$(env_get UPDATER_APP_NETWORK_NAME)
[ -n "$app_network_name" ] || app_network_name="${project_name}_default"
env_set UPDATER_APP_NETWORK_NAME "$app_network_name"

echo "Pruefe Updater-Konfiguration..."
docker --config "$docker_config_path" compose --env-file "$ENV_FILE" -p "${project_name}-updater" -f "$UPDATER_COMPOSE_FILE" config --quiet

registry=$(env_get IMAGE_REGISTRY); [ -n "$registry" ] || registry=ghcr.io
namespace=$(env_get IMAGE_NAMESPACE); [ -n "$namespace" ] || namespace=mliszok
version=$(env_get APP_VERSION)
updater_image="$registry/$namespace/netzwerkverwaltung-updater:$version"
if ! docker --config "$docker_config_path" pull "$updater_image"; then
  die "Updater-Image ist mit der gemounteten Docker-Anmeldung nicht lesbar. Ausfuehren: DOCKER_CONFIG='$docker_config_path' docker login '$registry'"
fi

echo "Starte separaten nv-updater..."
docker --config "$docker_config_path" compose --env-file "$ENV_FILE" -p "${project_name}-updater" -f "$UPDATER_COMPOSE_FILE" up -d --pull always --wait --wait-timeout 120

# Gegenprobe IM Container: Der Host-Login oben beweist nur, dass die Datei auf
# dem Host taugt. Stimmen Einbindung und DOCKER_CONFIG in der Compose-Datei
# nicht ueberein, oder darf der Updater-Benutzer die Datei nicht lesen, findet
# der Dienst spaeter keine Zugangsdaten und jedes Update scheitert mit einem
# irrefuehrenden "unauthorized".
updater_container=$(docker --config "$docker_config_path" compose --env-file "$ENV_FILE" -p "${project_name}-updater" -f "$UPDATER_COMPOSE_FILE" ps -q updater)
if [ -n "$updater_container" ]; then
  if ! docker exec "$updater_container" sh -c 'grep -q "$1" "${DOCKER_CONFIG:-/root/.docker}/config.json"' sh "$registry" >/dev/null 2>&1; then
    container_config=$(docker exec "$updater_container" sh -c 'echo "${DOCKER_CONFIG:-/root/.docker}"' 2>/dev/null || echo "?")
    die "Der Updater findet unter $container_config/config.json keine Anmeldung fuer $registry, obwohl sie auf dem Host unter $docker_config_path vorhanden ist. Meist passen in docker-compose.updater.yml die Einbindung (target:) und die Variable DOCKER_CONFIG nicht zusammen - beide muessen auf denselben Pfad zeigen. Aktuelle Datei aus dem Installationspaket der laufenden Version uebernehmen und dieses Skript erneut starten."
  fi
fi

echo "Aktiviere die Verbindung in der API..."
compose up -d --no-deps --force-recreate api
compose up -d --wait --wait-timeout 240

if [ -z "$(env_get GITHUB_RELEASE_TOKEN)" ]; then
  echo "nv-updater laeuft. Vor der Update-Pruefung GITHUB_RELEASE_TOKEN in .env setzen und dieses Skript erneut starten."
else
  echo "nv-updater ist eingerichtet. Updates koennen unter Einstellungen > Updates verwaltet werden."
fi
