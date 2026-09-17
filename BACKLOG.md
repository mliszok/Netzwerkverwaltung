# Backlog

Stand: 2026-09-18 (v1.45)

Dieser Backlog enthält nur noch offene Arbeiten. Die ursprüngliche
Vollanalyse vom 2026-06-29 bleibt unter
[`docs/BACKLOG-2026-06-29.md`](docs/BACKLOG-2026-06-29.md) erhalten; die
Projektanalyse vom 2026-09-17 (Technik, Oberfläche, Abläufe) mit den
Paketen 0–3 steht in [`docs/ANALYSE-2026-09-17.md`](docs/ANALYSE-2026-09-17.md).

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

Die aktuell nicht ohne Regression behebbaren Findings sind in
[`docs/DEPENDENCY-AUDIT.md`](docs/DEPENDENCY-AUDIT.md) dokumentiert.

Offen:

- `multer`-Fix über `@nestjs/platform-express` übernehmen, sobald verfügbar.
- `exceljs` mit aktualisiertem `uuid` übernehmen, sobald verfügbar.
- `npm audit --omit=dev` regelmäßig und in der CI nachhalten.

## P1 - Sicherheit und Betrieb

### Qualitätssicherung in der CI

- **Web-Lint in der CI:** `npm run lint:web` läuft seit v1.45 lokal fehlerfrei
  (0 Fehler, 0 Warnungen); der Schritt fehlt noch in
  `.github/workflows/ci.yml` (dort ist er bewusst auskommentiert).
- Prisma-Drift-Check (`prisma migrate diff`) als CI-Schritt.

### Datenintegrität (Rest aus der Analyse 2026-09-17, Abschnitt 1.2)

- **Unique-Constraints für Etagen- und Raumnamen** je Gebäude bzw. Etage
  (bisher nur applikativ; die Mehrfachanlage erzeugt sonst still Dubletten).
- **Rack-Fotos im Mandanten-Backup** (Export/Import von `rackPhoto`, aktuell
  ausdrücklich ausgenommen, siehe Hinweis im Sicherung-Reiter und `BACKUP.md`).
- Zeitgesteuerter Aufräumer für hängende Topologie-Scans (`RUNNING` nach
  Prozessabbruch).

### Erweiterte Kontosicherheit

- Optionaler Account-Lockout oder progressive Verzögerung nach Fehlversuchen.
- Optional MFA, Passkeys oder LDAP/AD/SSO.
- Optional eine Sitzungsliste mit "alle Sitzungen abmelden". Das aktuelle
  Datenmodell verwaltet bewusst genau ein rotierendes Refresh-Token je Benutzer.
- Rolle/Existenz des Benutzers bei jedem Request prüfen (gecachter DB-Lookup
  oder `tokenVersion`-Claim), damit degradierte Benutzer nicht bis zu 15 min
  alte Rechte behalten.

### Betriebsnachweise

- Verantwortlichkeiten und Fristen in `docs/DATENSCHUTZ.md` organisatorisch
  ausfüllen.
- Regelmäßigen Restore-Test und Zertifikatsablauf in den Betriebsprozess
  aufnehmen.
- Aufbewahrungsfristen mit Datenschutzbeauftragten bzw. Verantwortlichen
  verbindlich bestätigen.

## P2 - Bedienung, Wartbarkeit, Performance

### Oberfläche (Rest aus Paket 3)

- **Tabellenmodus „Portliste bearbeiten"** auf der Netzwerkknoten-Seite: alle
  Ports als editierbare Tabelle (Name, Beschreibung, VLAN, Speed) statt nur
  Einzel-Drawer und Sammelaktion.
- **Server-seitige „erledigt"-Häkchen im Patchplan** (Arbeitsliste): heute nur
  lokal im Browser (`localStorage`), damit weder teamweit noch geräteübergreifend.
- **Deep-Link auf einen Patchfeld-Port** (`/patchpanels/:id?port=n`, analog zum
  Switch-Port `?port=`), inkl. Ziel aus Suche, Kette und Konsistenzprüfung.
- URL-State für weitere Filter (Status-/Typ-Filter in Listen), reactflow-
  Dark-Mode-Feinschliff.
- Sammelbearbeitung für weitere Stammdaten, insbesondere VLANs.
- Druckoptimierte Raum- und Übersichtsansichten weiter vervollständigen.
- Benannte, serverseitig gespeicherte Filter und Ansichten pro Benutzer.

### Performance bei Wachstum (Analyse 1.3)

- **Cursor-Pagination bzw. Virtualisierung** für große Listen (Ports, Geräte,
  Datendosen, Audit-Log); Listen-Endpunkte mit schlankem `select`.
- **Volltextsuche mit `pg_trgm`** (GIN-Index) statt sieben paralleler
  `ILIKE '%…%'`-Abfragen.
- TTL-Cache für den Mandanten-Lookup im `TenantGuard`.

### Wartbarkeit (Analyse 1.4)

- **Nest-Standardlayout der Module**: Controller, Service und DTOs je Modul in
  eigene Dateien trennen (heute liegen viele Module als eine `*.module.ts`
  mit Controller + Service + DTOs vor).
- `strict: true` in der API vollständig einschalten und verbleibende
  `any`-Stellen (Lint-Warnungen) abbauen.
- Audit-Vollständigkeit prüfen (Import, Bulk-Endpunkte, Topologie-Confirm,
  Export als Lesezugriff).

### Automatisierung

- Zeitgesteuerte SNMP-/LLDP-Scans mit konfigurierbarem Intervall und
  Benachrichtigung bei Soll/Ist-Abweichungen.

## P3 - Erweiterungen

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
