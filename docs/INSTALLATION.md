# Allgemeine Produktionsinstallation

Diese Anleitung gilt fuer Linux-Server, Windows/macOS mit Docker Desktop,
Compose-faehige NAS-Systeme, Portainer und vergleichbare Container-Hosts. Die
Zielsysteme laden getestete Release-Images; Quellcode, Node.js und lokale Builds
sind fuer den Produktivbetrieb nicht erforderlich.

Eine getrennte Schritt-fuer-Schritt-Anleitung fuer Docker Compose und Portainer
steht unter
[`INSTALLATION-DOCKER-PORTAINER.md`](INSTALLATION-DOCKER-PORTAINER.md).

## Voraussetzungen

- Docker Engine oder Docker Desktop mit Linux-Containern
- Docker Compose v2 mit Unterstuetzung fuer `docker compose up --wait`
- mindestens 2 GB freier Arbeitsspeicher als Richtwert
- `linux/amd64`- oder `linux/arm64`-Host
- freier TCP-Port, standardmaessig `8080`

Die Release-Images unterstuetzen beide Architekturen. PostgreSQL-Daten liegen in
einem benannten Volume und bleiben von API-/Web-Updates getrennt.

## Neuinstallation

1. Das Installationspaket `netzwerkverwaltung-VERSION.zip` oder `.tar.gz` aus
   dem gewuenschten GitHub Release laden und entpacken. Der entpackte Ordner heisst
   ab v1.48 versionsneutral `netzwerkverwaltung` und bleibt ueber alle Updates
   derselbe.
2. Falls die GHCR-Pakete privat sind, einmalig mit einem klassischen Token
   anmelden, das nur `read:packages` besitzt. Ein eigener Konfigurationsordner
   stellt sicher, dass auch der isolierte Updater dieselbe Anmeldung lesen kann:

   ```sh
   mkdir -p .docker-auth
   echo "TOKEN" | docker --config .docker-auth login ghcr.io -u GITHUB-BENUTZER --password-stdin
   export DOCKER_CONFIG="$PWD/.docker-auth"
   ```

   PowerShell entsprechend mit
   `$env:DOCKER_CONFIG="$PWD\.docker-auth"; docker login ghcr.io`.
   Oeffentliche Pakete koennen ohne Anmeldung geladen werden.
3. Installation starten:

   Linux, macOS und NAS-Shell:

   ```sh
   sh scripts/deploy/install.sh
   ```

   Windows PowerShell:

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\deploy\Install.ps1
   ```

Das Installationsskript:

- erstellt `.env` aus der Vorlage,
- erzeugt URL-sichere Datenbank- und Anwendungsschluessel,
- validiert die Compose-Konfiguration,
- laedt die zur `APP_VERSION` passenden Images,
- startet Datenbank, API und Web,
- wartet auf die Healthchecks.

Bei einer interaktiven Installation wird anschliessend angeboten, den getrennten
Update-Dienst einzurichten. Dieser Schritt kann jederzeit nachgeholt werden.

Die erzeugte `.env` und der Ordner `backups/` gehoeren nicht in eine
Versionsverwaltung. Die Datei muss nur fuer Administratoren lesbar sein.

## Ersten Administrator anlegen

Produktiv wird kein bekannter Demo-Zugang mehr erzeugt. Nach dem ersten Start
wird der Administrator interaktiv angelegt:

```sh
sh scripts/deploy/bootstrap-admin.sh
```

oder:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\deploy\Bootstrap-Admin.ps1
```

Das Passwort wird nicht in `.env` gespeichert. Der Bootstrap funktioniert nur,
solange noch kein Benutzer existiert, und legt gleichzeitig den ersten
Mandanten an. Dadurch kann er spaeter nicht zur Rechteausweitung missbraucht
werden. Der bisherige Demo-Seed bleibt ausschliesslich fuer Entwicklung und
Demodaten verfuegbar.

## Konfiguration

Die wichtigsten Werte in `.env`:

| Variable | Bedeutung |
| --- | --- |
| `APP_VERSION` | Exakte Release-Version, z. B. `1.43.0` |
| `IMAGE_REGISTRY` | Registry, standardmaessig `ghcr.io` |
| `IMAGE_NAMESPACE` | Registry-Namespace, standardmaessig `mliszok` |
| `COMPOSE_PROJECT_NAME` | Eindeutiger Name dieser Installation |
| `POSTGRES_VOLUME_NAME` | Physischer Name des dauerhaften DB-Volumes |
| `POSTGRES_PASSWORD` | URL-sicheres Datenbankpasswort |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | Signaturschluessel der Sitzungen |
| `NV_SECRET_KEY` | Schluessel fuer gespeicherte SNMP-Zugangsdaten |
| `WEB_BIND_ADDRESS` / `WEB_PORT` | Bind-Adresse und Port des Webdienstes |
| `AUDIT_RETENTION_DAYS` | Aufbewahrungszeit des Auditlogs in Tagen (ganze Zahl >= 0, `0` = unbegrenzt) |
| `JWT_ACCESS_TTL` / `JWT_REFRESH_TTL` | Token-Laufzeiten als Zahl + Pflicht-Einheit (`ms\|s\|m\|h\|d\|w`), z. B. `15m` / `7d` |
| `API_PORT` | Interner Port der API (Standard `3000`, ganze Zahl 1-65535); normalerweise nicht aendern |
| `SEED_ALLOW_PRODUCTION` / `SEED_ADMIN_PASSWORD` / `SEED_ADMIN_EMAIL` | Nur fuer den Demo-Seed (`RUN_SEED=true`): produktiv gesperrt, ausser `SEED_ALLOW_PRODUCTION=true` **und** starkes `SEED_ADMIN_PASSWORD` (min. 12 Zeichen); Erstinstallation stattdessen per Bootstrap-Admin |
| `UPDATER_ENABLED` | Aktiviert die Verbindung der API zum getrennten nv-updater |
| `UPDATER_APP_NETWORK_NAME` | Externes Netzwerk der Hauptanwendung; wird automatisch ermittelt |
| `UPDATER_HOST_UID` / `UPDATER_HOST_GID` | Besitzer der Installation; wird auf Linux/NAS automatisch ermittelt |
| `UPDATER_DOCKER_SOCKET_GID` | Gruppe des Docker-Sockets; wird auf Linux/NAS automatisch ermittelt |
| `GITHUB_RELEASE_TOKEN` | Fine-grained PAT fuer private Releases, nur `Contents: Read` |

Fuer mehrere Instanzen auf einem Host muessen mindestens
`COMPOSE_PROJECT_NAME`, `POSTGRES_VOLUME_NAME` und `WEB_PORT` eindeutig sein.
Feste Containernamen werden absichtlich nicht verwendet.

Die API prueft die Konfiguration beim Start und bricht mit einer sammelnden
Fehlermeldung ab (sichtbar in `docker compose logs api`), wenn Pflicht-Secrets
fehlen, produktiv Platzhalter/zu kurze/identische Secrets stehen, `WEB_ORIGIN`
produktiv `*` ist, `API_PORT` keine ganze Zahl 1-65535 ist, eine JWT-TTL ohne
Einheit angegeben wurde (`900` statt `900s`) oder `AUDIT_RETENTION_DAYS` keine
ganze Zahl >= 0 ist.

Die vollstaendig aufgeloeste Konfiguration kann ohne Start geprueft werden:

```sh
docker compose --env-file .env -f docker-compose.prod.yml config
```

## Backup

Vor jedem Update wird automatisch ein PostgreSQL-Custom-Format-Dump erstellt.
Ein manuelles Backup ist jederzeit moeglich:

```sh
sh scripts/deploy/backup.sh
```

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\deploy\Backup.ps1
```

Die Dumps landen standardmaessig unter `backups/`. Sie enthalten alle Mandanten,
Benutzer und Auditdaten und muessen entsprechend geschuetzt werden. Backups
sollten regelmaessig auf einen getrennten Datentraeger kopiert und durch
Restore-Tests geprueft werden.

Mit Node und Docker kann eine Sicherung ohne Eingriff in die laufende
Datenbank in einem isolierten Testcontainer geprueft werden:

```sh
node scripts/deploy/verify-restore.mjs --dump backups/DATEI.dump --report restore-report.json
```

Anleitung und Pruefplan: `docs/BETRIEBSPRUEFUNG.md` und `BACKUP.md` im
Installationspaket. Ein erfolgreicher Datei-Restore ersetzt nicht den
anschliessenden Anwendungs- und Konfigurationstest auf dem NAS.

## Update

### Update ueber die Weboberflaeche

Einmalig auf dem Docker-Host einrichten:

```sh
sh scripts/deploy/install-updater.sh
```

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\deploy\Install-Updater.ps1
```

