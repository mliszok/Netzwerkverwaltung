# Backlog

Stand: 2026-10-14 (Projektversion 1.64.0)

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

- Zertifikat bzw. interne CA für den tatsächlichen Host bereitstellen.
- HTTPS-Variante in `docker-compose.prod.yml` aktivieren.
- Zertifikat auf den Clients als vertrauenswürdig verteilen.
- Login, Sitzungswiederherstellung und Logout über die produktive URL testen.

### Verbleibende Dependency-Findings beobachten

Die Prüfung vom 2026-10-14 meldet bei `npm audit --omit=dev` vier hohe
Paketbefunde, bei `npm audit` insgesamt vier hohe und 20 moderate Befunde;
kritische Meldungen gibt es im npm-Bericht nicht. Die hohen Meldungen betreffen
die Prisma-CLI-Kette (`mysql2`, `deepmerge-ts`, `@prisma/config`, `prisma`),
die moderaten Meldungen Entwicklungs- und Testwerkzeuge über `sprintf-js`.
Begründung und betroffene Einsatzwege stehen in
[`docs/DEPENDENCY-AUDIT.md`](docs/DEPENDENCY-AUDIT.md).

Offen:

- Auf kompatible Upstream-Fixes für die Prisma-CLI-Kette und die
  Entwicklungs-/Testwerkzeuge warten. PostgreSQL statt MySQL und die eigene
  Prisma-Konfiguration begrenzen die betroffenen Einsatzwege, beseitigen die
  Befunde aber nicht.
- Audit-Bericht und dokumentierte Ausnahmen nach jedem Paketupdate abgleichen.
  Kein `npm audit fix --force`: aktuell angebotene Lösungen enthalten
  inkompatible Downgrades auf Prisma 6, Jest 25 bzw. ts-jest 27.
- `npm audit --omit=dev` regelmäßig nachhalten; der Schritt läuft in der CI
  und ist dort bewusst nicht blockierend.

## P1 - Sicherheit und Betrieb

### Erweiterte Kontosicherheit

- Optionaler Account-Lockout oder progressive Verzögerung nach Fehlversuchen.
- Optional MFA, Passkeys oder LDAP/AD/SSO.
- Optional eine Sitzungsliste mit "alle Sitzungen abmelden". Das aktuelle
  Datenmodell verwaltet bewusst genau ein rotierendes Refresh-Token je Benutzer.

### Betriebsnachweise

- Verantwortlichkeiten und Fristen in `docs/DATENSCHUTZ.md` organisatorisch
  ausfüllen.
- Regelmäßigen Restore-Test und Zertifikatsablauf in den Betriebsprozess
  aufnehmen.
- Aufbewahrungsfristen mit Datenschutzbeauftragten bzw. Verantwortlichen
  verbindlich bestätigen.

## P2 - Bedienung, Wartbarkeit, Performance

### Oberfläche (Rest aus Paket 3)

- URL-State für weitere Filter (Status-/Typ-Filter in Listen), reactflow-
  Dark-Mode-Feinschliff.
- Sammelbearbeitung für weitere Stammdaten (VLANs seit v1.47 erledigt).
- Druckoptimierte Raum- und Übersichtsansichten weiter vervollständigen.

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

- **Nest-Standardlayout der Module**: Controller, Service und DTOs je Modul in
  eigene Dateien trennen. Die Voraussetzung ist seit v1.47 geschaffen (jeder
  Controller trägt `@AuditObject` ausdrücklich, alle Services sind exportiert);
  die Aufteilung selbst am besten modulweise, wenn ein Modul ohnehin größer
  angefasst wird.
- Verbleibende `any`-Stellen (Lint-Warnungen) abbauen.
- `roomListSelect` aus `devices.module.ts` und `outlets.module.ts` nach
  `locations/location-chain.include.ts` zusammenführen.

### Updates: GitHub Actions, Pakete und Container (Prüfung 2026-10-14)

Die gesamte Update-Thematik wird als eigenes Wartungspaket geplant. Die
Prüfung hat die Workflows, 76 direkte Paketreferenzen und die Lockdatei mit
offiziellen Release- und Registry-Angaben verglichen. Versionsangaben unten
sind der Prüfstand, kein Auftrag zum ungeprüften Übernehmen neuer Versionen.
Die tatsächlichen Container-Patchstände auf dem Produktionsserver wurden
nicht geprüft; aus dem npm-Audit folgt keine Sicherheitsbewertung der Images.

