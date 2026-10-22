# Backlog

Stand: 2026-10-22 (Projektversion 1.77.1)

Dieser Backlog enthält nur noch offene Arbeiten. Die ursprüngliche
Vollanalyse vom 2026-06-29 bleibt unter
[`docs/BACKLOG-2026-06-29.md`](docs/BACKLOG-2026-06-29.md) erhalten; die
Projektanalyse vom 2026-09-17 (Technik, Oberfläche, Abläufe) mit den
Paketen 0–3 steht in [`docs/ANALYSE-2026-09-17.md`](docs/ANALYSE-2026-09-17.md),
die Entscheidungsvorlage zu den Restpunkten (mit Schwellenwerten) in
[`docs/ENTSCHEIDUNG-2026-09-21.md`](docs/ENTSCHEIDUNG-2026-09-21.md).

## Prioritäten

- **P0:** Vor oder während der produktiven Inbetriebnahme erledigen.
- **P1:** Hoher Wert für Sicherheit, Betrieb oder Stabilität.
- **P2:** Bedienung, Wartbarkeit und Automatisierung.
- **P3:** Produkt- und Integrationsausbau.

## P0 - Produktiver Betrieb

### HTTPS in der Zielumgebung aktivieren

Die Anwendung enthält bereits `apps/web/nginx.https.conf`, Security-Header,
HTTP-zu-HTTPS-Redirect und die Zertifikatsanleitung. Ab v1.41 wird das
Refresh-Cookie über HTTPS automatisch mit `Secure` gesetzt.

Offen:

- Auf Benutzerwunsch zurückgestellt; kein Bestandteil der aktuellen Umsetzung.
- Zertifikat bzw. interne CA für den tatsächlichen Host bereitstellen.
- HTTPS-Variante in `docker-compose.prod.yml` aktivieren.
- Zertifikat auf den Clients als vertrauenswürdig verteilen.
- Login, Sitzungswiederherstellung und Logout über die produktive URL testen.

### Dependency-Audits fortführen

Erneut geprüft am 2026-10-20: Prisma, Client und PostgreSQL-Adapter sind lokal
auf 7.10.1 aktualisiert. Die CLI bringt die korrigierten Unterabhängigkeiten
`deepmerge-ts` 8.0.2 und `mysql2` 3.24.4 selbst mit; die beiden temporären
Overrides sind entfernt. Vitest/SWC ersetzt nun auch im regulären Testweg
Jest und ts-jest; damit entfällt die bisherige Kette zu `sprintf-js`.
Der produktive und der vollständige Audit sind ohne Befund.
Begründung und betroffene Einsatzwege stehen in
[`docs/DEPENDENCY-AUDIT.md`](docs/DEPENDENCY-AUDIT.md).

Offen:

- Bei künftigen Prisma-Updates den produktiven Audit, das Laden der
  Konfiguration, Client-Generierung und Migrationen erneut prüfen.
- Audit-Bericht und dokumentierte Ausnahmen nach jedem Paketupdate abgleichen.
  Keine inkompatiblen Paketwechsel mit `npm audit fix --force` erzwingen.
- `npm audit --omit=dev` regelmäßig nachhalten; der Schritt läuft in der CI
  und blockiert seit v1.67 neue hohe oder kritische Befunde.
- Der vollständige Audit einschließlich Entwicklungs-/Testwerkzeugen läuft
  jetzt in CI und Release-Prüfung; neue Befunde ab Moderate blockieren.

## P1 - Sicherheit und Betrieb

### Erweiterte Kontosicherheit

- Sitzungsverwaltung, sofortiger Token-Widerruf, zunehmende Anmeldepausen,
  Admin-Entsperrung und Sicherheitsereignisse sind ab v1.68 umgesetzt.
  MFA und OIDC/SSO sind bereits vorhanden.
- Optional verbleiben Passkeys und eine direkte LDAP/AD-Anbindung.
- Die neuen Sicherheitsereignisse und Anmeldepausen im laufenden Betrieb
  regelmäßig prüfen; Aufbewahrung und Proxy-Konfiguration sind in INSTALL.md beschrieben.