Bei einem privaten Repository fragt das Skript nach einem separaten Fine-grained
Personal Access Token. Es wird auf genau dieses Repository beschraenkt und
benoetigt ausschliesslich `Contents: Read`. Das ist nicht dasselbe Token wie die
GHCR-Anmeldung: Private Container-Images werden von Docker weiterhin ueber
`docker login ghcr.io` und einen klassischen Token mit `read:packages` geladen.

Danach koennen Administratoren unter **Einstellungen > Updates** nach einem
Release suchen und ihn installieren. Ein verfuegbares Update erscheint auch in
der oberen Leiste. Vor dem Start wird das aktuelle Administratorpasswort erneut
abgefragt. Der Ablauf prueft das geschuetzte Image-Digest-Manifest, laedt nur die
freigegebenen Images, erstellt ein Datenbankbackup und versucht bei einem Fehler
ein Rollback.
Nach einem erfolgreichen Anwendungsupdate ersetzt ein unabhaengiger Einmal-
Container zuletzt auch `nv-updater` selbst; der laufende Agent beendet sich
nicht mitten im eigentlichen Update.

`nv-updater` laeuft als separates Compose-Projekt ohne Host-Port. Nur dieser
Dienst erhaelt Zugriff auf `/var/run/docker.sock`; API und Web erhalten ihn nie.
Docker-Socket-Zugriff entspricht weitreichenden Host-Rechten. Daher duerfen
Updater-Secret, `.env`, Docker-Anmeldedaten und Release-Token nur fuer Host-
Administratoren lesbar sein. Wo dieser Zugriff nicht akzeptiert oder technisch
nicht moeglich ist, bleibt der manuelle Ablauf die unterstuetzte Alternative.
Bei Rootless-Docker kann der abweichende Unix-Socket ueber
`DOCKER_SOCKET_PATH` gesetzt werden.

Fuer private Repositories ohne GitHub Enterprise Cloud bleibt
`VERIFY_ATTESTATIONS=false`; die Digest-Pruefung ist immer aktiv. Sobald das
Repository oeffentlich ist, `VERIFY_ATTESTATIONS=true` setzen und das Updater-
Installationsskript erneut ausfuehren. Oeffentliche Releases werden zusaetzlich
mit GitHub Build Provenance attestiert.

### Manuelles Update

Fuer ein Update wird nur die Zielversion angegeben:

```sh
sh scripts/deploy/update.sh 1.44.0
```

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\deploy\Update.ps1 1.44.0
```

Der Ablauf erstellt ein Backup, erneuert die Deployment-Dateien, setzt
`APP_VERSION`, laedt nur API und Web und wartet nach dem Austausch auf alle
Healthchecks. PostgreSQL und sein Volume werden nicht geloescht. Alte Images
bleiben zunaechst als Rueckfalloption erhalten; eine Bereinigung sollte erst
nach erfolgreicher Betriebsphase erfolgen.

#### Deployment-Dateien beim manuellen Update

Das Skript erneuert neben den Containern auch die Dateien der Installation
selbst, damit kein Mischstand aus neuen Images und alten Compose-Dateien
entsteht. Erneuert werden:

- `docker-compose.prod.yml`
- `docker-compose.cs.yml`
- `docker-compose.updater.yml`
- `.env.production.example`
- `INSTALLATION.md`
- `release-notes.json`
- alle Dateien unter `scripts/deploy/`

Die Dateien stammen aus dem Updater-Image der Zielversion - derselben Quelle,
die auch der Dienst nv-updater verwendet. Das Paket wird vor dem Kopieren
vollstaendig gegen die mitgelieferte `SHA256SUMS` geprueft; schlaegt die
Pruefung fehl, bricht das Update ab, ohne eine Datei zu veraendern.

Die eigene `.env` wird nie ersetzt. Das Skript aendert dort ausschliesslich die
Zeile `APP_VERSION`; `.env.production.example` ist nur die Vorlage.

Der vorherige Stand wird vor dem Austausch nach
`.update-rollback/<zeitstempel>/vorher/` gesichert. Scheitert das Update,
spielt das Skript die gesicherten Dateien zurueck, bevor es den
Container-Rollback versucht. Die Sicherungen bleiben liegen und koennen nach
einer erfolgreichen Betriebsphase entfernt werden.

Die Skripte unter `scripts/deploy/` werden bewusst erst nach dem bestandenen
Healthcheck ersetzt: bis dahin wird der Rollback-Pfad des gerade laufenden
Skripts noch gebraucht.

Wer `docker-compose.prod.yml` oder eine der anderen Dateien bewusst angepasst
hat, kann das Erneuern abschalten:

```sh
NV_SKIP_DEPLOY_FILES=1 sh scripts/deploy/update.sh 1.44.0
```

```powershell
$env:NV_SKIP_DEPLOY_FILES = '1'; powershell -ExecutionPolicy Bypass -File .\scripts\deploy\Update.ps1 1.44.0
```

Dann bleiben alle Deployment-Dateien unveraendert, und Anpassungen an der
Compose-Datei muessen nach jedem Release von Hand nachgezogen werden.

### Update-Dienst meldet "unauthorized", obwohl der Login funktioniert hat

Der Updater laeuft bewusst ohne jede Linux-Capability (`cap_drop: ALL`). Ihm
fehlt damit `CAP_DAC_OVERRIDE`, und er darf Dateirechte nicht uebergehen -
auch nicht als root. Die Datei `.docker-auth/config.json` kann er deshalb nur
lesen, wenn sie **ihm** gehoert. Gehoert sie einem anderen Benutzer (typisch:
`docker login` wurde unter einem anderen Konto ausgefuehrt), schlaegt jeder
Image-Download im Container mit `unauthorized` fehl, obwohl derselbe Befehl auf
dem Host funktioniert.

Pruefen, was der Container sieht:

```sh
cid=$(docker ps -q --filter name=updater | head -1)
docker exec "$cid" cat /docker-config/config.json
```

Zeigt `ls` dort "No such file or directory", ist die Anmeldung gar nicht
eingebunden. Dann stimmen in `docker-compose.updater.yml` die Einbindung
(`target:`) und die Variable `DOCKER_CONFIG` nicht ueberein - beide muessen
auf denselben Pfad zeigen. Das passiert mit einer von Hand geaenderten Datei
oder auf Staenden, deren `update.sh` nur die Container ausgetauscht hat. Ein
erneutes `update.sh` zieht die Datei inzwischen selbst nach (siehe oben); ohne
Versionswechsel laesst sie sich auch direkt aus dem Updater-Image der
laufenden Version holen:

```sh
docker --config .docker-auth pull ghcr.io/mliszok/netzwerkverwaltung-updater:<version>
tmp=$(docker create ghcr.io/mliszok/netzwerkverwaltung-updater:<version>)
docker cp "$tmp:/opt/netzwerkverwaltung/release/." ./release-neu
docker rm -f "$tmp"
cp release-neu/docker-compose.updater.yml .
cp release-neu/scripts/deploy/. scripts/deploy/ -r
sh scripts/deploy/install-updater.sh
```

Ab v1.48.3 prueft `install-updater.sh` das selbst und bricht mit dieser
Erklaerung ab, statt eine scheinbar erfolgreiche Einrichtung zu melden.

`Permission denied` bestaetigt den Fall. `install-updater.sh` korrigiert den
Besitzer ab v1.48 selbst und bricht mit einer Anleitung ab, wenn ihm dafuer die
Rechte fehlen. Auf aelteren Staenden hilft ein Update ueber die Kommandozeile
(siehe oben), weil es ganz ohne den Updater-Container auskommt.

### Update meldet "Permission denied" bei scripts/deploy

Bis v1.50.0 kopierte der Update-Dienst die Installationsskripte direkt ueber
die vorhandenen. Die Skripte werden aber bewusst schreibgeschuetzt
ausgeliefert (Modus 0555), und der Dienst laeuft mit `cap_drop: ALL` – er darf
das fehlende Schreibbit auch als Eigentuemer nicht uebergehen. Das erste
Update ueber die Oberflaeche lief deshalb durch, jedes weitere brach ab mit:

```
[Errno 13] Permission denied: '/installation/scripts/deploy/update.sh'
```

Ab v1.50.1 schreibt der Dienst unter einem Zwischennamen und benennt um; das
gelingt auch bei schreibgeschuetzten Dateien. Wer noch auf einem aelteren Stand
steckt, macht die Skripte einmalig beschreibbar und aktualisiert dann normal:

```sh
cd /pfad/zur/installation
chmod u+w scripts/deploy/*.sh
```

## Rollback

Ein kontrollierter Container-Rollback auf eine vorhandene Version:

```sh
sh scripts/deploy/rollback.sh 1.42.0
```

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\deploy\Rollback.ps1 1.42.0
```

Ein Image-Rollback macht bereits ausgefuehrte Datenbankmigrationen nicht
automatisch rueckgaengig. Bei inkompatiblen Schemaaenderungen muss der vor dem
Update erzeugte Dump nach dem dokumentierten Restore-Verfahren eingespielt
werden. Deshalb werden Releases mit Migrationen gesondert gekennzeichnet.

### Upgrade-Hinweis: Gerätetypen ab 1.60.0

Version 1.60.0 enthält vier Migrationen für Gerätetypen, Geräteprofile,
Anschlüsse und Verbindungen sowie zusätzliche Inventarfelder und den
Endgerätestatus Reserve. Die API wendet sie beim regulären Update an.
Vorhandene Inventarobjekte bleiben erhalten; Profile und Standardvorlagen
werden beim ersten Zugriff mandantenweise ergänzt. Sicherungsformat 2
erfordert Anwendung 1.60.0 oder neuer. Vor dem Update eine Systemsicherung
erstellen; ein Image-Rollback entfernt diese Schemaänderungen nicht.

### Upgrade-Hinweis: Migration `20260917100000_indexes_and_unique_constraints`

Diese Migration legt Indizes an und erzwingt drei Eindeutigkeiten künftig auf
Datenbankebene, die bisher nur in der Anwendung geprüft wurden: Switch-Hostname
je Mandant, Dosen-Bezeichnung je Raum und Subnetz-CIDR je Mandant. Sie läuft
automatisch beim ersten Start des neuen API-Images (`prisma migrate deploy`).

- **Hostname- und Dosen-Duplikate** werden automatisch bereinigt: der älteste
  Datensatz bleibt unverändert, alle weiteren erhalten das Suffix `-<id>`
  (z. B. `sw-core` → `sw-core-17`). Jede Umbenennung wird als `NOTICE` im
  Migrationslog ausgegeben (`docker compose logs api`). Bitte anschließend fachlich prüfen.
- **Doppelte Subnetz-CIDRs blockieren die Migration** – sie lassen sich nicht
  automatisch zusammenführen (unterschiedliche Namen/Gateways/VLANs möglich).
  Der API-Container startet dann nicht. Deshalb **vor dem Update** prüfen
  (Prüf-SQL aus dem Migrationskopf):

  ```sql
  SELECT "tenantId", cidr, count(*) FROM "Subnet" GROUP BY 1,2 HAVING count(*) > 1;
  ```

  z. B. `docker compose exec db psql -U netadmin -d netzwerkverwaltung -c "<SQL>"`. Liefert die Abfrage keine Zeile, läuft die Migration
  durch; andernfalls die betroffenen Subnetze in der Oberfläche (IPAM)
  zusammenführen oder löschen und erst dann updaten.
- Wie vor jedem Update: vollständiges Datenbank-Backup (`pg_dump`, siehe
  `BACKUP.md`) erstellen.

## HTTPS und Reverse Proxy

Der Web-Container spricht intern HTTP und liefert API und SPA unter derselben
Origin aus. Fuer allgemeine Installationen sollte TLS am vorhandenen Reverse
Proxy oder Load Balancer terminiert werden, beispielsweise nginx, Caddy,
Traefik, QNAP Reverse Proxy oder einem Cloud-Ingress. Der Proxy leitet auf
`WEB_PORT` weiter und muss `X-Forwarded-Proto` korrekt setzen.

Die Anwendung darf nicht direkt aus dem Internet erreichbar sein, bevor TLS,
Zugriffsschutz, Backup und Patchprozess eingerichtet wurden.

## Bestehende Installation migrieren

Vor der Umstellung von einem lokalen Quellcode-Build auf Release-Images:

1. Vollstaendiges Datenbankbackup erzeugen.
2. Den realen Namen des derzeit eingehangenen Datenvolumes ermitteln:

   ```sh
   docker inspect nv-db --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}'
   ```

3. Genau diesen Namen als `POSTGRES_VOLUME_NAME` in die neue `.env` uebernehmen.
   Der vorgeschlagene Standard `netzwerkverwaltung_nv-pgdata` entspricht einer
   bisherigen Compose-Anwendung mit dem Namen `netzwerkverwaltung`; abweichende
   Anwendungsnamen erzeugen andere Volumenamen.
4. Bestehende Datenbank-, JWT- und `NV_SECRET_KEY`-Werte unveraendert uebernehmen.
5. Alte Anwendung stoppen, aber niemals mit `down -v` oder einer GUI-Option zum
   Loeschen der Volumes entfernen.
6. Neue Konfiguration mit `docker compose config` kontrollieren.
7. Release-Images laden und Stack starten.
8. Login, Versionsanzeige, Healthcheck und eine Datenstichprobe pruefen.

Bei einer bestehenden Installation darf der Bootstrap-Admin nicht ausgefuehrt
werden. Beim PowerShell-Installer deshalb `-SkipAdmin` angeben; beim Shell-
Installer die Rueckfrage verneinen. Vor dem ersten produktiven Migrationsversuch
wird ein Test mit einer Kopie des Datenbank-Dumps empfohlen.

## Installationsordner umbenennen oder verschieben

Aeltere Pakete wurden in einen Ordner mit Versionsnummer entpackt (z. B.
`netzwerkverwaltung-1.43.0`). Der Ordner laesst sich gefahrlos umbenennen: Die
Daten liegen im Docker-Volume (`POSTGRES_VOLUME_NAME`), und der Projektname
steht fest in der `.env` (`COMPOSE_PROJECT_NAME`) – beides haengt nicht am
Ordnernamen. Nur der Updater kennt den absoluten Pfad und muss neu eingerichtet
werden:

```sh
cd /pfad/zu/netzwerkverwaltung-1.43.0
docker compose --env-file .env -p "$(sed -n 's/^COMPOSE_PROJECT_NAME=//p' .env)-updater"   -f docker-compose.updater.yml down
cd ..
mv netzwerkverwaltung-1.43.0 netzwerkverwaltung
cd netzwerkverwaltung
sh scripts/deploy/install-updater.sh
```

`install-updater.sh` schreibt `INSTALLATION_PATH` und
`UPDATER_DOCKER_CONFIG_PATH` mit dem neuen Pfad in die `.env` und erstellt den
Updater-Container neu. API, Web und Datenbank laufen dabei ungestoert weiter.
Wer HTTPS mit eigenen Zertifikatsdateien aus dem Installationsordner nutzt,
startet zusaetzlich die Anwendung neu (`docker compose --env-file .env -f
docker-compose.prod.yml up -d`), damit der Web-Container den neuen Pfad
einbindet.

## QNAP Container Station und andere GUIs

`docker-compose.cs.yml` bleibt eine GUI-kompatible Variante ohne `.env`-
Interpolation. Sie verwendet dieselben Release-Images und benoetigt keinen
hochgeladenen Quellordner mehr. Bei einem Update werden nur die beiden Image-Tags
geaendert und die Anwendung aktualisiert; das PostgreSQL-Volume bleibt erhalten.

Das Web-Update benoetigt die Shell-/Compose-Installation mit
`docker-compose.prod.yml` und `docker-compose.updater.yml`. Eine ausschliesslich
in der Container-Station-GUI verwaltete `docker-compose.cs.yml`-Installation
wird weiterhin manuell aktualisiert.

Vor der ersten Umstellung muss auch dort der reale Volume-Name kontrolliert
werden. Private GHCR-Pakete erfordern eine einmalige Registry-Anmeldung in der
jeweiligen Containerverwaltung. Portainer und andere Compose-GUIs koennen direkt
die allgemeine `docker-compose.prod.yml` mit den Werten aus `.env` verwenden,
sofern ihre Compose-Interpolation dies unterstuetzt.

## Releaseprozess

Ein Git-Tag wie `v1.43.0` startet den Release-Workflow. Er vergleicht Tag und
Paketversion, fuehrt Migrationen, E2E-Tests und Produktions-Build aus und
veroeffentlicht anschliessend API-, Web- und Updater-Images fuer `linux/amd64`
und `linux/arm64`. Release-Notiz und Image-Digests sind verpflichtend. Erst
danach wird das plattformneutrale Installationspaket am GitHub Release hinterlegt.