#### GitHub Actions und Deployment-Vorlagen (P1)

- **Docker-Actions auf Node.js 24 umstellen:** In `release.yml` umgesetzt:
  `build-push-action@v6 -> @v7` (aktuell 7.4.0),
  `login-action@v3 -> @v4` (4.6.0), `metadata-action@v5 -> @v6` (6.2.0),
  `setup-buildx-action@v3 -> @v4` (4.4.1),
  `setup-qemu-action@v3 -> @v4` (4.4.0). YAML-Prüfung und
  Release-Validierung bestanden; ein erfolgreicher Release-Build für
  AMD64/ARM64 bleibt abzuwarten. Die Warnung betrifft die Actions-Laufzeit;
  Anwendung und Build-Dockerfiles verwenden bereits Node 24.
- **CI-Artefakte:** `actions/upload-artifact@v4 -> @v7` (7.0.2) in
  `.github/workflows/ci.yml`; v4 verwendet noch Node 20. Vorhandene
  Mehrdatei-Uploads weiter als Archiv behandeln. GitHub-hosted Runner werden
  verwendet; die neuen Node-24-Actions benötigen mindestens Runner 2.327.1.
- **Übrige Actions:** `checkout@v7` (7.0.1), `setup-node@v7` (7.1.0),
  `download-artifact@v8` (8.0.1) und `attest-build-provenance@v4` (4.2.2)
  verwenden bereits die aktuelle Hauptversion. Bewegliche Hauptversions-Tags
  erhalten passende kleinere Releases ohne Änderung am Workflow.
- **QEMU:** Das explizite Image `docker.io/tonistiigi/binfmt:qemu-v10.2.3`
  beibehalten; die Action-Version und die Emulations-Image-Version sind
  getrennte Entscheidungen. Frühere `latest`-Images verursachten hängende
  ARM64-Builds.
- **QNAP Container Station:** `docker-compose.cs.yml` enthält noch feste
  API-/Web-Image-Tags und `APP_VERSION` 1.55.0. Auf die freigegebene
  Projektversion abstimmen und künftig im Release-Prozess auf Gleichstand
  prüfen; die Vorlage wird ins Installationspaket übernommen.

#### Kleinere Paketupdates innerhalb der bisherigen Versionsbereiche (P2)

| Paket(e) | Lockdatei-Prüfstand | Verfügbarer kompatibler Stand |
|---|---|---|
| `@nestjs/common`, `@nestjs/core`, `@nestjs/platform-express`, `@nestjs/testing` | 12.0.4 | 12.1.3 |
| `@nestjs/config` | 12.0.0 | 12.0.1 |
| `@nestjs/jwt` | 12.0.2 | 12.0.3 |
| `@nestjs/throttler` | 6.7.0 | 6.7.1 |
| `@mui/material`, `@mui/icons-material` | 9.4.0 | 9.5.0 |
| `vite` | 8.3.0 | 8.3.4 |
| `@vitejs/plugin-react` | 6.1.1 | 6.1.2 |
| `@tanstack/react-query` | 5.103.2 | 5.104.2 |
| `@xyflow/react` | 12.11.6 | 12.12.0 |
| `pg` | 8.23.0 | 8.23.1 |
| `net-snmp` | 3.29.1 | 3.29.2 |
| `@types/node` | 24.13.6 | 24.19.2 (bei Node-24-Typen bleiben) |
| `supertest` | 7.2.2 | 7.3.1 |
| `prettier` | 3.9.8 | 3.9.10 |
| `globals` | 17.12.0 | 17.13.0 |
| `typescript-eslint` | 8.70.0 | 8.71.2 |

Zusammengehörige Pakete gemeinsam aktualisieren (insbesondere NestJS und
MUI), Peer-Abhängigkeiten prüfen und anschließend Lint, Typprüfung, Build,
Unit-, API- und betroffene Browserabläufe ausführen. Die Versionsbereiche
erlauben diese Updates; ihre Laufzeitkompatibilität wurde noch nicht getestet.
Freigaben in `allowScripts` bei Versionswechseln von Paketen mit
Installationsskripten prüfen und gezielt erneuern.

#### Größere Versionssprünge und Typbereinigung