### Betriebsnachweise

- Restore-Nachweis auf dem NAS und organisatorische Freigaben wurden am
  2026-10-16 vom Betreiber als erledigt bestätigt. Skript und Prüfplan:
  [`docs/BETRIEBSPRUEFUNG.md`](docs/BETRIEBSPRUEFUNG.md).
- Die wiederkehrenden Betriebsprüfungen nach dem bestätigten internen
  Prüfplan fortführen. Zertifikatsprüfungen beginnen erst mit Einführung von HTTPS.

## P2 - Bedienung, Wartbarkeit, Performance

### Oberfläche (Rest aus Paket 3)

- URL-Filter für Endgeräte, Datendosen, Racks, Netzwerkgeräte, Patchfelder,
  Infrastruktur und Patchpläne sowie Topologie-Darkmodus sind ab v1.69 umgesetzt.
- Sammelbearbeitung für Datendosen (Funktionsstatus/Beschreibung), Racks und
  Patchfelder (Beschreibung) ab v1.70; VLANs und Endgeräte bereits vorhanden.
  Weitere Felder nur bei konkretem Bedarf und geeigneter Konfliktprüfung ergänzen.
- Raum- und Übersichtsansichten sind ab v1.69 druckoptimiert. Weitere
  Sonderansichten bei konkretem Bedarf ergänzen.

### Performance bei Wachstum (Analyse 1.3) – bewusst zurückgestellt

Seit v1.47 sind die Antworten komprimiert (gzip) und die Listen für Endgeräte
und Datendosen schlank (`select`). Die folgenden Punkte lohnen sich erst ab den
genannten Größen; Begründung in `docs/ENTSCHEIDUNG-2026-09-21.md`.

- **Cursor-Pagination bzw. Virtualisierung** für große Listen: ab etwa
  50.000 Zeilen je Liste. Wäre eine inkompatible Änderung der Listen-Endpunkte.
- **Volltextsuche mit `pg_trgm`** (GIN-Index): ab etwa 200.000 Zeilen je
  durchsuchter Tabelle.
- **TTL-Cache für den Mandanten-Lookup im `TenantGuard`:** der Lookup läuft
  über den Primärschlüssel und kostet unter einer Millisekunde; ein Cache
  würde das Sperren eines Mandanten verzögern.

### Wartbarkeit (Analyse 1.4)

- **Audit-Zuordnung von Patchfeld-Ports umgesetzt:** Neue Einzelaktionen gehören zum Eltern-Patchfeld; eindeutige historische Portaktionen werden gesondert gekennzeichnet und bei vorhandener Elternzuordnung im passenden Verlauf berücksichtigt. Mehrdeutige Altbestände werden nicht geraten.
- **Nest-Standardlayout der großen Module**: Netzwerkgeräte (`switches`) und
  Patchfelder sind ab v1.72 in Controller, Service und DTOs aufgeteilt. Routen,
  Validierung, Rollen und Audit-Objekttypen bleiben erhalten; drei zusätzliche
  API-Regressionstests sichern verschachtelte Eingaben und Bulk-Auditierung ab.
  Topologie ist bei der CDP-Erweiterung ab v1.73 ebenfalls aufgeteilt.
  Import ist mit dem Konfigurationsimport ab v1.74 ebenfalls aufgeteilt.
  Weitere große Module bei fachlichen Änderungen prüfen; kleine Module
  benötigen keinen rein formalen Umbau.
- API-Lint ist aktuell ohne Fehler und Warnungen. Die ausdrücklich begründete
  `any`-Grenze beim Einlesen generischer Backup-Zeilen bleibt bestehen; neue
  untypisierte Stellen vermeiden und bei fachlichen Änderungen gezielt prüfen.
- Die gemeinsame schlanke Standortabfrage für Geräte- und Dosenlisten liegt
  ab v1.70 in `locations/location-chain.include.ts`.

