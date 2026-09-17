# Installation mit Docker oder Portainer

Diese Anleitung beschreibt die produktive Neuinstallation der
**Netzwerkverwaltung** mit fertigen Release-Images. Es sind weder Node.js noch
ein lokaler Build des Quellcodes erforderlich.

Es gibt zwei unterstützte Wege:

- **Docker Compose über die Kommandozeile** – empfohlen, weil Installation,
  Backup, Update und Rollback durch die mitgelieferten Skripte unterstützt
  werden.
- **Portainer Stack auf Docker Standalone** – geeignet, wenn Container über
  eine Weboberfläche verwaltet werden. Updates und Voll-Backups bleiben dort
  bewusst manuelle Administrationsschritte.

> Die Anleitung gilt für eine **Neuinstallation**. Vor der Übernahme einer
> bestehenden Datenbank unbedingt den Abschnitt
> [Bestehende Installation übernehmen](#bestehende-installation-übernehmen)
> beachten. Niemals ein vorhandenes PostgreSQL-Volume löschen.

## 1. Voraussetzungen

- Docker Engine oder Docker Desktop mit Linux-Containern
- für den CLI-Weg: Docker Compose v2 (`docker compose`)
- für den GUI-Weg: eine vorhandene Portainer-Installation mit einem
  **Docker-Standalone-Environment**
- Host mit `linux/amd64` oder `linux/arm64`
- mindestens 2 GB freier Arbeitsspeicher als Richtwert
- ein freier TCP-Port, standardmäßig `8080`
- das Installationspaket `netzwerkverwaltung-VERSION.zip` oder `.tar.gz` aus
  dem gewünschten Release

Die Anwendung besteht aus drei Diensten:

| Dienst | Aufgabe | Von außen erreichbar |
| --- | --- | --- |
| `db` | PostgreSQL-Datenbank | nein |
| `api` | REST-API und Datenbankmigrationen | nein |
| `web` | Weboberfläche und Reverse Proxy zur API | Port `8080` bzw. `WEB_PORT` |

Die Datenbank liegt dauerhaft im benannten Docker-Volume
`netzwerkverwaltung_nv-pgdata`. Ein Austausch der API- oder Web-Container
löscht keine Daten.

## 2. Variante A: Installation mit Docker Compose

### 2.1 Installationspaket vorbereiten

Das Release-Paket in einen dauerhaften Ordner entpacken und in diesen Ordner
wechseln. Beispiele:

```sh
mkdir -p /opt/netzwerkverwaltung
cd /opt/netzwerkverwaltung
# Release-Paket hierher kopieren und entpacken
```

Unter Windows kann beispielsweise
`C:\ProgramData\Netzwerkverwaltung` verwendet werden. Der Ordner muss die
Dateien `docker-compose.prod.yml`, `.env.production.example` und
`scripts/deploy/` enthalten.

Falls die Images in GHCR nicht öffentlich sind, Docker einmalig anmelden. Das
Token benötigt nur Leserechte für Pakete:

```sh
mkdir -p .docker-auth
docker --config .docker-auth login ghcr.io -u GITHUB-BENUTZER
export DOCKER_CONFIG="$PWD/.docker-auth"
```

In PowerShell:

```powershell
New-Item -ItemType Directory -Force .docker-auth | Out-Null
$env:DOCKER_CONFIG = "$PWD\.docker-auth"
docker login ghcr.io -u GITHUB-BENUTZER
```

### 2.2 Automatisch installieren

Linux, macOS oder NAS-Shell:

```sh
sh scripts/deploy/install.sh
```

Windows PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\deploy\Install.ps1
```

Der Installer erledigt Folgendes:

1. `.env` aus der Produktionsvorlage erzeugen,
2. sichere Datenbank-, JWT- und Verschlüsselungsschlüssel generieren,
3. die Compose-Konfiguration prüfen,
4. die zur `APP_VERSION` passenden Images laden,
5. Datenbank, API und Web starten und auf deren Healthchecks warten.

Die erzeugte `.env` enthält Geheimnisse. Sie darf nicht eingecheckt oder
unverschlüsselt weitergegeben werden.

### 2.3 Ersten Administrator anlegen

Produktiv wird kein Demo-Benutzer angelegt. Nach dem ersten Start aus demselben
Installationsordner ausführen:

```sh
sh scripts/deploy/bootstrap-admin.sh
```

oder unter Windows:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\deploy\Bootstrap-Admin.ps1
```

Das Skript fragt E-Mail, Anzeigename, Mandant und Passwort interaktiv ab. Das
Passwort muss mindestens 12 Zeichen lang und darf nicht trivial sein. Der
Bootstrap funktioniert aus Sicherheitsgründen nur, solange noch kein Benutzer
existiert.

### 2.4 Installation prüfen

```sh
docker compose --env-file .env -f docker-compose.prod.yml ps
```

Alle drei Dienste sollten `running` bzw. `healthy` melden. Anschließend im
Browser öffnen:

```text
http://HOSTNAME-ODER-IP:8080
```

Bei einem abweichenden `WEB_PORT` entsprechend diesen Port verwenden. Nach der
Anmeldung die Versionsnummer unten links und stichprobenartig einen Mandanten
prüfen.

### 2.5 Wichtige Befehle

```sh
# Protokolle anzeigen
docker compose --env-file .env -f docker-compose.prod.yml logs --tail=200

# Dienste neu starten
docker compose --env-file .env -f docker-compose.prod.yml restart

# Dienste stoppen, Datenvolume aber behalten
docker compose --env-file .env -f docker-compose.prod.yml down

# Manuelles Voll-Backup
sh scripts/deploy/backup.sh

# Update auf eine freigegebene Version
sh scripts/deploy/update.sh 1.44.0
```

Unter Windows stehen dafür `Backup.ps1`, `Update.ps1` und `Rollback.ps1` im
Ordner `scripts/deploy/` bereit.

> `docker compose down -v` darf nicht verwendet werden: `-v` löscht das
> Datenbankvolume und damit die Anwendungsdaten.

## 3. Variante B: Installation als Portainer Stack

Diese Variante setzt eine bereits eingerichtete Portainer-Instanz voraus. Die
Menünamen können je nach Portainer-Version geringfügig abweichen.

### 3.1 Optional: private GHCR-Registry hinterlegen

Sind die Images öffentlich, kann dieser Schritt entfallen. Für private Images
unter **Registries → Add registry → Custom registry** eintragen:

| Feld | Wert |
| --- | --- |
| Name | `ghcr` |
| Registry URL | `ghcr.io` |
| Authentication | aktiviert |
| Username | GitHub-Benutzername |
| Password/Token | klassisches GitHub-Token mit `read:packages` |

Der Registry-Zugriff muss dem Docker-Environment zugeordnet sein. Falls die
verwendete Portainer-Ausgabe bei Stacks keine Registry-Auswahl anbietet, die
beiden Images vor dem Deployment unter **Images** mit exakt dem gewünschten
Tag laden:

```text
ghcr.io/mliszok/netzwerkverwaltung-api:1.43.1
ghcr.io/mliszok/netzwerkverwaltung-web:1.43.1
```

### 3.2 Stack anlegen

1. Das gewünschte Docker-Standalone-Environment öffnen.
2. **Stacks → Add stack** wählen.
3. Als Namen beispielsweise `netzwerkverwaltung` eintragen.
4. **Web editor** wählen und den vollständigen Inhalt von
   `docker-compose.prod.yml` aus dem Release-Paket einfügen. Alternativ kann
   die Datei über **Upload** geladen werden.
5. Unter **Environment variables** die Variablen aus der folgenden Tabelle
   eintragen. Portainer kann sie einzeln übernehmen oder über
   **Load variables from .env file** aus `.env.production.example` laden.

Mindestens diese Werte bewusst setzen:

| Variable | Beispiel/Hinweis |
| --- | --- |
| `APP_VERSION` | `1.43.1`; muss einem vorhandenen Release-Tag entsprechen |
| `IMAGE_REGISTRY` | `ghcr.io` |
| `IMAGE_NAMESPACE` | `mliszok` |
| `COMPOSE_PROJECT_NAME` | `netzwerkverwaltung`; auf dem Host eindeutig |
| `POSTGRES_VOLUME_NAME` | `netzwerkverwaltung_nv-pgdata`; später nicht ändern |
| `POSTGRES_USER` | `netadmin` |
| `POSTGRES_PASSWORD` | zufälliger, URL-sicherer Wert, empfohlen: 64 Hex-Zeichen |
| `POSTGRES_DB` | `netzwerkverwaltung` |
| `JWT_ACCESS_SECRET` | eigener kryptografischer Zufallswert, mindestens 64 Zeichen |
| `JWT_REFRESH_SECRET` | anderer kryptografischer Zufallswert, mindestens 64 Zeichen |
| `NV_SECRET_KEY` | dritter, unabhängiger Zufallswert, mindestens 64 Zeichen |
| `WEB_BIND_ADDRESS` | `0.0.0.0` oder eine konkrete Host-IP |
| `WEB_PORT` | `8080` oder ein anderer freier Host-Port |
| `ALLOW_SELF_REGISTRATION` | `false` |
| `AUDIT_RETENTION_DAYS` | beispielsweise `365` (ganze Zahl ≥ 0, `0` = unbegrenzt) |
| `JWT_ACCESS_TTL` / `JWT_REFRESH_TTL` | `15m` / `7d` – Zahl **mit** Einheit (`ms\|s\|m\|h\|d\|w`); ohne Einheit startet die API nicht |

Nicht setzen (nur Demo-Seed, produktiv gesperrt): `SEED_ALLOW_PRODUCTION`,
`SEED_ADMIN_PASSWORD`, `SEED_ADMIN_EMAIL`. `RUN_SEED=true` wird unter
`NODE_ENV=production` ignoriert, solange nicht `SEED_ALLOW_PRODUCTION=true` und
ein starkes `SEED_ADMIN_PASSWORD` (min. 12 Zeichen) gesetzt sind. Der erste
Administrator wird stattdessen wie in Abschnitt 2.3/3.3 angelegt.

Die API prüft diese Werte beim Start: ungültiger `API_PORT` (nicht 1–65535),
TTLs ohne Einheit, negative/nicht ganzzahlige `AUDIT_RETENTION_DAYS`, fehlende
oder Platzhalter-Secrets führen zu einem Abbruch mit klarer Fehlermeldung im
Container-Log des API-Dienstes.

Zufallswerte können auf einer vertrauenswürdigen Maschine erzeugt werden:

```sh
openssl rand -hex 48
```

Für jeden Schlüssel einen neuen Wert erzeugen. Das Datenbankpasswort sollte
nur die Zeichen `0-9` und `a-f` enthalten, damit es ohne URL-Encoding in der
`DATABASE_URL` verwendet werden kann.

6. **Deploy the stack** anklicken.
7. Unter **Containers** warten, bis Datenbank, API und Web `healthy` melden.

Portainer ersetzt die `${VARIABLE}`-Ausdrücke in der Compose-Datei mit den
Stack-Variablen. Es ist nicht erforderlich, `stack.env` als `env_file` in die
Compose-Datei einzutragen.

### 3.3 Ersten Administrator über Portainer anlegen

Das Passwort sollte nicht dauerhaft als Stack-Variable gespeichert werden.
Stattdessen:

1. **Containers** öffnen und den API-Container des Stacks auswählen.
2. **Console** öffnen, `/bin/sh` wählen und verbinden.
3. Folgende Befehle ausführen; die Beispielwerte vorher anpassen:

```sh
cd /app/apps/api
export INITIAL_ADMIN_EMAIL="admin@example.org"
export INITIAL_ADMIN_NAME="Administrator"
export INITIAL_TENANT_NAME="Standard-Mandant"
printf "Admin-Passwort: "
read -r -s INITIAL_ADMIN_PASSWORD
printf "\n"
export INITIAL_ADMIN_PASSWORD
node dist/src/bootstrap-admin.js
unset INITIAL_ADMIN_PASSWORD INITIAL_ADMIN_EMAIL INITIAL_ADMIN_NAME INITIAL_TENANT_NAME
```

Bei Erfolg erscheint `Initialer Administrator ... wurde angelegt.`. Danach die
Konsole schließen und die Weboberfläche unter
`http://HOSTNAME-ODER-IP:WEB_PORT` öffnen.

Der Vorgang darf nicht durch dauerhaftes Eintragen von
`INITIAL_ADMIN_PASSWORD` in den Stack ersetzt werden: Portainer speichert
Stack-Variablen, und das Passwort wäre dort weiterhin einsehbar.

### 3.4 Portainer-Installation aktualisieren

1. Vorher ein vollständiges PostgreSQL-Backup erstellen; siehe
   [BACKUP.md](../BACKUP.md).
2. Den Stack öffnen und **Editor** wählen.
3. `APP_VERSION` auf die freigegebene Zielversion setzen.
4. Den Stack aktualisieren und, falls angeboten, **Re-pull image** aktivieren.
5. Warten, bis alle drei Container wieder `healthy` sind.
6. Anmeldung, Versionsanzeige und eine Datenstichprobe prüfen.

Die Datenbankmigrationen werden beim Start des API-Containers automatisch
ausgeführt. Das PostgreSQL-Volume darf beim Aktualisieren oder erneuten
Deployment nicht entfernt werden.

Der Web-Updater unter **Einstellungen → Updates** setzt die separate
CLI-/Compose-Installation von `nv-updater` und Zugriff auf den Docker-Socket
voraus. Bei einer ausschließlich über Portainer verwalteten Installation ist
das oben beschriebene manuelle Stack-Update der vorgesehene Weg.

### 3.5 Backup bei Portainer-Betrieb

Portainer allein ersetzt kein Datenbankbackup. Für ein vollständiges Backup mit
Benutzern und Auditlog muss auf dem Docker-Host das Release-Paket mit derselben
Compose-Konfiguration verfügbar sein; dort kann ausgeführt werden:

```sh
sh scripts/deploy/backup.sh /PFAD/ZUM/BACKUP-ORDNER
```

Ohne Shellzugriff kann in der Anwendung unter **Einstellungen → Sicherung**
je Mandant ein JSON-Backup exportiert werden. Dieses enthält jedoch bewusst
keine Benutzer, Passwörter und Auditdaten und ist daher kein Ersatz für den
vollständigen PostgreSQL-Dump.

## 4. HTTPS und produktive Freigabe

Der Web-Container stellt standardmäßig HTTP bereit. Für den Produktivbetrieb
sollte davor ein Reverse Proxy mit einem vertrauenswürdigen TLS-Zertifikat
stehen, beispielsweise nginx, Caddy, Traefik oder der Reverse Proxy eines NAS.
Der Proxy leitet auf `WEB_PORT` weiter und setzt `X-Forwarded-Proto` korrekt.

Vor einer Freigabe – insbesondere ins Internet – mindestens prüfen:

- HTTPS ist aktiv und das Zertifikat wird von allen Clients vertraut.
- Portainer und die Anwendung sind nicht unnötig öffentlich erreichbar.
- `.env`, Stack-Geheimnisse, Registry-Token und Backups sind nur für
  Administratoren zugänglich.
- Ein automatischer Backup-Zeitplan und ein geprüfter Restore-Prozess bestehen.
- Der Standardzugang aus den Entwicklungs-/Seed-Daten wurde nicht verwendet.

## 5. Bestehende Installation übernehmen

Bei einer vorhandenen Installation gelten zusätzlich diese Schritte:

1. Vollständiges PostgreSQL-Backup erstellen und einen Restore testen.
2. Den tatsächlichen Namen des bisherigen Datenvolumes ermitteln.
3. Exakt diesen Namen als `POSTGRES_VOLUME_NAME` übernehmen.
4. Bestehende Werte für `POSTGRES_PASSWORD`, `JWT_ACCESS_SECRET`,
   `JWT_REFRESH_SECRET` und besonders `NV_SECRET_KEY` unverändert übernehmen.
5. Die alte Anwendung ohne Volume-Löschung stoppen.
6. Den neuen Stack starten und Daten sowie Anmeldung stichprobenartig prüfen.

Bei einer bestehenden Datenbank darf der Bootstrap-Admin nicht erneut
ausgeführt werden. Ein Image-Rollback macht bereits ausgeführte
Datenbankmigrationen nicht automatisch rückgängig; dafür wird gegebenenfalls
der vor dem Update erzeugte Dump benötigt.

### Upgrade-Hinweis: Migration `20260917100000_indexes_and_unique_constraints`

Diese Migration legt Indizes an und erzwingt drei Eindeutigkeiten künftig auf
Datenbankebene, die bisher nur in der Anwendung geprüft wurden: Switch-Hostname
je Mandant, Dosen-Bezeichnung je Raum und Subnetz-CIDR je Mandant. Sie läuft
automatisch beim ersten Start des neuen API-Images (`prisma migrate deploy`).

- **Hostname- und Dosen-Duplikate** werden automatisch bereinigt: der älteste
  Datensatz bleibt unverändert, alle weiteren erhalten das Suffix `-<id>`
  (z. B. `sw-core` → `sw-core-17`). Jede Umbenennung wird als `NOTICE` im
  Migrationslog ausgegeben (Container-Log des API-Dienstes, in Portainer unter *Containers → Logs*). Bitte anschließend fachlich prüfen.
- **Doppelte Subnetz-CIDRs blockieren die Migration** – sie lassen sich nicht
  automatisch zusammenführen (unterschiedliche Namen/Gateways/VLANs möglich).
  Der API-Container startet dann nicht. Deshalb **vor dem Update** prüfen
  (Prüf-SQL aus dem Migrationskopf):

  ```sql
  SELECT "tenantId", cidr, count(*) FROM "Subnet" GROUP BY 1,2 HAVING count(*) > 1;
  ```

  z. B. `docker compose exec db psql -U netadmin -d netzwerkverwaltung -c "<SQL>"` oder in Portainer über die *Console* des Datenbank-Containers mit `psql -U netadmin -d netzwerkverwaltung`. Liefert die Abfrage keine Zeile, läuft die Migration
  durch; andernfalls die betroffenen Subnetze in der Oberfläche (IPAM)
  zusammenführen oder löschen und erst dann updaten.
- Wie vor jedem Update: vollständiges Datenbank-Backup (`pg_dump`, siehe
  `BACKUP.md`) erstellen.

## 6. Fehlerbehebung

| Problem | Prüfung/Lösung |
| --- | --- |
| Image kann nicht geladen werden (`denied`) | GHCR-Anmeldung bzw. Portainer-Registry und Token-Berechtigung prüfen. |
| `manifest unknown` | `APP_VERSION` stimmt nicht mit einem veröffentlichten Image-Tag überein. |
| Stack meldet eine fehlende Variable | Pflichtwerte in `.env` bzw. unter Portainer **Environment variables** ergänzen. |
| Datenbank bleibt `unhealthy` | `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` und vorhandenes Volume prüfen. Bei alten Volumes gilt weiterhin das Passwort der ursprünglichen Initialisierung. |
| API startet wiederholt neu | API-Protokoll prüfen; häufig fehlen Secrets oder die Datenbank ist nicht erreichbar. |
| Weboberfläche zeigt `502 Bad Gateway` | API ist noch nicht `healthy`; API- und Datenbankprotokolle prüfen. |
| Port `8080` ist belegt | `WEB_PORT` auf einen freien Port ändern und Stack neu bereitstellen. |
| Bootstrap meldet vorhandene Benutzer | Das ist der beabsichtigte Schutz. Mit dem existierenden Administratorkonto anmelden bzw. dessen regulären Wiederherstellungsprozess verwenden. |
| Nach einem Update erscheint noch die alte Oberfläche | Stack mit erneutem Image-Pull aktualisieren und Browser-Cache vollständig neu laden. |

Weitere Informationen:

- [Allgemeine Produktionsinstallation](INSTALLATION.md)
- [Backup und Wiederherstellung](../BACKUP.md)
- [Docker-Compose-Dokumentation](https://docs.docker.com/compose/)
- [Portainer: Stack hinzufügen](https://docs.portainer.io/user/docker/stacks/add)
- [Portainer: eigene Registry hinzufügen](https://docs.portainer.io/admin/registries/add/custom)