- **ESLint 9 -> 10 (P1):** 9.39.5 ist seit 2026-08-06 außerhalb des Supports.
  Verfügbar: `eslint` 10.12.0 und `@eslint/js` 10.0.1. Vorher die
  Kompatibilität von `eslint-plugin-jsx-a11y` 6.10.2 klären: dessen aktuelle
  Peer-Abhängigkeit erlaubt nur bis ESLint 9. React-Hooks, React-Refresh und
  aktuelles `typescript-eslint` unterstützen ESLint 10 bereits.
- **TypeScript 5.9.3 -> 7.0.2 (P2):** zurückgestellt, solange die
  Toolchain nicht kompatibel ist. `typescript-eslint` 8.71.2 unterstützt
  TypeScript `>=4.8.4 <6.1.0`, damit aktuell nicht TypeScript 7.
- **NestJS CLI/Schematics 11 -> 12 (P2):** verfügbar sind CLI 12.0.8 und
  Schematics 12.0.7. Schematics benötigt TypeScript >=6.0.0; gemeinsam mit
  einer geprüften TypeScript-/Lint-Umstellung planen. Die NestJS-Laufzeit
  ist bereits auf 12 und muss dafür nicht zurückgestuft werden.
- **`@types/supertest` 6.0.3 -> 7.2.1 (P2):** separater Typprüfungslauf
  zusammen mit Supertest; Änderungen an Test-Typen prüfen.
- **`@types/bcryptjs` (P2):** das Paket ist inzwischen ein überflüssiger
  Typ-Stellvertreter; `bcryptjs` liefert eigene Typen. Entfernung prüfen
  statt blind auf `@types/bcryptjs` 3.0.0 zu wechseln.
- **Prisma 7 -> 8 (P2, warten):** Prisma 7.10.0 beibehalten. Der Registry-Tag
  `latest` zeigt derzeit auf 8.0.0-rc.22, keine stabile Produktionsfreigabe.
  Ein späterer Sprung muss CLI, Client, PostgreSQL-Adapter, Migrationen und
  die offenen Audit-Befunde gemeinsam berücksichtigen.
- **npm 11.13.0 -> 12.2.0 (P2):** lokal möglich mit Node >=24.15.0;
  Installationsskript-Regeln und bestehende `allowScripts`-Freigaben zuerst
  prüfen. Lokales npm, CI-npm und das im Node-Image mitgelieferte npm sind
  getrennte Stände. Kein pauschales globales Update im Wartungspaket.

#### Container und Laufzeit

- **Node 24 (P2):** unterstützte LTS-Reihe beibehalten. Lokal 24.16.0,
  verfügbar 24.21.0. `node:24-alpine` erlaubt aktuelle 24er-Patches; bei
  einem Image-Neubau den tatsächlich bezogenen Stand kontrollieren. Node 26
  ist am Prüfdatum noch Current; ein Hauptversionswechsel ist nicht nötig.
- **PostgreSQL 16 (P2):** unterstützt bis 2028-11-09, aktuelle Minor-Version
  16.15. Laufenden DB-Stand prüfen und gegebenenfalls innerhalb der 16er-Reihe
  aktualisieren. PostgreSQL 18 ist verfügbar, aber kein notwendiger Sprung;
  ein Major-Upgrade braucht einen eigenen Backup-/Restore-/Migrationsplan.
- **nginx 1.31 (P2):** aktueller Stand 1.31.6. Das verwendete Tag
  `1.31-alpine` folgt Patchupdates; ausgeliefertes Image und Sicherheitsfixes
  kontrollieren. Ein neuer Build allein beweist noch nicht, dass er die
  aktuelle Basis bezogen hat.
- **Docker-CLI im Updater (P2, Kompatibilität zuerst):** bewusst
  `docker:27.5-cli`. Neuere Reihen, insbesondere 29, nicht ungeprüft
  übernehmen: ältere NAS-Kernel und `fchmodat2` waren ein konkretes
  Deployment-Problem. Trotz inzwischen verwendetem tar-Strom auf dem
  betroffenen QNAP-System testen, bevor die Festlegung aufgehoben wird.
- **Python, GitHub-CLI und Alpine-Pakete:** werden über `apk add` im
  Updater-Image bezogen; der Docker-27-Basisstand begrenzt die Paketquelle.
  Installierte Stände und Image-Sicherheitsbefunde separat prüfen. Ein
  npm-Audit deckt diese Komponenten nicht ab.