### Updates: verbleibende Arbeiten (erneute Prüfung 2026-10-20)

Die kompatiblen Paketupdates, TypeScript 6.0.3, NestJS CLI/Schematics 12,
Supertest-Typen 7, npm 12.2.0 für CI/Images und die Node-24-Artifact-Action
sind umgesetzt. Die überflüssigen bcrypt-Typen wurden entfernt, React-Typen
vereinheitlicht und die Container-Station-Vorlage mit einer Versionsprüfung
abgesichert. Einzelstände und Nachweise stehen in
[`docs/DEPENDENCY-AUDIT.md`](docs/DEPENDENCY-AUDIT.md).

Die erneute Kompatibilitätsprüfung auf Basis von v1.75.1 übernimmt lokal
Prisma 7.10.1, NestJS 12.2.0, Nest-CLI/Schematics 12.0.9, React Query 5.104.5
und typescript-eslint 8.72.0. Prisma ersetzt die bisherigen Sicherheits-
Overrides durch eigene korrigierte Abhängigkeiten. Die globale Node-/npm-
Installation und die Container auf dem NAS werden dabei nicht verändert.

ESLint 10.13.0 ist ebenfalls lokal eingeführt: Der kompatible A11y-Fork
behält alle 31 aktiven Regeln. Eine ergänzende Autofokus-Regel erhält das
bisherige Verhalten einschließlich dynamischer MUI-Ausdrücke; eigene
Regressionstests laufen auch in CI und Release-Prüfung. API- und Web-Lint
sind ohne Fehler oder Warnungen. Vite und sein YAML-2-Peer sind ausdrücklich
auch im Root als gemeinsam benötigte Web-/Testwerkzeuge angegeben; der
Paketbaum ist konfliktfrei.

Vitest 5.0.5 mit SWC ist nach dem vollständigen Piloten als regulärer
Testweg eingeführt. Unit- und API-Befehle prüfen vor jedem Lauf separat
die Typen aller API-, Prisma- und Testquellen. Mocks, Timer, Nest-/DTO-
Metadaten und die bisherigen Testzeitgrenzen bleiben abgesichert. Jest,
ts-jest und die alte `sprintf-js`-Kette sind aus dem Lockfile entfernt.

Offen bleiben ausschließlich die folgenden Entscheidungen oder externen Prüfungen:

- **TypeScript 7 (P2):** TypeScript 6.0.3 und NestJS-Werkzeuge 12 sind jetzt
  eingeführt. Auch `typescript-eslint@8.72.0` verlangt noch TypeScript <6.1;
  TypeScript 7.0.2 bleibt deshalb zurückgestellt. Die frühere ts-jest-Grenze
  entfällt mit dem Wechsel zu Vitest.
- **Prisma 8 (P2):** `latest` zeigt auf 8.0.0-rc.23. Bis zu einer stabilen,
  geprüften Veröffentlichung bleiben CLI, Client und PostgreSQL-Adapter auf
  7.10.1. Die beiden Sicherheits-Overrides sind damit nicht mehr notwendig.
- **Produktionscontainer (P1):** aktuelle Basen sind bezogen und geprüft:
  Node 24.22.1 (Sicherheitsupdate vom 21.10.2026), nginx 1.31.7 und PostgreSQL 16.15. Die lokale bestehende
  Entwicklungsdatenbank läuft noch auf 16.14 und wurde nicht angefasst.
  Backup/Restore wurde am 2026-10-16 vom Betreiber bestätigt. Produktionsstände
  auf dem NAS separat erfassen und ausstehende Containerupdates im
  Wartungsfenster durchführen. Ein Image-Pull allein
  aktualisiert keinen laufenden Container. PostgreSQL 16 beibehalten;
  ein Major-Sprung auf 18 braucht einen eigenen Migrationsplan.
