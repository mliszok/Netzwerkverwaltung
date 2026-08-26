# Netzwerkverwaltung – Netzwerkdokumentation & Patchmanagement

Webbasierte, mandantenfähige Plattform zur Dokumentation von Netzwerkhardware,
Verkabelung, VLANs, IP-Adressräumen und Patchverbindungen. Ein vollständiges
Monorepo (NestJS + PostgreSQL + React) rund um die durchgängige Verbindungskette

```
Switch-Port → Patchfeld → Datendose → Endgerät
```

inklusive grafischer Switch- und Rack-Ansicht, IPAM, globaler Suche, Dashboard
mit Konsistenzprüfung, automatischer Topologieerkennung (LLDP via SNMP),
Erreichbarkeitsprüfung, Backup und rollenbasierter Authentifizierung (JWT + RBAC).

> 📘 **Entwicklung:** [INSTALL.md](INSTALL.md) ·
> 🚀 **Produktivinstallation:** [docs/INSTALLATION.md](docs/INSTALLATION.md) ·
> 🐳 **Docker & Portainer:** [docs/INSTALLATION-DOCKER-PORTAINER.md](docs/INSTALLATION-DOCKER-PORTAINER.md) ·
> 📗 **Benutzeranleitung:** [BENUTZERANLEITUNG.md](BENUTZERANLEITUNG.md) ·
> 💾 **Backup/Restore:** [BACKUP.md](BACKUP.md) ·
> 🔌 **Topologie-Konzept:** [KONZEPT-TOPOLOGIE.md](KONZEPT-TOPOLOGIE.md)

---

## Technologie

| Bereich      | Stack                                                        |
| ------------ | ----------------------------------------------------------- |
| Frontend     | React 18, TypeScript, Vite, Material UI, Zustand, React Query |
| Backend      | NestJS 11, TypeScript, Prisma ORM                            |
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
| Node.js        | ≥ 20 LTS      | Laufzeit für API & Frontend (inkl. npm)|
| Git            | aktuell       | Repository klonen                      |
| PostgreSQL     | 16            | Datenbank – per Docker oder nativ      |
| Docker         | aktuell (opt.)| einfachster Weg für PostgreSQL         |

Prüfen mit `node -v` · `npm -v` · `git --version` · `docker -v`.

### Einrichtung

Im Projektverzeichnis (`Netzwerkverwaltung/`):

```powershell
# 1) .env aus Vorlage erstellen
Copy-Item .env.example .env

# 2) Abhaengigkeiten installieren (installiert API + Web ueber Workspaces)
npm install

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

## Tests

End-to-end-Tests (Jest + Supertest) sichern die kritischen Mechanismen ab:
Auth/RBAC, Mandanten-Isolation und die automatische Port-Status-Ableitung.
Sie laufen gegen eine **eigene Testdatenbank** (`.env.test`), die Dev-Daten
bleiben unberührt.

```powershell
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
- ✅ Grafische Switchansicht mit farbcodierten Ports + Hover-Details
- ✅ Verbindungskette in „3 Klicks" (anklickbar, bidirektional navigierbar)
- ✅ Globale Suche (Switch, Port, VLAN, Raum, Dose, IP, MAC, Seriennummer)
- ✅ Dashboard mit Kennzahlen + automatischer Konsistenzprüfung
- ✅ Änderungshistorie / Auditlog (zentral über alle CRUD, eigene „Änderungen"-Seite mit Filtern & Diff)
- ✅ Datendosen als „defekt" markierbar (Status, Filter, Dashboard-KPI, Sperre für Neuzuordnung)
- ✅ Dark/Light Mode, responsives Layout
- ✅ Vollständige Verwaltungs-UIs (Anlegen/Bearbeiten/Löschen) für alle Stammdaten
- ✅ Mandantenfähigkeit (Multi-Tenancy) inkl. Umschalter und Standard-Mandant
- ✅ Port-Verkabelung + Direktanschluss von Geräten; automatischer Port-Status
- ✅ Einstellungen: eigenes Konto, Benutzer- und Mandantenverwaltung
- ✅ Dokumenten-Export (Portliste & Patchplan als CSV/Excel/PDF)
- ✅ e2e-Testsuite (Jest) + CI (GitHub Actions)
- ✅ Grafische Rack-Editoransicht (Drag & Drop, mit Höheneinheiten)
- ✅ Sonstige Rack-Geräte (Firewall/USV/…) mit farbigen Kategorien
- ✅ QR-Code-Etiketten (Switches/Dosen/Geräte/Racks) mit Deep-Link & Druckansicht
- ✅ Patchplanung (Entwurf → Genehmigt → Umgesetzt) – optionales Tool, pro Mandant aktivierbar
- ✅ IPAM: Subnetze mit zur Laufzeit abgeleiteter IP-Belegung
- ✅ TCP-Erreichbarkeitsprüfung (kein ICMP) für Geräte/Switches
- ✅ CSV-Import (Endgeräte) und Mandanten-Backup als JSON (+ Voll-Backup via `pg_dump`, siehe [BACKUP.md](BACKUP.md))
- ✅ SNMP-Konfiguration je Switch und als Mandanten-Standard (Secrets verschlüsselt)
- ✅ Automatische Topologieerkennung über LLDP via SNMP (Uplink-Vorschläge mit Review)
- ✅ Grafische React-Flow-Topologie und Soll/Ist-Abweichungsreport
- ✅ DSGVO-Selbstauskunft und Benutzer-Anonymisierung

## Dokumentation

- [BACKLOG.md](BACKLOG.md) – Arbeits-Backlog (Sicherheit, DSGVO, UX, Betrieb)
- [BACKUP.md](BACKUP.md) – Datensicherung, Restore, Backup-Matrix
- [docs/DATENSCHUTZ.md](docs/DATENSCHUTZ.md) – DSGVO-Betriebskonzept (VVT, TOM, Betroffenenrechte)
- [docs/DEPENDENCY-AUDIT.md](docs/DEPENDENCY-AUDIT.md) – Abhängigkeits-Audit & Ausnahmen

## Roadmap (laut Spezifikation, noch offen)

Ausführlicher Arbeits-Backlog: [BACKLOG.md](BACKLOG.md).

- Konfigurationsimport per SSH für Cisco/Aruba/UniFi u. a.
- CDP-Unterstützung (zusätzlich zu LLDP) bei der Topologieerkennung
- HTTPS-Zertifikat und -Aktivierung in der konkreten Zielumgebung
- Monitoring-Integration (PRTG/Zabbix/Checkmk/LibreNMS)

---

## Hinweise zur Weiterentwicklung

- **Datenmodell ändern:** `apps/api/prisma/schema.prisma` anpassen, dann
  `npm run db:migrate` ausführen.
- **Prisma Studio** (DB im Browser ansehen): `npm run db:studio`.
- Das Frontend liest die API-URL aus `VITE_API_URL` (in `.env`).
```
