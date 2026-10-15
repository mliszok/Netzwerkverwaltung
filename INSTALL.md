# Installationsanleitung

Schritt-für-Schritt-Anleitung zur Einrichtung der **Netzwerkverwaltung**
(NestJS + PostgreSQL + React) für die lokale Entwicklung und einen einfachen
Produktivbetrieb. Eine Kurzfassung findet sich in der [README](README.md).

## Inhalt

- [1. Voraussetzungen](#1-voraussetzungen)
- [2. Repository klonen](#2-repository-klonen)
- [3. Umgebungsvariablen konfigurieren](#3-umgebungsvariablen-konfigurieren)
- [4. Abhängigkeiten installieren](#4-abhängigkeiten-installieren)
- [5. Datenbank starten](#5-datenbank-starten)
- [6. Schema anlegen & Beispieldaten einspielen](#6-schema-anlegen--beispieldaten-einspielen)
- [7. Anwendung starten](#7-anwendung-starten)
- [8. Tests ausführen](#8-tests-ausführen)
- [9. Produktiv-Build](#9-produktiv-build)
- [10. Fehlerbehebung](#10-fehlerbehebung)
- [11. Deployment auf QNAP Container Station](#11-deployment-auf-qnap-container-station)

---

## 1. Voraussetzungen

| Software       | Version       | Zweck                                  |
| -------------- | ------------- | -------------------------------------- |
| **Node.js**    | ≥ 24.15.0 LTS | Laufzeit für API & Frontend |
| **npm**        | 12.2.0        | Paketverwaltung; im Projekt festgelegt |
| **Git**        | aktuell       | Repository klonen / Versionsverwaltung |
| **PostgreSQL** | 16            | Datenbank – wahlweise per Docker oder nativ |
| **Docker**     | aktuell (opt.)| einfachster Weg, PostgreSQL bereitzustellen |

Prüfen, ob die Werkzeuge verfügbar sind:

```bash
node -v    # erwartet die aktuelle 24er-LTS-Reihe, mindestens 24.15.0
npm -v
git --version
docker -v  # nur bei Variante Docker
```

### Installation der Voraussetzungen

<details>
<summary><b>Windows 11</b> (PowerShell, <code>winget</code>)</summary>

```powershell
winget install OpenJS.NodeJS.LTS      # Node.js 24 LTS (inkl. npm)
winget install Git.Git                # git

# Datenbank – EINE Variante wählen:
winget install Docker.DockerDesktop   # A) Docker (empfohlen)
winget install PostgreSQL.PostgreSQL.16  # B) PostgreSQL nativ
```

> Nach der Installation PowerShell **neu starten**, damit `node`, `npm`, `git`
> und `docker` im PATH verfügbar sind.

</details>

<details>
<summary><b>macOS</b> (Homebrew)</summary>

```bash
brew install node@24 git
brew install --cask docker          # A) Docker (empfohlen)
brew install postgresql@16          # B) PostgreSQL nativ
```

</details>

<details>
<summary><b>Linux</b> (Debian/Ubuntu)</summary>

```bash
# Node.js 24 LTS via NodeSource
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt-get install -y nodejs git

# Datenbank – EINE Variante wählen:
sudo apt-get install -y docker.io docker-compose-plugin   # A) Docker
sudo apt-get install -y postgresql-16                     # B) PostgreSQL nativ
```

</details>

---

## 2. Repository klonen

```bash
git clone <REPOSITORY-URL> Netzwerkverwaltung
cd Netzwerkverwaltung
```

---

## 3. Umgebungsvariablen konfigurieren

Die Konfiguration liegt in einer `.env` im Projekt-Root. Die mitgelieferte
Vorlage kopieren:

```bash
# Windows (PowerShell)
Copy-Item .env.example .env

# macOS / Linux
cp .env.example .env
```

Wichtige Variablen:

| Variable                              | Beschreibung                                            |
| ------------------------------------- | ------------------------------------------------------- |
| `DATABASE_URL`                        | Verbindungsstring zur PostgreSQL-Datenbank              |
| `POSTGRES_USER` / `_PASSWORD` / `_DB` | Werte für `docker-compose.yml` (müssen zur `DATABASE_URL` passen) |
| `API_PORT`                            | Port des Backends (Standard `3000`; ganze Zahl 1–65535) |
| `JWT_ACCESS_SECRET` / `_REFRESH_SECRET` | **In Produktion durch lange Zufallswerte ersetzen!**  |
| `JWT_ACCESS_TTL` / `_REFRESH_TTL`     | Token-Laufzeiten, Zahl + **Pflicht-Einheit** `ms\|s\|m\|h\|d\|w` (Standard `15m` / `7d`) |
| `NV_SECRET_KEY`                       | Schlüssel für gespeicherte SNMP-Zugangsdaten (min. 16 Zeichen) |
| `WEB_ORIGIN`                          | erlaubte Frontend-Origin für CORS                       |
| `AUDIT_RETENTION_DAYS`                | Aufbewahrung des Auditlogs in Tagen (ganze Zahl ≥ 0, `0` = unbegrenzt) |
| `SEED_ALLOW_PRODUCTION`               | `true` gibt den Demo-Seed unter `NODE_ENV=production` frei (Standard: gesperrt) |
| `SEED_ADMIN_PASSWORD`                 | Passwort des Seed-Admins; **Pflicht in Produktion** (min. 12 Zeichen), Dev-Fallback `admin123` |
| `SEED_ADMIN_EMAIL`                    | E-Mail des Seed-Admins (Standard `admin@example.com`)  |
| `VITE_API_URL`                        | Basis-URL der API, vom Frontend gelesen                 |

> **Strengere Startprüfungen:** Die API bricht den Start mit einer sammelnden
> Fehlermeldung ab, wenn `API_PORT` keine ganze Zahl zwischen 1 und 65535 ist,
> `JWT_ACCESS_TTL`/`JWT_REFRESH_TTL` nicht dem Format *Zahl + Einheit*
> (`ms|s|m|h|d|w`, z. B. `15m`, `7d`) entsprechen – reine Zahlen wie `900`
> werden abgelehnt – oder `AUDIT_RETENTION_DAYS` keine ganze Zahl ≥ 0 ist.
> Fehlende Pflicht-Secrets (`JWT_*_SECRET`, `NV_SECRET_KEY`) und – produktiv –
> Platzhalterwerte, zu kurze oder identische Secrets führen ebenfalls zum Abbruch.

> **Produktion:** Die JWT-Geheimnisse zwingend ersetzen, z. B. mit
> `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`.

---

## 4. Abhängigkeiten installieren

Das Projekt ist ein npm-Workspace-Monorepo. Ein einziger Befehl im Root
installiert API **und** Frontend:

```bash
npx --yes npm@12.2.0 ci
```

`packageManager` legt npm 12.2.0 fest. Der Aufruf über `npx` verwendet diese
Version, ohne das globale npm auszutauschen. CI und Docker-Builds richten
dieselbe Version ausdrücklich ein. Abhängigkeitsskripte bleiben durch
`allowScripts` im Root-`package.json` auf die geprüften Pakete begrenzt.

---

## 5. Datenbank starten

### Variante A – Docker (empfohlen)

```bash
docker compose up -d
```

Startet einen PostgreSQL-16-Container (`netzwerkverwaltung-db`) mit den Werten
aus der `.env`. Status prüfen mit `docker compose ps`.

> Unter Windows muss zuvor **Docker Desktop** laufen.

### Variante B – Native PostgreSQL

Datenbank und Benutzer passend zur `DATABASE_URL` anlegen, z. B. via `psql`:

```sql
CREATE USER netadmin WITH PASSWORD 'netadmin';
CREATE DATABASE netzwerkverwaltung OWNER netadmin;
```

---

## 6. Schema anlegen & Beispieldaten einspielen

Beim **allerersten** Mal einen Migrationsnamen vorgeben (sonst fragt Prisma
interaktiv und blockiert in nicht-interaktiven Shells):

```bash
npm run db:migrate -- --name init   # legt das Datenbankschema an
npm run db:seed                     # Admin-Benutzer + Beispiel-Verbindungskette
```

Die `db:*`-Skripte laden die `.env` aus dem Projekt-Root automatisch
(via `dotenv-cli`), unabhängig vom aktuellen Verzeichnis. Falls der
Prisma-Client separat benötigt wird: `npm run db:generate`.

Spätere Schemaänderungen: `npm run db:migrate` ausführen und den gewünschten
Migrationsnamen eingeben, wenn Prisma danach fragt.

---

## 7. Anwendung starten

```bash
npm run dev
```

Startet Backend und Frontend parallel:

- **Frontend:** http://localhost:5173
- **API:**      http://localhost:3000/api

Einzeln startbar mit `npm run dev:api` bzw. `npm run dev:web`.

### Anmeldung (Demo-Zugang aus dem Seed)

```
E-Mail:   admin@example.com
Passwort: admin123
```

Danach z. B. **Switches → SW-OG2-01** öffnen, auf **Port 24** klicken und die
Verbindungskette bis zum „Telefon Empfang" verfolgen – oder die **globale
Suche** nutzen (`D-214-02`, `10.10.120.42`, `VLAN 120`).

---

## 8. Tests, Lint und Typprüfung

**Unit-Tests** (Jest, ohne Datenbank) prüfen die reinen Helfer des Backends:

```bash
npm test                                 # = npm run test:unit --workspace apps/api
```

**Lint/Format** (ESLint 9 Flat Config + Prettier) und **Typprüfung**:

```bash
npm run lint:api       # Backend (in der CI)
npm run lint:web       # Frontend (bekannte Altlasten, noch nicht in der CI)
npm run format:check   # Prettier-Prüfung apps/api (npm run format wendet an)
npx tsc --noEmit -p apps/api/tsconfig.json   # Backend kompiliert mit strict: true
```

**End-to-end-Tests** (Jest + Supertest) laufen gegen eine **eigene Testdatenbank**
(`.env.test`); die Entwicklungsdaten bleiben unberührt.

```bash
# 1) Einmalig: Testdatenbank anlegen (über den laufenden Postgres-Container)
docker exec netzwerkverwaltung-db psql -U netadmin -d postgres -c "CREATE DATABASE netzwerkverwaltung_test"

# 2) Migrationen auf die Testdatenbank anwenden
npm run test:e2e:deploy --workspace apps/api

# 3) Tests ausführen
npm run test:e2e --workspace apps/api
```

Der Testlauf leert die Testdatenbank zu Beginn und bricht zur Sicherheit ab,
falls `DATABASE_URL` nicht auf `netzwerkverwaltung_test` zeigt.

---

## 9. Produktiv-Build

```bash
npm run build      # baut API (NestJS) + Frontend (Vite)
```

Anschließend für den Betrieb:

```bash
# Datenbankschema ohne Dev-Migrationsprompt anwenden
npm run db:deploy

# API im Produktionsmodus starten (kompiliertes dist/)
npm run start:prod --workspace apps/api
```

Das gebaute Frontend liegt unter `apps/web/dist/` und kann über einen
beliebigen Webserver (nginx, Caddy, …) oder einen CDN-Bucket ausgeliefert
werden. In Produktion `VITE_API_URL` vor dem Build auf die öffentliche
API-URL setzen.

---

## 10. Fehlerbehebung

| Problem | Ursache / Lösung |
| ------- | ---------------- |
| `node`/`npm`/`docker` nicht gefunden | Terminal nach der Installation neu starten (PATH). |
| Prisma fragt nach Migrationsnamen und blockiert | Beim ersten Mal `npm run db:migrate -- --name init` verwenden. |
| `Can't reach database server` | Datenbank läuft nicht (`docker compose ps`) oder `DATABASE_URL` passt nicht zu den Postgres-Zugangsdaten. |
| Port `5432` bereits belegt | Eine lokale PostgreSQL-Instanz läuft schon – diese stoppen oder den Port in `docker-compose.yml` und `DATABASE_URL` ändern. |
| CORS-Fehler im Browser | `WEB_ORIGIN` in `.env` muss der Frontend-URL entsprechen. |
| Login schlägt fehl | Seed ausgeführt? `npm run db:seed`. |
| Frontend erreicht die API nicht | `VITE_API_URL` prüfen und `npm run dev:web` neu starten (Vite liest `.env` beim Start). |

---

## 11. Allgemeiner Produktivbetrieb

Der Produktivweg ist ab v1.42 nicht mehr auf QNAP beschränkt und baut auf dem
Zielsystem keine Images mehr. GitHub Releases liefern getestete API- und
Web-Images für AMD64 und ARM64 sowie ein kleines Installationspaket mit Compose,
Konfigurationsvorlage und Update-Helfern.

Die vollständige Anleitung für Linux, Windows, macOS, NAS-Systeme, Portainer und
Container Station steht unter
[`docs/INSTALLATION.md`](docs/INSTALLATION.md).

Für eine kompakte Schritt-für-Schritt-Installation mit Docker Compose oder als
Portainer-Stack siehe
[`docs/INSTALLATION-DOCKER-PORTAINER.md`](docs/INSTALLATION-DOCKER-PORTAINER.md).

### Upgrade-Hinweis: Migration `20260917100000_indexes_and_unique_constraints`

Diese Migration legt Indizes an und erzwingt drei Eindeutigkeiten künftig auf
Datenbankebene, die bisher nur in der Anwendung geprüft wurden: Switch-Hostname
je Mandant, Dosen-Bezeichnung je Raum und Subnetz-CIDR je Mandant. Sie läuft
automatisch beim ersten Start des neuen API-Images (`prisma migrate deploy`).

- **Hostname- und Dosen-Duplikate** werden automatisch bereinigt: der älteste
  Datensatz bleibt unverändert, alle weiteren erhalten das Suffix `-<id>`
  (z. B. `sw-core` → `sw-core-17`). Jede Umbenennung wird als `NOTICE` im
  Migrationslog ausgegeben (`docker compose logs api` bzw. `docker logs nv-api`). Bitte anschließend fachlich prüfen.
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

Für QNAP ohne `.env`-Interpolation bleibt `docker-compose.cs.yml` verfügbar.
Auch diese Variante lädt Release-Images; Quellcode-Download, Dateiübernahme und
lokaler NAS-Build entfallen. Vor der Migration einer bestehenden Installation
muss der tatsächliche Name des PostgreSQL-Volumes ermittelt und unverändert
übernommen werden.

---

Weitere Hinweise zu Architektur, Funktionsumfang und API findest du in der
[README](README.md).
