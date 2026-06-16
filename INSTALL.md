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
| **Node.js**    | ≥ 20 LTS      | Laufzeit für API & Frontend (inkl. npm)|
| **Git**        | aktuell       | Repository klonen / Versionsverwaltung |
| **PostgreSQL** | 16            | Datenbank – wahlweise per Docker oder nativ |
| **Docker**     | aktuell (opt.)| einfachster Weg, PostgreSQL bereitzustellen |

Prüfen, ob die Werkzeuge verfügbar sind:

```bash
node -v    # erwartet v20.x oder höher
npm -v
git --version
docker -v  # nur bei Variante Docker
```

### Installation der Voraussetzungen

<details>
<summary><b>Windows 11</b> (PowerShell, <code>winget</code>)</summary>

```powershell
winget install OpenJS.NodeJS.LTS      # Node.js 20 LTS (inkl. npm)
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
brew install node@20 git
brew install --cask docker          # A) Docker (empfohlen)
brew install postgresql@16          # B) PostgreSQL nativ
```

</details>

<details>
<summary><b>Linux</b> (Debian/Ubuntu)</summary>

```bash
# Node.js 20 LTS via NodeSource
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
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
| `API_PORT`                            | Port des Backends (Standard `3000`)                     |
| `JWT_ACCESS_SECRET` / `_REFRESH_SECRET` | **In Produktion durch lange Zufallswerte ersetzen!**  |
| `JWT_ACCESS_TTL` / `_REFRESH_TTL`     | Token-Laufzeiten (Standard `15m` / `7d`)                |
| `WEB_ORIGIN`                          | erlaubte Frontend-Origin für CORS                       |
| `VITE_API_URL`                        | Basis-URL der API, vom Frontend gelesen                 |

> **Produktion:** Die JWT-Geheimnisse zwingend ersetzen, z. B. mit
> `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`.

---

## 4. Abhängigkeiten installieren

Das Projekt ist ein npm-Workspace-Monorepo. Ein einziger Befehl im Root
installiert API **und** Frontend:

```bash
npm install
```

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

## 8. Tests ausführen

End-to-end-Tests (Jest + Supertest) laufen gegen eine **eigene Testdatenbank**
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

## 11. Deployment auf QNAP Container Station

Das Projekt bringt ein fertiges Container-Setup mit: PostgreSQL, API (NestJS)
und Web (nginx) in **einem** `docker-compose.prod.yml`. Die API wendet beim
Start automatisch die Migrationen an; nginx liefert die Weboberfläche aus und
leitet `/api` intern an den API-Container weiter (gleiche Origin → kein CORS).

Beteiligte Dateien: [`docker-compose.prod.yml`](docker-compose.prod.yml),
[`apps/api/Dockerfile`](apps/api/Dockerfile),
[`apps/web/Dockerfile`](apps/web/Dockerfile),
[`apps/web/nginx.conf`](apps/web/nginx.conf),
[`.env.production.example`](.env.production.example).

### 11.1 Voraussetzungen

- QNAP NAS mit **Container Station 3** (aus dem App Center installiert).
- Genügend freier RAM (Richtwert ≥ 2 GB) und Speicher.
- Die Images bauen Multi-Arch (Intel **und** ARM-QNAPs werden unterstützt).

### 11.2 Projekt auf das NAS bringen

Einen Ordner auf einer Freigabe anlegen, z. B. `/share/Container/netzwerkverwaltung`,
und das Repository dorthin bringen – per **File Station** (Upload) oder via SSH:

```bash
git clone <REPOSITORY-URL> /share/Container/netzwerkverwaltung
cd /share/Container/netzwerkverwaltung
```

### 11.3 `.env` für die Produktion anlegen

Vorlage kopieren und Werte anpassen (Passwort + JWT-Geheimnisse zwingend ändern):

```bash
cp .env.production.example .env
# Geheimnisse erzeugen:
docker run --rm node:20-alpine node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

`WEB_PORT` ist der Port, unter dem die Oberfläche auf dem NAS erreichbar ist
(Standard `8080`). Für den **allerersten** Start `RUN_SEED=true` setzen.

### 11.4 Starten

**Variante A – Container Station GUI:** Anwendung → **Erstellen** → den Inhalt
von `docker-compose.prod.yml` einfügen, als Arbeitsverzeichnis den o. g.
Projektordner wählen (damit die Build-Kontexte gefunden werden) → **Erstellen**.

**Variante B – SSH (robust, empfohlen):**

```bash
cd /share/Container/netzwerkverwaltung
docker compose -f docker-compose.prod.yml up -d --build
```

Container Station baut die Images, startet die DB, wartet auf deren
Gesundheitscheck, wendet die Migrationen an (und legt bei `RUN_SEED=true` den
Admin-Benutzer an) und startet danach API und Web.

### 11.5 Aufrufen & absichern

- Oberfläche: `http://<NAS-IP>:8080`
- Erst-Login (aus dem Seed): `admin@example.com` / `admin123` →
  **sofort das Passwort ändern** und in der `.env` `RUN_SEED=false` setzen.

### 11.6 Updates einspielen

```bash
cd /share/Container/netzwerkverwaltung
git pull
docker compose -f docker-compose.prod.yml up -d --build
```

Neue DB-Migrationen werden beim Neustart der API automatisch angewendet; das
Postgres-Volume `nv-pgdata` bleibt erhalten.

### 11.7 Nützliche Befehle

```bash
docker compose -f docker-compose.prod.yml ps          # Status
docker compose -f docker-compose.prod.yml logs -f api  # API-Logs
docker compose -f docker-compose.prod.yml down         # stoppen (Daten bleiben)
docker compose -f docker-compose.prod.yml down -v      # stoppen + Daten löschen
```

> **Datensicherung:** Es genügt, das Volume `nv-pgdata` zu sichern, z. B.
> `docker exec nv-db pg_dump -U netadmin netzwerkverwaltung > backup.sql`.

---

Weitere Hinweise zu Architektur, Funktionsumfang und API findest du in der
[README](README.md).
