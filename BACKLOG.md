# Backlog

Stand: 2026-10-16 (Projektversion 1.74.0)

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

### Verbleibende Dependency-Findings beobachten

Die Prisma-CLI-Kette wird seit 2026-10-15 durch gezielte Overrides für
`deepmerge-ts` 8.0.2 und `mysql2` 3.24.6 abgesichert. Prisma bleibt auf 7.10.0.
Die zuvor vier hohen produktiven Paketbefunde sind damit behoben. Offen
bleiben 20 moderate Meldungen für Entwicklungs- und Testwerkzeuge über
`sprintf-js`.
Begründung und betroffene Einsatzwege stehen in
[`docs/DEPENDENCY-AUDIT.md`](docs/DEPENDENCY-AUDIT.md).

Offen:

- Die temporären Overrides entfernen, sobald Prisma selbst korrigierte
  Versionen der beiden Pakete mitbringt; danach Audit, Konfigurationsladen
  und Migrationen erneut prüfen.
- Auf kompatible Upstream-Fixes für die Entwicklungs-/Testwerkzeuge warten.
- Audit-Bericht und dokumentierte Ausnahmen nach jedem Paketupdate abgleichen.
  Kein `npm audit fix --force`: aktuell angebotene Lösungen enthalten
  inkompatible Downgrades auf Prisma 6, Jest 25 bzw. ts-jest 27.
- `npm audit --omit=dev` regelmäßig nachhalten; der Schritt läuft in der CI
  und blockiert seit v1.67 neue hohe oder kritische Befunde.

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

- **Audit-Zuordnung von Patchfeld-Ports prüfen:** Einzelaktionen wie
  `ports/:portId/link` liefern einen Port zurück, erben aber den Objekttyp
  `PatchPanels`. Dadurch können Port-IDs im Verlauf eines gleich nummerierten
  Patchfelds auftauchen. Korrekte Objekt-/Elternzuordnung und gegebenenfalls
  den Umgang mit historischen Einträgen gesondert absichern.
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

### Updates: verbleibende Arbeiten (Prüfung 2026-10-15, v1.67.0)

Die kompatiblen Paketupdates, TypeScript 6.0.3, NestJS CLI/Schematics 12,
Supertest-Typen 7, npm 12.2.0 für CI/Images und die Node-24-Artifact-Action
sind umgesetzt. Die überflüssigen bcrypt-Typen wurden entfernt, React-Typen
vereinheitlicht und die Container-Station-Vorlage mit einer Versionsprüfung
abgesichert. Einzelstände und Nachweise stehen in
[`docs/DEPENDENCY-AUDIT.md`](docs/DEPENDENCY-AUDIT.md).

Offen bleiben ausschließlich die folgenden Entscheidungen oder externen Prüfungen:

- **ESLint 10 (P1):** `eslint-plugin-jsx-a11y@6.10.2` erlaubt weiterhin nur
  ESLint 3–9. ESLint 10.12.0 erst übernehmen, wenn das Plugin kompatibel ist
  oder ein gleichwertiger, geprüfter Ersatz der Barrierefreiheitsregeln
  vorliegt. ESLint 9.39.5 ist außerhalb des regulären Supports; keine
  erzwungene Peer-Auflösung und kein Entfernen der Zugänglichkeitsprüfung.
- **TypeScript 7 (P2):** TypeScript 6.0.3 und NestJS-Werkzeuge 12 sind jetzt
  eingeführt. `typescript-eslint@8.71.2` verlangt noch TypeScript <6.1;
  TypeScript 7.0.2 bleibt deshalb zurückgestellt.
- **Prisma 8 (P2):** `latest` zeigt auf 8.0.0-rc.23. Bis zu einer stabilen,
  geprüften Veröffentlichung bleiben CLI, Client und PostgreSQL-Adapter auf
  7.10.0. Die beiden Sicherheits-Overrides bleiben notwendig.
- **Testwerkzeuge (P2):** Für `sprintf-js <=1.1.3` gibt es weiterhin keinen
  veröffentlichten Fix. 20 abgeleitete moderate Befunde bleiben offen;
  keine Downgrades auf Jest 25 oder ts-jest 27.
- **Produktionscontainer (P1):** aktuelle Basen sind bezogen und geprüft:
  Node 24.22.0, nginx 1.31.7 und PostgreSQL 16.15. Die lokale bestehende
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
- **Lokale Werkzeuge (P2):** Auf diesem Rechner bleiben das global installierte
  Node 24.16.0 und npm 11.13.0 erhalten. Das Projekt verlangt Node >=24.15.0;
  npm 12.2.0 kann ohne globales Update über `npx --yes npm@12.2.0` verwendet
  werden. CI und Image-Builds richten npm 12.2.0 ausdrücklich ein.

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

- CDP ergänzt LLDP ab v1.73: gemeinsame SNMP-Erkennung, Quellenanzeige,
  Zusammenführung eindeutig identischer Meldungen und konservativer Soll/Ist-Abgleich
  bei Teilfehlern. Protokollauswertung und Abläufe sind mit Testdaten geprüft;
  die Funktionsprüfung an realen Geräten im eigenen Netz bleibt ein Betriebsnachweis.
- SSH-Konfigurationsimport für Cisco, Aruba, UniFi und weitere Hersteller.
- Offline-Port-/VLAN-Import ab v1.74: Cisco IOS/IOS-XE, Aruba AOS-S/HP und
  AOS-CX, LANCOM-Switches (LCOS SX), Sophos-CS-Switches sowie SFOS-VLANs
  aus XG/XGS-Exports. Mit Vorschau, ausdrücklicher Portzuordnung und atomarer
  Übernahme. Grenzen: [Konfigurationsimport](docs/KONFIGURATIONSIMPORT.md).
  Offen bleibt der Betriebsnachweis mit realen Exporten der eingesetzten
  Modell-/Firmwarestände; weitere Syntax nur anhand konkreter Beispiele ergänzen.
- Monitoring-Anbindungen für PRTG, Zabbix, Checkmk oder LibreNMS.
- DHCP-/DNS-Import und -Export.

### Dokumentation und Governance

- Anhänge sind bereits über das gemeinsame Ressourcen-System vorhanden;
  zusätzliche Dateitypen oder größere Limits erst bei konkretem Bedarf prüfen.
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
