# syntax=docker/dockerfile:1

# Bewusst auf der 27er-Reihe festgehalten, NICHT versehentlich veraltet.
#
# Die 29er-Reihe nutzt beim Entpacken (docker cp) den erst mit Linux 6.6
# eingefuehrten Systemaufruf fchmodat2. Auf NAS-Systemen mit aelterem Kernel -
# etwa QNAP - scheitert das Ausrollen dann mit
#   "fchmodat2 .env.production.example: bad address".
# Die CLI ist hier reiner Client des Host-Daemons und nicht von aussen
# erreichbar; der Sicherheitsgewinn einer neueren Reihe ist gering, der
# Kompatibilitaetsverlust dagegen konkret. Vor einem Upgrade auf einem alten
# Kernel gegenpruefen.
FROM docker:27.5-cli

# Sicherheitskorrekturen innerhalb der bestehenden Alpine-Reihe einspielen,
# ohne die auf alten NAS-Kerneln geprüfte Docker-CLI auszutauschen.
RUN apk upgrade --no-cache \
 && apk add --no-cache python3 py3-cryptography github-cli

WORKDIR /opt/netzwerkverwaltung
COPY apps/updater/server.py /usr/local/bin/nv-updater
COPY docker-compose.prod.yml docker-compose.cs.yml docker-compose.updater.yml .env.production.example ./release/
COPY docs/INSTALLATION.md ./release/INSTALLATION.md
COPY apps/web/src/release-notes.json ./release/release-notes.json
COPY scripts/deploy ./release/scripts/deploy
RUN chmod 0555 /usr/local/bin/nv-updater \
 && find ./release/scripts/deploy -type f -name '*.sh' -exec chmod 0555 {} \; \
 && cd ./release \
 && find . -type f ! -name SHA256SUMS -print | LC_ALL=C sort | while read -r file; do sha256sum "$file"; done > SHA256SUMS

EXPOSE 8080
ENTRYPOINT ["python3", "/usr/local/bin/nv-updater"]