- **Updater/NAS (P2):** Alpine-Pakete werden innerhalb der bestehenden Reihe
  aktualisiert (geprüft: Alpine 3.21.8, Python 3.12.15, GitHub-CLI 2.63.0).
  Docker-CLI 27.5.1 bleibt wegen der bekannten Kernel-/fchmodat2-Probleme
  erhalten. Eine neuere Docker-CLI oder Alpine-Hauptversion muss auf dem
  betroffenen QNAP-System geprüft werden; die bisherige Reihe rechtzeitig
  vor Supportende ablösen.
- **Release für AMD64/ARM64 (P1):** lokale Image-Builds prüfen nur die lokale
  Architektur. Der GitHub-Release-Lauf und der QNAP-Funktionstest bleiben
  gesonderte Nachweise. QEMU bleibt auf `qemu-v10.2.3`; kein Wechsel auf
  `latest`. Docker-Builds beziehen ihre Basisimages jetzt ausdrücklich neu.
- **Lokale Werkzeuge (P2):** Die lokale Node-Installation ist mit ausdrücklicher
  Freigabe auf den Sicherheitsstand 24.22.1 aktualisiert. Das Projekt verlangt
  die 24er-LTS-Reihe ab 24.22.1;
  npm 12.2.0 kann ohne globales Update über `npx --yes npm@12.2.0` verwendet
  werden. CI und Image-Builds richten npm 12.2.0 ausdrücklich ein.

## P3 - Erweiterungen

### Updates aus einer eigenen Quelle

Umgesetzt im Backlogpaket vom 19.10.2026: Administratoroberfläche für offizielle
und eigene Quelle, verschlüsselter GitHub-Token, erneute Passwortbestätigung,
Quell-/Releaseprüfung vor dem Speichern, Herkunftsanzeige und passende
Digest-/Attestierungsprüfung. Die Docker-Anmeldung für private Images bleibt
am Server. [Bedienung und Grenzen](docs/BACKLOG-1-8-BEDIENUNG.md).
Die Veröffentlichung und Installation dieses Pakets ist ein eigener Schritt.
Das tatsächliche Öffentlichmachen von Repository und Images erfolgt durch
den Betreiber; daraus ergibt sich kein automatischer Wechsel der Sichtbarkeit.

### Netzwerk und Monitoring

- CDP ergänzt LLDP ab v1.73: gemeinsame SNMP-Erkennung, Quellenanzeige,
  Zusammenführung eindeutig identischer Meldungen und konservativer Soll/Ist-Abgleich
  bei Teilfehlern. Protokollauswertung und Abläufe sind mit Testdaten geprüft;
  die Funktionsprüfung an realen Geräten im eigenen Netz bleibt ein Betriebsnachweis.
- SSH-Konfigurationsimport umgesetzt: fester Lesebefehl, gepinnter Hostschlüssel, verschlüsselte zeitlich begrenzte Abrufe und bestehende Vorschau/Übernahme. Hersteller- und Firmwaregrenzen bleiben ausdrücklich dokumentiert.
- Offline-Port-/VLAN-Import ab v1.74: Cisco IOS/IOS-XE, Aruba AOS-S/HP und
  AOS-CX, LANCOM-Switches (LCOS SX), Sophos-CS-Switches sowie SFOS-VLANs
  aus XG/XGS-Exports. Mit Vorschau, ausdrücklicher Portzuordnung und atomarer
  Übernahme. Grenzen: [Konfigurationsimport](docs/KONFIGURATIONSIMPORT.md).
  Offen bleibt der Betriebsnachweis mit realen Exporten der eingesetzten
  Modell-/Firmwarestände; weitere Syntax nur anhand konkreter Beispiele ergänzen.
- Monitoring-Anbindungen für PRTG, Zabbix, Checkmk und LibreNMS umgesetzt: lesender Abruf, ausdrückliche Zuordnung, Feldhoheit, Vorschau und Beobachtungen mit Zeitstempel. Keine automatische periodische Synchronisation.
- DHCP-/DNS-Dateiimport und -export umgesetzt: CSV, BIND-A und statische ISC-DHCP-Reservierungen mit Vorschau, Konflikten und Änderungsprüfung.