Quellen zum erneuten Prüfen:
[Docker-Actions](https://github.com/docker/build-push-action/releases),
[Upload Artifact](https://github.com/actions/upload-artifact/releases),
[ESLint-Support](https://eslint.org/version-support/),
[npm-Registry](https://registry.npmjs.org/),
[Node-Releases](https://nodejs.org/en/about/previous-releases),
[PostgreSQL-Support](https://www.postgresql.org/support/versioning/),
[nginx-Änderungen](https://nginx.org/en/CHANGES),
[npm 12](https://github.com/npm/cli/releases/tag/v12.2.0).

## P3 - Erweiterungen

### Updates aus einer eigenen Quelle (geplant, noch ohne Zeitplan)

Das GitHub-Repository soll künftig öffentlich werden; die Updates laufen dann
von dort. Anwender sollen das Repository aber auch klonen und ihre **eigenen**
Updates einspielen können. Dafür braucht die Oberfläche einen Umschalter
zwischen „offizielle Quelle" und „eigene Quelle" samt eigenem Token.

Was dazugehört:

- **Umschalter und Felder** in den Einstellungen (nur für Administratoren):
  Repository (`besitzer/name`), Registry und Namensraum sowie ein Token.
  Der Namensraum muss mitschaltbar sein: Die Images eines Klons liegen unter
  dem GHCR-Konto des Klons, nicht unter dem Original.
- **Speicherung des Tokens.** Heute stehen `GITHUB_REPOSITORY` und
  `GITHUB_RELEASE_TOKEN` in der `.env` und werden von nv-updater **beim Start**
  gelesen. Für eine Umstellung zur Laufzeit braucht es eine änderbare Quelle,
  etwa eine eigene Konfigurationsdatei neben der Statusdatei. Der Token gehört
  verschlüsselt abgelegt (wie die SNMP-Zugangsdaten über `NV_SECRET_KEY`), das
  Feld nur beschreibbar, nie zurückgeliefert, jede Änderung ins Audit-Log.
  Achtung: Damit wandert ein Zugang, der bisher nur auf dem Server lag, in die
  Anwendung. Ein übernommenes Administratorkonto könnte ihn setzen. Deshalb
  eng führen: Rolle ADMIN, erneute Passwortabfrage wie beim Update-Start.
- **Docker-Anmeldung.** Für private Images eines Klons muss auch der
  Registry-Login passen. Der liegt in `.docker-auth/config.json` auf dem
  Server und lässt sich aus der Oberfläche heraus nicht setzen. Entweder
  dokumentieren, dass dieser Schritt am Server bleibt, oder den Updater die
  Anmeldung aus dem hinterlegten Token selbst herstellen lassen.
- **Prüfungen anpassen.** `image-digests.json`, die Digest-Prüfung und die
  optionale Attestierung beziehen sich auf das jeweilige Repository. Bei einer
  eigenen Quelle greift die Attestierung des Originals nicht mehr; das muss
  entweder mitschalten oder klar abschaltbar sein.
- **Nach dem Öffentlichmachen:** Sind Repository und GHCR-Pakete öffentlich,
  braucht die offizielle Quelle weder Release-Token noch Docker-Login. Der
  Ablauf für Neuinstallationen wird dadurch deutlich kürzer; die Anleitung ist
  entsprechend zu straffen.
- **Absicherung gegen Fehlbedienung:** Beim Wechsel der Quelle vorher prüfen,
  ob dort überhaupt ein passender Release liegt, und deutlich anzeigen, aus
  welcher Quelle die Installation gerade versorgt wird.


### Netzwerk und Monitoring

- CDP-Unterstützung zusätzlich zu LLDP.
- SSH-Konfigurationsimport für Cisco, Aruba, UniFi und weitere Hersteller.
- Port- und VLAN-Import aus Switch-Konfigurationen.
- Monitoring-Anbindungen für PRTG, Zabbix, Checkmk oder LibreNMS.
- DHCP-/DNS-Import und -Export.

### Dokumentation und Governance

- Attachment-System für Rechnungen, Fotos und Datenblätter.
- Kommentare und Aufgaben an Ports, Geräten und Patchplänen.
- Erweiterter Change-Approval-Workflow.
- Granulare Rollen wie Standort-Admin, Auditor oder Nur-Export.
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
