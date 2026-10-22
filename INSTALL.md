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
| **Node.js**    | 24 LTS, ≥ 24.22.1 | API-Laufzeit und Build-Werkzeuge |
| **npm**        | 12.2.0        | Paketverwaltung; im Projekt festgelegt |
| **Git**        | aktuell       | Repository klonen / Versionsverwaltung |
| **PostgreSQL** | 16            | Datenbank – wahlweise per Docker oder nativ |
| **Docker**     | aktuell (opt.)| einfachster Weg, PostgreSQL bereitzustellen |

Prüfen, ob die Werkzeuge verfügbar sind:

```bash
node -v    # erwartet die aktuelle 24er-LTS-Reihe, mindestens 24.22.1 (Sicherheitsupdate)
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

**Unit-Tests** (Vitest/SWC, ohne Datenbank) prüfen die reinen Helfer des Backends:

```bash
npm test                                 # = npm run test:unit --workspace apps/api
npm run test:unit --workspace apps/api -- --coverage # optionaler V8-Bericht
```

Die regulären Unit- und API-Testbefehle führen zuerst `npm run typecheck`
im API-Workspace aus. Diese Typprüfung umfasst auch sämtliche Testdateien;
SWC allein prüft keine Typen. Nest-/DTO-Decorator-Metadaten bleiben aktiviert.

**Lint/Format** (ESLint 10 Flat Config + Prettier) und **Typprüfung**:

```bash
npm run lint:api       # Backend (in der CI)
npm run lint:web       # Frontend (in der CI)
npm run test:lint-rules # Regressionstests der Barrierefreiheitsregeln
npm run format:check   # Prettier-Prüfung API und Web (npm run format wendet an)
npm run typecheck --workspace apps/api  # API, Prisma und sämtliche API-Tests
```

**End-to-end-Tests** (Vitest/SWC + Supertest) laufen gegen eine **eigene Testdatenbank**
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

## Sitzungen und Kontoschutz (ab 1.68)

Unter **Einstellungen → Mein Konto** werden die Anmeldesitzungen des eigenen
Kontos über alle Mandanten angezeigt. Eine Sitzung, alle anderen Sitzungen oder
alle Sitzungen lassen sich beenden. Mehrere Tabs einer Anmeldung gehören zusammen.
Nach einem Widerruf werden Access- und Refresh-Tokens bei der nächsten Anfrage
abgewiesen. Bereits laufende Anfragen können nicht zurückgeholt werden. Andere
Tabs prüfen nach einer Benachrichtigung, spätestens bei ihrer nächsten
Serveranfrage bzw. der regelmäßigen Prüfung. Bei Netz-/Serverfehlern wird eine
Sitzung nicht als widerrufen behandelt.

Standardwerte:

| Einstellung | Standard | Bedeutung |
| --- | --- | --- |
| `JWT_ACCESS_TTL` | `15m` | Kurzlebiger Zugriffstoken |
| `JWT_REFRESH_TTL` | `7d` | Rotierender Refresh-Token |
| `AUTH_SESSION_MAX_DAYS` | `30` | Absolute Grenze einer neuen Sitzung, 1–365 Tage |
| `AUTH_SECURITY_RETENTION_DAYS` | `30` | Automatische Löschung älterer Sicherheitsereignisse, 1–365 Tage |
| `TRUST_PROXY_HOPS` | `1` | Vertrauenswürdige Proxy-Hops vor der API, 0–5 |

Es gibt keinen zusätzlichen kurzen Inaktivitäts-Timeout. Bei neuen Sitzungen
gilt die absolute Grenze auch bei regelmäßiger Verlängerung. Vor dem Ablauf
erscheint ein Hinweis. Bestehende Sitzungen bekommen bei der Migration mindestens
sieben Tage Übergangszeit; fehlende alte Browserangaben werden als unbekannt
angezeigt. „Zuletzt verwendet“ bezeichnet eine ungefähre Servernutzung und kann
auch durch Hintergrundabfragen entstehen. IP und Browserangaben sind keine
sichere Geräteidentifikation. SSO-Abmeldung beendet die lokale Anwendungssitzung,
nicht die zentrale Sitzung beim Identitätsanbieter.

Nach fünf Fehlversuchen in einem 15-Minuten-Fenster gilt eine Pause von 30 Sekunden,
nach dem sechsten eine Minute, nach dem siebten zwei Minuten, ab dem achten fünf
Minuten. Während einer Pause verändern weitere Versuche weder Zähler noch
Ablaufzeit. Falsche MFA-Codes zählen mit, die Aufforderung zur MFA-Eingabe nicht.
Erst eine vollständige erfolgreiche Passwort-/MFA-Anmeldung setzt den Zähler
zurück. SSO-Passwortfehler behandelt der Identitätsanbieter. Bestehende Sitzungen
bleiben durch Fehlversuche erhalten. Das zusätzliche IP-Limit bleibt aktiv.

Administratoren finden unter **Einstellungen → Benutzer → Sitzungen/Kontoschutz**
die Anmeldepause und können sie zurücksetzen oder Sitzungen beenden. Weitreichende
Aktionen verlangen eine Identitätsbestätigung, die höchstens fünf Minuten alt
ist. Für SSO wird eine neue Anmeldung mit `prompt=login`/`max_age=0` verlangt;
der Anbieter muss eine aktuelle `auth_time` und gegebenenfalls den konfigurierten
MFA-Nachweis liefern. Nach der Rückkehr die gewünschte Aktion erneut auswählen.
Bei verknüpften SSO-Konten wird die SSO-Bestätigung auch alternativ zur
Passworteingabe angeboten, damit ältere Sitzungen ohne Verfahrensmetadaten
weiter verwaltet werden können.

**Wiederherstellung für das einzige Administratorkonto:** Bei einer Anmeldepause
kann ein bereits autorisierter NAS-/Docker-Administrator in der Container-Konsole
folgendes ausführen (Containername und E-Mail anpassen):

```sh
docker exec nv-api node dist/src/maintenance/unlock-account.js admin@example.com --confirm
```

Dies setzt ausschließlich die Anmeldepause eines Administratorkontos zurück und
protokolliert die Aktion. Passwort und MFA bleiben erforderlich. Es existiert
kein öffentlicher Entsperr-Endpunkt. Nicht mit einem Passwort- oder MFA-Reset
verwechseln.

Bei der normalen Compose-Installation ist die API nur im internen Docker-Netz
erreichbar; davor steht nginx. `TRUST_PROXY_HOPS=1` passt dazu. Zusätzliche
NAS-/Reverse-Proxys nur mitzählen, wenn alle betreffenden Pfade tatsächlich über
diese vertrauenswürdige Kette laufen und Weiterleitungsheader korrekt gesetzt
werden. Die API nicht daneben direkt veröffentlichen. HTTPS bleibt eine separate
Konfigurationsentscheidung.

Sicherheitsereignisse enthalten Zeit, Ereignisart, gegebenenfalls Konto/auslösende
Benutzer-ID und Client-IP. Unbekannte Anmeldeadressen werden für die Begrenzung
nur als HMAC gespeichert; veraltete Zähler werden automatisch bereinigt. Keine
Passwörter, MFA-Codes oder Tokens werden protokolliert. Eigene Sitzungsmetadaten
und Sicherheitsereignisse sind im Personendatenexport enthalten; Anonymisierung
entfernt diese Kontodaten und den Personenbezug als auslösender Benutzer.