### Dokumentation und Governance

- Anhänge sind bereits über das gemeinsame Ressourcen-System vorhanden;
  zusätzliche Dateitypen oder größere Limits erst bei konkretem Bedarf prüfen.
- Kommentare und Aufgaben an Ports, Geräten und Patchplänen umgesetzt, mit Autor, Zuständigkeit, Fälligkeit und Bearbeitungsstatus.
- Optionaler Change-Approval-Workflow umgesetzt: Administratoraktivierung je Mandant, sämtliche Dokumentationsmutationen, unabhängige Genehmigung, Inhalts-/Versionsprüfung und einmalige atomare Ausführung.
- Standortverwaltung, Auditor und Nur-Export umgesetzt. Standortverwaltung liest den gesamten zugewiesenen Mandanten und bearbeitet nur zugewiesene Standorte; beide Verbindungsseiten werden geprüft.
- API-Tokens mit Scopes für Automatisierungen.

## Seit der Vollanalyse abgeschlossen

### Letzte Restpunkte (v1.51)

- Zeitgesteuerte Topologie-Scans je Mandant (Intervall 1–168 Stunden); erkannte
  Soll/Ist-Abweichungen erscheinen in der Konsistenzprüfung und im Audit-Log.
  Bewusst ohne E-Mail-Versand — es gibt keine Mail-Infrastruktur, und ein
  stillschweigend im Spam gelandeter Alarm wäre schlechter als keiner.
- Benannte, serverseitig gespeicherte Ansichten auf allen Listenseiten,
  je Benutzer und Mandant.
- Rack-Fotos im Mandanten-Backup; das Backup ist dafür eine ZIP-Datei
  geworden, reines JSON bleibt importierbar.

### Restpunkte aus der Entscheidungsvorlage 2026-09-21 (v1.47)

- Sammelbearbeitung für VLANs (Farbe, Beschreibung) in der Oberfläche.
- Tabellenmodus „Portliste bearbeiten" mit Probelauf
  (`PATCH /switches/:id/ports`, Werte je Port).
- Serverseitige „erledigt"-Häkchen in der Patchplan-Arbeitsliste (nur
  genehmigte Pläne, mit Name und Zeitpunkt).
- Deep-Link auf einen Patchfeld-Port (`/patchpanels/:id?port=<Portnummer>`),
  QR-Etiketten je Port.
- Eindeutige Etagen- und Raumnamen je Gebäude bzw. Etage (Migration benennt
  vorhandene Dubletten mit `-<id>` um).
- gzip im nginx, MAC-Erkennung der Suche (IP-Adressen lösen keine MAC-Suche
  mehr aus, MAC-Abfragen begrenzt), schlanke Listen für Endgeräte und
  Datendosen, Verkabelungsfeld lädt Listen erst bei Bedarf.
- Bereits mit v1.46 erledigt und hier nur nachgetragen: Web-Lint und
  Prisma-Drift-Check in der CI, `strict: true` in der API, Aufräumer für
  hängende Topologie-Scans, Rollenprüfung gegen die Datenbank je Request.

### Analyse 2026-09-17, Pakete 0–3 (v1.44–v1.45)

- **Paket 0 – Sofort-Fixes:** Mandantenfilter im Dashboard-Audit und im
  Objekt-Verlauf, SNMP-Secrets (`*Enc`) aus allen Antworten entfernt,
  Kontrastfarben für Gelb/Orange, `'' → null` beim Leeren von Textfeldern,
  Konsistenz-Fehlalarm „Gerät ohne Datendose" bei Direktanschluss behoben,
  Lösch-Bestätigung mit Auswirkungsliste für Standorte.
