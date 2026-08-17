# Backlog

Stand: 2026-07-30 (v1.41)

Dieser Backlog enthält nur noch offene Arbeiten. Die ursprüngliche
Vollanalyse vom 2026-06-29 bleibt unter
[`docs/BACKLOG-2026-06-29.md`](docs/BACKLOG-2026-06-29.md) erhalten.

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

## P2 - Automatisierung und Komfort

- Zeitgesteuerte SNMP-/LLDP-Scans mit konfigurierbarem Intervall und
  Benachrichtigung bei Soll/Ist-Abweichungen.
- Benannte, serverseitig gespeicherte Filter und Ansichten pro Benutzer.
- Druckoptimierte Raum- und Übersichtsansichten weiter vervollständigen.
- Sammelbearbeitung für weitere Stammdaten, insbesondere VLANs.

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
