# Netzwerkverwaltung – Netzwerkdokumentation & Patchmanagement

Webbasierte, mandantenfähige Plattform zur Dokumentation von Netzwerkhardware,
Verkabelung, VLANs, IP-Adressräumen und Patchverbindungen. Ein vollständiges
Monorepo (NestJS + PostgreSQL + React) rund um die durchgängige Verbindungskette

```
Switch-Port → Patchfeld-Port → Datendose → Endgerät
```

inklusive grafischer Port- und Rack-Ansicht, IPAM, globaler Suche, Dashboard
mit Konsistenzprüfung, Patchplanung, automatischer Topologieerkennung (LLDP via
SNMP), Erreichbarkeitsprüfung, Backup und rollenbasierter Authentifizierung
(JWT + RBAC). Begriffe der Oberfläche (Netzwerkgerät, Datendose, Rack-Gerät …)
erklärt das Glossar in der [Benutzeranleitung](BENUTZERANLEITUNG.md#17-begriffe-glossar).

> 📘 **Entwicklung:** [INSTALL.md](INSTALL.md) ·
> 🚀 **Produktivinstallation:** [docs/INSTALLATION.md](docs/INSTALLATION.md) ·
> 🐳 **Docker & Portainer:** [docs/INSTALLATION-DOCKER-PORTAINER.md](docs/INSTALLATION-DOCKER-PORTAINER.md) ·
> 📗 **Benutzeranleitung:** [BENUTZERANLEITUNG.md](BENUTZERANLEITUNG.md) ·
> 💾 **Backup/Restore:** [BACKUP.md](BACKUP.md) ·
> 🔌 **Topologie-Konzept:** [KONZEPT-TOPOLOGIE.md](KONZEPT-TOPOLOGIE.md)

Version 1.56 ergänzt geführten Gerätetausch und Umzug, wiederaufnehmbare
Raumbegehungen, Prüfverlauf und Dokumentationsarbeitsliste, Anhänge und
Kabeldaten, Offline-Notizen, MFA sowie optionales OpenID Connect. Der aktive
Mandant ist pro Browser-Tab getrennt; wichtige Schreibvorgänge prüfen
Belegung und Version innerhalb der Transaktion. Neue Prüf- und Arbeitsdaten
sind im Mandanten-Backup enthalten. Einrichtung externer Quellen und SSO:
[Integrationen](docs/INTEGRATIONEN.md). Befundzuordnung und Prüfergebnisse:
[Umsetzungsbericht](docs/UMSETZUNG-2026-10-09.md).

Version 1.60 ergänzt konfigurierbare Gerätetypen mit 25 Standardvorlagen,
einer Feldsammlung und Formularvorschau. Der gemeinsame Bestand umfasst
Netzwerk, Stromversorgung, KVM, Konsole, Telefonie und weitere Infrastruktur.
[Gerätetypen und Vorlagen](docs/GERAETETYPEN-UND-VORLAGEN.md) beschreibt
Erfassung, Anschlüsse, Umwandlung und Sicherungsformat.

Version 1.66 ergänzt das kompakte Dashboard und den gemeinsamen Assistenten
für Netzwerkgeräte, Endgeräte, Infrastruktur, Rackzubehör und Patchfelder.
Eigene Endgerätetypen stehen auch in der normalen Geräteanlage und den Filtern
bereit. Server und NAS können ohne zweites Inventarobjekt in einem Rack stehen.
Neue Mandantensicherungen verwenden Format 4 und erhalten diese Rackzuordnung.

Version 1.67 aktualisiert die Laufzeitpakete sowie TypeScript 6 und die
NestJS-Entwicklungswerkzeuge. CI und Image-Builds verwenden npm 12.2.0;
lokal wird Node 24 ab 24.22.1 benötigt (Sicherheitsupdate vom 21.10.2026; `.nvmrc`). React-Typen liegen gemeinsam im
Workspace-Root, damit hochgezogene UI-Bibliotheken dieselben Typen verwenden.

Die dauerhafte Browserprüfung läuft mit `npm run test:browser`. Sie baut die
Anwendung und nutzt ausschließlich eine Datenbank namens
`netzwerkverwaltung_test` oder `netzwerkverwaltung_test_<Zusatz>` aus
`.env.test`; eine explizite andere Test-URL wird über `TEST_DATABASE_URL`
gesetzt. Chromium zuvor mit `npx playwright install chromium` installieren.
Die Suite legt eigene Mandanten und Rollen an, prüft zusammenhängende
Arbeitsabläufe und speichert bei Fehlern Trace und Bildschirmbild unter
`apps/web/test-results`; der HTML-Bericht steht unter
`apps/web/playwright-report`. Dieselben Prüfungen sind in der CI eingebunden.

---

## Technologie

| Bereich      | Stack                                                        |
| ------------ | ----------------------------------------------------------- |
| Frontend     | React 19, TypeScript, Vite, Material UI, Zustand, React Query |
| Backend      | NestJS 12, TypeScript, Prisma ORM                            |
| Datenbank    | PostgreSQL 16                                                |
| Auth         | JWT (Access + Refresh), rollenbasiert (ADMIN/TECHNICIAN/READER) |
| Netzwerk     | SNMP/LLDP (net-snmp) für Topologie, TCP-Erreichbarkeitsprüfung |
| Deployment   | Versionierte Docker-Images für Compose, NAS und Container-GUIs |

---

## Produktivinstallation

Produktiv werden getestete API-/Web-Images verwendet; der Zielhost benötigt
weder Quellcode noch Node.js. Installationspaket aus dem gewünschten GitHub
Release entpacken und ausführen:

```sh
sh scripts/deploy/install.sh
```

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\deploy\Install.ps1
```

Updates benötigen anschließend nur noch die Zielversion, beispielsweise:

```sh
sh scripts/deploy/update.sh 1.43.0
```

Optional richtet `sh scripts/deploy/install-updater.sh` den getrennten,
internen `nv-updater` ein. Administratoren können neue Releases dann unter
**Einstellungen > Updates** prüfen und installieren; die API selbst erhält
keinen Zugriff auf den Docker-Daemon.

Details, Registry-Anmeldung, Backups, Rollback und Migration bestehender
Installationen: [Allgemeine Produktionsinstallation](docs/INSTALLATION.md).
Eine bebilderungsfreie Schritt-für-Schritt-Fassung speziell für Docker Compose
und Portainer steht unter
[Installation mit Docker oder Portainer](docs/INSTALLATION-DOCKER-PORTAINER.md).

---

## Entwicklungs-Schnellstart

> 📘 Eine **ausführliche Entwicklungsanleitung**
> (Windows / macOS / Linux, lokaler Build, Fehlerbehebung) findest du in
> **[INSTALL.md](INSTALL.md)**.

### Voraussetzungen

| Software       | Version       | Zweck                                  |
| -------------- | ------------- | -------------------------------------- |
| Node.js        | 24 LTS, ≥ 24.22.1 | API-Laufzeit und Build-Werkzeuge |
| npm            | 12.2.0        | Paketverwaltung; im Projekt festgelegt |
| Git            | aktuell       | Repository klonen                      |
| PostgreSQL     | 16            | Datenbank – per Docker oder nativ      |
| Docker         | aktuell (opt.)| einfachster Weg für PostgreSQL         |

Prüfen mit `node -v` · `npm -v` · `git --version` · `docker -v`.

### Einrichtung

Im Projektverzeichnis (`Netzwerkverwaltung/`):

```powershell
# 1) .env aus Vorlage erstellen
Copy-Item .env.example .env

# 2) Abhaengigkeiten mit der festgelegten npm-Version installieren
#    npx aendert die globale npm-Installation nicht.
npx --yes npm@12.2.0 ci

# 3) Datenbank starten
#    Variante A (Docker): Falls die Docker-Engine nicht laeuft, zuerst
#    "Docker Desktop" starten und ein paar Sekunden warten.
docker compose up -d
#    Variante B (native PostgreSQL): Datenbank + Benutzer passend zur
#    DATABASE_URL in .env anlegen, z.B. ueber pgAdmin oder psql.

# 4) Datenbankschema anlegen und Beispieldaten einspielen
#    Beim ALLERERSTEN Mal einen Migrationsnamen vorgeben (sonst fragt Prisma
#    interaktiv danach und blockiert in nicht-interaktiven Shells):
npm run db:migrate -- --name init
npm run db:seed         # Admin-Benutzer + Beispiel-Verbindungskette

# Spaeter (Schema geaendert): einfach `npm run db:migrate` und den
# gewuenschten Namen eingeben, wenn Prisma danach fragt.
```

Die `db:*`-Skripte laden die `.env` aus dem Projekt-Root automatisch
(via `dotenv-cli`), egal aus welchem Verzeichnis sie gestartet werden.
Falls der Prisma-Client separat benötigt wird: `npm run db:generate`.

---

## Starten

```powershell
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

Nach dem Login die Beispieldaten ausprobieren:
**Switches → SW-OG2-01** öffnen, auf **Port 24** klicken und die vollständige
Verbindungskette bis zum „Telefon Empfang" verfolgen. Alternativ oben die
**globale Suche** nutzen, z. B. `D-214-02`, `10.10.120.42` oder `VLAN 120`.

---

## Tests und Code-Qualität

### Unit-Tests (ohne Datenbank)

Die reinen Helfer des Backends (IPv4/CIDR, CSV-Parser, Secret-Verschlüsselung,
Port-Namensschema, Rack-Belegung, Netzwerk-Validatoren, Audit-Payload-Kürzung,
ENV-Startprüfung) sind mit Vitest/SWC getestet (`apps/api/src/**/*.spec.ts`). Sie
brauchen weder Datenbank noch laufende API:

```bash
npm test                                 # = Unit-Tests der API
npm run test:unit --workspace apps/api   # dasselbe direkt im Workspace
npm run test:unit --workspace apps/api -- --coverage # optionaler V8-Bericht
```

Beide regulären API-Testbefehle prüfen zuerst mit TypeScript alle API-,
Prisma- und Testquellen. SWC erhält die Nest-/DTO-Decorator-Metadaten,
übernimmt selbst aber keine Typprüfung. Die Konfiguration liegt in
`apps/api/vitest.config.mjs`; API-Tests haben eine eigene Dateiauswahl in
`apps/api/vitest.e2e.config.mjs` und laufen nacheinander.

### Lint und Formatierung

ESLint 10 (Flat Config in `eslint.config.mjs`, getrennte Blöcke für API und
Web) und Prettier (`.prettierrc`). Das Backend kompiliert mit `strict: true`.

```bash
npm run lint           # API + Web
npm run lint:api       # nur Backend (läuft in der CI)
npm run lint:web       # nur Frontend (läuft in der CI)
npm run test:lint-rules # A11y-Regeln einschließlich dynamischem Autofokus
npm run format         # Prettier auf API und Web anwenden
npm run format:check   # Prettier-Prüfung für API und Web
```

Der ESLint-10-kompatible A11y-Fork bleibt unter dem Regelpräfix `jsx-a11y`
eingebunden. Eine ergänzende Regel erhält die konservative Autofokus-Prüfung
auch für dynamische MUI-Ausdrücke; bewusste Ausnahmen bleiben begründet.

### End-to-end-Tests (mit Testdatenbank)

End-to-end-Tests (Vitest/SWC + Supertest) sichern die kritischen Mechanismen ab:
Auth/RBAC, Mandanten-Isolation und die automatische Port-Status-Ableitung.
Sie laufen gegen eine **eigene Testdatenbank** (`.env.test`), die Dev-Daten
bleiben unberührt.

```powershell
# 1) Einmalig: Testdatenbank anlegen (über den laufenden Postgres-Container)
docker exec netzwerkverwaltung-db psql -U netadmin -d postgres -c "CREATE DATABASE netzwerkverwaltung_test"

# 2) Migrationen auf die Testdatenbank anwenden
npm run test:e2e:deploy --workspace apps/api

# 3) Tests ausführen (alternativ im Root: npm run test:e2e)
npm run test:e2e --workspace apps/api
```

Der Testlauf leert die Testdatenbank zu Beginn und bricht zur Sicherheit ab,
falls `DATABASE_URL` nicht auf `netzwerkverwaltung_test` zeigt.

Die CI (`.github/workflows/ci.yml`) führt `lint:api`, die Unit-Tests, den
Prisma-Drift-Check, die e2e-Tests, `tsc` für API und Web sowie die
Docker-Builds aus.

---

## Projektstruktur

```
Netzwerkverwaltung/
├─ package.json              # npm-Workspaces + Sammel-Skripte
├─ docker-compose.yml        # PostgreSQL fuer die Entwicklung
├─ docker-compose.prod.yml   # allgemeine Installation aus Release-Images
├─ docker-compose.updater.yml # separater Dienst für geschützte Web-Updates
├─ scripts/deploy/           # Install, Backup, Update und Rollback
├─ .env.example              # Vorlage fuer Umgebungsvariablen
├─ apps/
│  ├─ api/                   # NestJS-Backend
│  │  ├─ prisma/
│  │  │  ├─ schema.prisma    # Datenmodell (Quelle der Wahrheit)
│  │  │  └─ seed.ts          # Beispieldaten
│  │  └─ src/
│  │     ├─ auth/            # Login, JWT, Refresh
│  │     ├─ common/          # RBAC-Guards, Decorators, SNMP-/Crypto-Helfer
│  │     ├─ locations/       # sites/buildings/floors/rooms
│  │     ├─ racks, rackdevices, switches, ports, vlans,
│  │     │  patchpanels, outlets, devices, patchplans
│  │     ├─ ipam/            # Subnetze + abgeleitete IP-Adressen
│  │     ├─ reachability/    # TCP-Erreichbarkeitspruefung
│  │     ├─ topology/        # SNMP/LLDP-Scan + Uplink-Erkennung
│  │     ├─ import/          # CSV-Import
│  │     ├─ backup/          # Mandanten-JSON- & Voll-Backup
│  │     ├─ export/          # CSV/Excel/PDF-Export
│  │     ├─ search/          # globale Suche
│  │     ├─ dashboard/       # Kennzahlen + Konsistenzpruefung
│  │     └─ audit/           # Aenderungshistorie
│  └─ web/                   # React-Frontend
│     └─ src/
│        ├─ api/             # axios-Client (mit Token-Refresh)
│        ├─ store/           # Zustand (auth, ui/theme)
│        ├─ components/      # Layout, ConnectionChain, Dialoge
│        └─ pages/           # Dashboard, Switches, Topology, Ipam, ...
```

---

## REST-API (Auswahl)

Alle Routen unter dem Präfix `/api`. Geschützt per JWT; Schreibzugriff nur für
TECHNICIAN/ADMIN, Löschen nur für ADMIN.

| Methode | Pfad                         | Zweck                                  |
| ------- | ---------------------------- | -------------------------------------- |
| POST    | `/auth/login`                | Anmeldung (Access + Refresh Token)     |
| POST    | `/auth/refresh`              | Access-Token erneuern                  |
| GET     | `/dashboard`                 | Kennzahlen                             |
| GET     | `/dashboard/consistency`     | Konsistenzprüfung / Dokumentationsfehler |
| GET     | `/search?q=...`              | Globale Suche                          |
| GET     | `/switches/:id`              | Switch inkl. Ports + Verbindungskette  |
| PATCH   | `/ports/:id`                 | Port ändern (VLAN/Status, mit Auditlog)|
| GET     | `/devices/:id`               | Endgerät inkl. Kette zum Switch-Port   |
| GET     | `/subnets` `/subnets/:id`    | IPAM: Subnetze + abgeleitete IP-Belegung |
| POST/GET | `/reachability/check` `/reachability/switches` | TCP-Erreichbarkeitsprüfung (kein ICMP) |
| POST    | `/topology/scan`             | SNMP/LLDP-Scan über alle Switche        |
| POST    | `/topology/links/confirm` `/links/dismiss` | erkannten Uplink übernehmen/verwerfen |
| GET     | `/topology/links`            | bestätigte Switch-zu-Switch-Uplinks     |
| POST    | `/import/devices`            | CSV-Import von Endgeräten (Text-Body)   |
| GET/POST | `/backup/tenant/:id/export` `/backup/import` | Mandanten-Backup als JSON exportieren/importieren |
| GET     | `/export/ports` `/export/switches/:id/ports` `/export/connections` | Portlisten & Patchplan als CSV/Excel/PDF |
| GET/POST/PATCH | `/patchplans` (`:id/approve`, `:id/implement`, …) | Patchplanung (Entwurf → Genehmigt → Umgesetzt) |
| CRUD    | `/sites` `/racks` `/rack-devices` `/vlans` `/patchpanels` `/outlets` `/devices` `/tenants` `/users` … | Stammdaten |

---

## Bereits umgesetzt

- ✅ Auth mit kurzlebigem JWT-Access-Token im Arbeitsspeicher, rotierendem
  HttpOnly-Refresh-Cookie und RBAC (3 Rollen)
- ✅ Vollständiges Datenmodell (Standort-Hierarchie, Hardware, Verbindungskette)
- ✅ Grafische Portansicht je Netzwerkknoten (Switch/SD-RED) mit farbcodierten Ports, Port-Drawer
  (Bearbeiten, VLAN, Verkabelung), Mehrfachauswahl mit Sammelaktion, Namensschema + „Ports umbenennen"
- ✅ Verbindungskette in „3 Klicks" (anklickbar, bidirektional navigierbar, inkl. Glasfaser-Strecken)
- ✅ Globale Suche (Netzwerkknoten, Port, VLAN, Gebäude/Etage/Raum, Rack, Rack-Gerät, Datendose,
  Patchfeld, Gerät, Subnetz, IP-Reservierung, IP, MAC, Seriennummer)
- ✅ Dashboard mit Kennzahlen, Onboarding-Checkliste, „Zuletzt geöffnet" + automatischer Konsistenzprüfung
- ✅ Änderungshistorie / Auditlog (zentral über alle CRUD, eigene „Änderungen"-Seite mit Filtern & Diff)
- ✅ Datendosen als „defekt" markierbar (Status, Filter, Dashboard-KPI, Sperre für Neuzuordnung)
- ✅ Dark/Light Mode, responsives Layout
- ✅ Vollständige Verwaltungs-UIs (Anlegen/Bearbeiten/Löschen) für alle Stammdaten, Mehrfachanlage
  von Etagen/Räumen/Datendosen, Raum direkt aus der Auswahl anlegen
- ✅ Mandantenfähigkeit (Multi-Tenancy) inkl. Umschalter und Standard-Mandant
- ✅ Port-Verkabelung (Patchfeld, Uplink) + Anschluss von Endgeräten an Datendose oder Switch-Port;
  automatischer Port-Status; Patchen vom Patchfeld aus inkl. Bulk-Patch 1:1 und „Datendosen zuordnen"
- ✅ Einstellungen: eigenes Konto, Benutzer- (mit Letzter-Administrator-Schutz) und Mandantenverwaltung,
  SNMP-Standard, Sicherung mit Strukturprüfung, Audit-Aufbewahrung, Betrieb, Updates
- ✅ Dokumenten-Export (Portliste & Verbindungsliste als CSV/Excel/PDF) und Druckansichten
- ✅ e2e-Testsuite (Vitest/SWC) + CI (GitHub Actions)
- ✅ Grafische Rack-Editoransicht (Drag & Drop oder Tastatur, Höheneinheiten, freie HE beim Anlegen, Rack-Foto)
- ✅ Rack-Geräte (Firewall/USV/…) mit farbigen Kategorien
- ✅ QR-Code-Etiketten (Netzwerkknoten/Datendosen/Geräte/Racks) mit Deep-Link, Druckansicht und QR-Scan
- ✅ Patchplanung (Entwurf → Genehmigt → Umgesetzt) mit Planprüfung, „In Patchplan aufnehmen" aus dem
  Port-Drawer und Druck-Arbeitsliste – optionales Tool, pro Mandant aktivierbar
- ✅ IPAM: Subnetze mit zur Laufzeit abgeleiteter IP-Belegung, IP-Reservierungen, IP-Lookup und
  „Nächste freie" im Geräteformular, Gerät aus Reservierung anlegen
- ✅ TCP-Erreichbarkeitsprüfung (kein ICMP) für Geräte/Netzwerkknoten
- ✅ CSV-Importe mit Probelauf (Endgeräte, Datendosen, Verbindungen) und Mandanten-Backup als JSON
  (+ Voll-Backup via `pg_dump`, siehe [BACKUP.md](BACKUP.md))
- ✅ SNMP-Konfiguration je Netzwerkknoten (mit „SNMP testen"/„Link-Status abrufen") und als
  Mandanten-Standard (Secrets verschlüsselt)
- ✅ Automatische Topologieerkennung über LLDP via SNMP (Uplink-Vorschläge mit Review)
- ✅ Grafische React-Flow-Topologie und Soll/Ist-Abweichungsreport
- ✅ DSGVO-Selbstauskunft und Benutzer-Anonymisierung

## Dokumentation

- [BACKLOG.md](BACKLOG.md) – Arbeits-Backlog (Sicherheit, DSGVO, UX, Betrieb)
- [BACKUP.md](BACKUP.md) – Datensicherung, Restore, Backup-Matrix
- [docs/DATENSCHUTZ.md](docs/DATENSCHUTZ.md) – DSGVO-Betriebskonzept (VVT, TOM, Betroffenenrechte)
- [docs/DEPENDENCY-AUDIT.md](docs/DEPENDENCY-AUDIT.md) – Abhängigkeits-Audit & Ausnahmen
- [Integrationen, Freigaben und neue Rollen](docs/BACKLOG-1-8-BEDIENUNG.md) – Bedienung des Backlogpakets 1–8

## Roadmap (laut Spezifikation, noch offen)

Ausführlicher Arbeits-Backlog: [BACKLOG.md](BACKLOG.md).

- HTTPS-Zertifikat und -Aktivierung in der konkreten Zielumgebung
- API-Tokens mit Scopes für Automatisierungen
- Zusätzliche Hersteller-/Firmwarevarianten nach konkreten Exportbeispielen

SSH-Konfigurationsimport, Monitoring-Leseadapter und die optionalen Freigaben
sind im Backlogpaket 1–8 umgesetzt. CDP ergänzt bereits die LLDP-Erkennung.
Die Funktionsprüfung mit den tatsächlich betriebenen Geräten und externen
Monitoring-Systemen bleibt ein Betriebsnachweis.

---

## Upgrade-Hinweise

### Backlogpaket 1–8

Die additiven Migrationen ergänzen drei Rollen, Standortzuweisungen, optionale
Freigaben, Änderungsanträge und MAC-Adressen für IP-Reservierungen. Bestehende
Rollen bleiben erhalten; Freigaben sind nach dem Upgrade deaktiviert und werden
je Mandant ausdrücklich aktiviert. Eindeutig erkennbare historische
Patchfeld-Portaktionen erhalten einen eigenen Objekttyp. Vor Veröffentlichung
und Installation gelten die üblichen Backup-/Releaseprüfungen.

### Upgrade-Hinweis: Migration `20260921100000_unique_location_names_patchplan_done`

Diese Migration erzwingt zwei weitere Eindeutigkeiten auf Datenbankebene –
**Etagenname je Gebäude** und **Raumname je Etage** – und ergänzt die
Patchplan-Positionen um das serverseitige „Erledigt"-Häkchen (`doneAt`/`doneById`,
rein additiv). Sie läuft automatisch beim ersten Start des neuen API-Images
(`prisma migrate deploy`) und **bricht nie wegen vorhandener Dubletten ab**.

- **Vorab prüfen, ob der Bestand betroffen ist** (Prüf-SQL aus dem Migrationskopf):

  ```sql
  SELECT "buildingId", name, count(*) FROM "Floor" GROUP BY 1,2 HAVING count(*) > 1;
  SELECT "floorId",    name, count(*) FROM "Room"  GROUP BY 1,2 HAVING count(*) > 1;
  ```

  z. B. `docker compose exec db psql -U netadmin -d netzwerkverwaltung -c "<SQL>"`.
  Leeres Ergebnis heißt: Es wird nichts umbenannt.
- **Gleichnamige Etagen/Räume werden automatisch umbenannt:** der älteste
  Datensatz behält seinen Namen, alle weiteren erhalten das Suffix `-<id>`
  (z. B. `Büro` → `Büro-42`; ist auch dieser Name vergeben: `Büro-42-2`, …).
  Alle Verweise (Racks, Dosen, Geräte) hängen an der ID – es geht nichts verloren.
  Jede Umbenennung erscheint als `NOTICE` im Containerlog der API
  (`docker compose logs api` bzw. `docker logs nv-api`). Wer die Namen lieber
  selbst vergibt, benennt die Dubletten **vor** dem Update in der Oberfläche um.
- **Verhalten danach:** Anlegen, Umbenennen und Verschieben von Etagen/Räumen
  liefert bei einem bereits vergebenen Namen (ohne Groß-/Kleinschreibung) einen
  Konflikt (409) mit sprechender Meldung. Mandanten-Backups mit gleichnamigen
  Etagen/Räumen werden in Vorschau und Import mit Pfadangabe abgelehnt.
- Wie vor jedem Update: vollständiges Datenbank-Backup (`pg_dump`, siehe
  `BACKUP.md`) erstellen.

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

### Neue Umgebungsvariablen (Seed)

`npm run db:seed` bzw. `RUN_SEED=true` legen einen Demo-Admin und
Beispieldaten an. In Produktion (`NODE_ENV=production`) ist der Seed gesperrt
und läuft nur mit `SEED_ALLOW_PRODUCTION=true` **und** einem gesetzten, starken
`SEED_ADMIN_PASSWORD` (mind. 12 Zeichen, kein triviales Passwort); optional
`SEED_ADMIN_EMAIL` (Standard `admin@example.com`). Für die produktive
Erstinstallation ist weiterhin `bootstrap-admin` der vorgesehene Weg.

> **Strengere Startprüfungen:** Die API bricht den Start mit einer sammelnden
> Fehlermeldung ab, wenn `API_PORT` keine ganze Zahl zwischen 1 und 65535 ist,
> `JWT_ACCESS_TTL`/`JWT_REFRESH_TTL` nicht dem Format *Zahl + Einheit*
> (`ms|s|m|h|d|w`, z. B. `15m`, `7d`) entsprechen – reine Zahlen wie `900`
> werden abgelehnt – oder `AUDIT_RETENTION_DAYS` keine ganze Zahl ≥ 0 ist.
> Fehlende Pflicht-Secrets (`JWT_*_SECRET`, `NV_SECRET_KEY`) und – produktiv –
> Platzhalterwerte, zu kurze oder identische Secrets führen ebenfalls zum Abbruch.

---

## Hinweise zur Weiterentwicklung

- **Datenmodell ändern:** `apps/api/prisma/schema.prisma` anpassen, dann
  `npm run db:migrate` ausführen.
- **Prisma Studio** (DB im Browser ansehen): `npm run db:studio`.
- **Vor dem Commit:** `npm run lint:api`, `npm test` und
  `npm run typecheck --workspace apps/api` müssen grün sein (die CI prüft
  dasselbe). Neue reine Helfer bitte mit einer `*.spec.ts` daneben absichern.
- Das Backend ist auf `strict: true` umgestellt; DTO-Pflichtfelder werden mit
  `!` (definite assignment) deklariert, da class-validator sie zur Laufzeit füllt.
- Das Frontend liest die API-URL aus `VITE_API_URL` (in `.env`).
```