- **Paket 1 – Technische Härtung:** Index- und Unique-Migration
  (`tenantId`/FK-Indizes, Hostname je Mandant, Datendosen-Bezeichnung je Raum,
  Subnetz-CIDR), gecachter scrypt-Schlüssel, Transaktionen für Switch-Anlage
  und Patchplan-Umsetzung mit Vorprüfung (`POST /patchplans/:id/check`),
  Port-Status-Recompute beim Löschen von Datendose/Patchfeld/VLAN,
  Query-Parameter-Validierung, Letzter-Administrator-Schutz,
  Reachability nur für gültige IPv4 ohne Loopback, ESLint 9 (Flat Config,
  typescript-eslint, react-hooks, jsx-a11y) für API und Web.
- **Paket 2 – UI-Fundament:** `QueryState`/`PageSkeleton`/`EmptyState`,
  `PageHeader` mit Breadcrumbs, `EntityLink`, `FormDialog` mit Enter-Submit,
  `ConfirmDialog`, `useCrudDialog`, Query-Key-Factory mit `staleTime`,
  globaler Mutations-Fehlerkanal (Toast), ErrorBoundary-Reset je Route,
  Theme mit zentralen Status-/Flächenfarben (Light-Mode-Inseln beseitigt),
  MUI-Icons statt Emoji, Settings-Tabs als eigene Chunks mit `?tab=`,
  `aria-label`/`aria-pressed`/`aria-expanded` durchgängig,
  Dark-Mode-Start nach `prefers-color-scheme`, „Zuletzt geöffnet".
- **Paket 3 – Abläufe:** Port-Editor (Name/Beschreibung/Speed/Duplex) mit
  Vor/Zurück und Pfeiltasten, Namensschema wählbar + „Ports umbenennen",
  Mehrfachauswahl (Shift/Strg, Bereich) mit Sammelaktion (`PATCH /ports/bulk`),
  freie HE beim Anlegen (`GET /racks/:id/free-slots`), Patchen vom Patchfeld
  aus + Bulk-Patch 1:1 mit Probelauf, „Datendosen zuordnen" nach dem Anlegen,
  Inline-„+ Neu" für Raum und Datendose, Onboarding-Checkliste,
  Mehrfachanlage Etagen/Räume (`/floors/bulk`, `/rooms/bulk`),
  Gerät ↔ Switch-Port im Geräteformular (exklusiv, belegte Ports gesperrt),
  IP-Lookup + „Nächste freie", Gerät aus IP-Reservierung, Patchplan mit
  Belegung in Dropdowns, „In Patchplan aufnehmen", Druck-Arbeitsliste,
  Suche um Racks/Rack-Geräte/Subnetze/Reservierungen/Gebäude/Etagen erweitert,
  Verbindungs- und Datendosen-Import per CSV mit Probelauf, Backup mit
  IP-Reservierungen und Strukturprüfung, Terminologie-Glossar durchgezogen,
  Benutzeranleitung aktualisiert.

### Frühere Sprints

- P0-Tenant-Isolation und produktive Secret-Pflicht (v1.19).
- HTTPS-Konfiguration und nginx-Security-Header (v1.20).
- Dependency-Upgrade und dokumentierte Ausnahmen (v1.20.1/v1.21.1).
- Token-Invalidierung bei sicherheitskritischen Benutzeränderungen (v1.21).
- Passwort-Policy, Import-Härtung, Audit-Retention und Backup-Matrix
  (v1.22-v1.25).
- Health, Datenqualität, geführte Imports und Observability (v1.26-v1.31).
- Responsive UI, Rollen-Patterns, VLAN-Details, Geräte-Lifecycle,
  IP-Reservierungen, Sammelbearbeitung und QR-Scan (v1.32-v1.38).
- React-Flow-Topologie und Soll/Ist-Abweichungsreport (v1.11/v1.39).
- DSGVO-Selbstauskunft und Anonymisierung (v1.40).
- Rotierendes HttpOnly-/Secure-/SameSite-Refresh-Cookie; Access-Token nur im
  Arbeitsspeicher (v1.41).
- Versionshistorie in der App und sicherer Web-Updater (v1.42/v1.43).
