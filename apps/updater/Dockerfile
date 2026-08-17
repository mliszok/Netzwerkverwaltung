# syntax=docker/dockerfile:1

FROM docker:27.5-cli

RUN apk add --no-cache python3 github-cli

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
