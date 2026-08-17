#!/bin/sh
set -eu

. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/common.sh"

require_docker
require_installation

printf 'Admin-E-Mail: '
IFS= read -r INITIAL_ADMIN_EMAIL
printf 'Anzeigename [Administrator]: '
IFS= read -r INITIAL_ADMIN_NAME
INITIAL_ADMIN_NAME=${INITIAL_ADMIN_NAME:-Administrator}
printf 'Name des ersten Mandanten [Standard-Mandant]: '
IFS= read -r INITIAL_TENANT_NAME
INITIAL_TENANT_NAME=${INITIAL_TENANT_NAME:-Standard-Mandant}

printf 'Admin-Passwort (mindestens 12 Zeichen): '
trap 'stty echo 2>/dev/null || true' EXIT HUP INT TERM
stty -echo
IFS= read -r INITIAL_ADMIN_PASSWORD
stty echo
printf '\nPasswort wiederholen: '
stty -echo
IFS= read -r password_repeat
stty echo
trap - EXIT HUP INT TERM
printf '\n'

[ "$INITIAL_ADMIN_PASSWORD" = "$password_repeat" ] || die "Passwoerter stimmen nicht ueberein."

export INITIAL_ADMIN_EMAIL INITIAL_ADMIN_NAME INITIAL_ADMIN_PASSWORD INITIAL_TENANT_NAME
compose run --rm -T \
  -e INITIAL_ADMIN_EMAIL \
  -e INITIAL_ADMIN_NAME \
  -e INITIAL_ADMIN_PASSWORD \
  -e INITIAL_TENANT_NAME \
  api bootstrap-admin
unset INITIAL_ADMIN_PASSWORD password_repeat

echo "Administrator wurde angelegt."
