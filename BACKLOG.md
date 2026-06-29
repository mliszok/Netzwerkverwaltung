# Backlog

Stand: 2026-06-29  
Quelle: vollstaendige Anwendungsanalyse unter den Gesichtspunkten Sicherheit,
DSGVO, Benutzerhandling, UI/UX, Betrieb und Erweiterbarkeit.

## Prioritaeten

- **P0**: Sicherheits- oder Betriebsrisiko, vor produktiver Nutzung klaeren.
- **P1**: Hoher Wert fuer Sicherheit, Compliance oder Stabilitaet.
- **P2**: Qualitaets-, Bedienungs- und Wartbarkeitsthemen.
- **P3**: Erweiterungen und Produktideen.

## P0 - Sicherheit und Produktionshaertung

### Tenant-Isolation bei Fremdschluesseln haerten

**Ziel:** Kein Schreib-Endpunkt darf IDs aus einem fremden Mandanten uebernehmen.

**Fundstellen / Hinweise:**

- `apps/api/src/ports/ports.module.ts`: `vlanId` wird direkt mit `portData` gespeichert; `taggedVlanIds` und `patchPanelPortId` werden bereits geprueft.
- `apps/api/src/racks/racks.module.ts`: `roomId` wird bei Create/Update direkt uebernommen.
- `apps/api/src/switches/switches.module.ts`: `rackId` wird bei Create/Update direkt uebernommen.
- `apps/api/src/patchpanels/patchpanels.module.ts`: `rackId` und `outlets[].roomId` konsequent pruefen.
- `apps/api/src/outlets/outlets.module.ts`: `roomId` bei Einzel-Create/Update pruefen; Bulk prueft bereits.
- `apps/api/src/devices/devices.module.ts`: `roomId` bei Create/Update pruefen; `portId` und `outletId` werden bereits geprueft.
- `apps/api/src/topology/topology.module.ts`: `localPortId` und `remotePortId` bei Confirm explizit gegen aktiven Mandanten und erwartete Switches validieren.

**Akzeptanzkriterien:**

- Gemeinsame Helper fuer Tenant-FK-Checks vorhanden, z. B. `assertTenantRoom`, `assertTenantRack`, `assertTenantVlan`, `assertTenantPort`.
- e2e-Tampering-Tests fuer alle genannten Fremdschluessel.
- Cross-Tenant-Manipulation liefert 404/403 und erzeugt keine Datenveraenderung.

### Produktions-Secrets und Compose-Fallbacks entfernen

**Ziel:** Produktion darf nie mit bekannten Default-Secrets starten.

**Fundstellen / Hinweise:**

- `docker-compose.prod.yml` setzt Fallbacks fuer `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `NV_SECRET_KEY`.
- `WEB_ORIGIN` faellt auf `*` zurueck.
- `assertSecureEnv()` prueft bereits Pflichtwerte und Unterschiede, kann aber Compose-Fallbacks nicht verhindern, wenn diese wie echte Werte aussehen.

**Akzeptanzkriterien:**

- Keine produktiven Secret-Fallbacks in Compose.
- Placeholder-Erkennung enthaelt alle Beispielwerte aus Compose und `.env.production.example`.
- Start bricht in `NODE_ENV=production` ab, wenn Werte fehlen, kurz, gleich oder bekannte Platzhalter sind.
- `WEB_ORIGIN` ist produktiv konkret dokumentiert und nicht `*`.

### HTTPS, Security-Header und nginx-Haertung

**Ziel:** Produktivbetrieb nur ueber verschluesselte Verbindung und mit Browser-Schutzheadern.

**Fundstellen / Hinweise:**

- `apps/web/nginx.conf` lauscht aktuell auf Port 80.
- API nutzt Helmet, aber die statische SPA bekommt keine eigenen nginx-Security-Header.

**Akzeptanzkriterien:**

- HTTPS-Konzept fuer LAN/NAS dokumentiert und umgesetzt: Reverse Proxy, Zertifikat oder internes CA-Setup.
- HSTS nur aktivieren, wenn HTTPS dauerhaft erzwungen wird.
- CSP, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` fuer SPA gesetzt.
- Upload-Limit in nginx passend zum API-Limit fuer Rack-Fotos.

### Dependency-Schwachstellen bearbeiten

**Ziel:** Bekannte produktive npm-Schwachstellen reduzieren oder bewusst dokumentieren.

**Iststand aus `npm audit --omit=dev`:**

- 18 Findings, davon 4 high.
- Betroffene Pfade u. a. `form-data`, `lodash`, `multer`, Nest/Express/body-parser/qs sowie Prisma-Dev-Transitive.

**Akzeptanzkriterien:**

- Separater Upgrade-Branch mit `npm audit fix` fuer nicht-brechende Updates.
- Breaking-Upgrade-Pfade fuer Nest, Express/Multer und Prisma bewusst pruefen.
- CI fuehrt mindestens einen produktiven Audit aus oder dokumentiert Exceptions.

### Session- und Token-Sicherheit verbessern

**Ziel:** Schaden bei XSS oder Account-Kompromittierung reduzieren.

**Fundstellen / Hinweise:**

- Frontend speichert Access- und Refresh-Token in `localStorage`.
- Passwortaenderungen invalidieren bestehende Refresh-Tokens nicht zwingend.

**Akzeptanzkriterien:**

- Refresh-Token mittelfristig in `HttpOnly`, `Secure`, `SameSite` Cookie oder alternative sichere Session-Strategie verschieben.
- Passwort-, Rollen- und E-Mail-Aenderungen invalidieren bestehende Refresh-Tokens.
- Optional: Session-Liste pro Benutzer und "alle Sitzungen abmelden".

## P1 - DSGVO, Benutzerhandling und Betrieb

### DSGVO-Betriebskonzept dokumentieren

**Ziel:** Technische Massnahmen durch organisatorische Nachweise ergaenzen.

**Umfang:**

- Verarbeitungsverzeichnis: Zweck, Datenarten, Rollen, Empfaenger, Aufbewahrung.
- Rechtsgrundlage fuer Benutzer-, Audit-, Geraete-, IP-, MAC- und Standortdaten.
- Prozesse fuer Auskunft, Berichtigung, Loeschung, Einschraenkung.
- Rollen- und Berechtigungskonzept fuer Admin, Techniker, Leser.
- TOMs: Verschluesselung, Zugriffskontrolle, Backup, Restore, Logging, Patchmanagement.

**Akzeptanzkriterien:**

- Dokument in `docs/` oder Root vorhanden.
- Datenkategorien aus Prisma-Schema abgedeckt.
- Verantwortlichkeiten fuer Betrieb und Datenschutz klar benannt.

### Auditlog-Retention produktiv festlegen

**Ziel:** Speicherbegrenzung und Nachvollziehbarkeit balancieren.

**Fundstellen / Hinweise:**

- `AUDIT_RETENTION_DAYS=0` bedeutet unbegrenzt.
- Purge-Mechanismus ist bereits vorhanden.

**Akzeptanzkriterien:**

- Produktiver Default festgelegt, z. B. 365 oder 730 Tage.
- Admin-UI zeigt aktuelle Retention und letzten Purge.
- Dokumentation beschreibt Auswirkungen auf Nachvollziehbarkeit.

### Passwort- und Account-Policy verbessern

**Ziel:** Benutzerkonten robuster gegen Brute Force und schwache Passwoerter machen.

**Umfang:**

- Mindestlaenge auf 12+ Zeichen anheben.
- Pruefung gegen sehr haeufige Passwoerter oder lokale Blockliste.
- Optional: Account-Lockout oder progressive Delays nach Fehlversuchen.
- Optional: MFA, Passkeys, LDAP/AD/SSO.

**Akzeptanzkriterien:**

- Backend validiert Policy, Frontend spiegelt sie verstaendlich.
- Bestehende Tests angepasst.
- Seed-/Demo-Passwort produktiv nicht automatisch verwendbar.

### Backup/Restore-Vollstaendigkeit pruefen

**Ziel:** JSON-Backup und Restore bilden relevante Mandantendaten bewusst ab.

**Fundstellen / Hinweise:**

- JSON-Backup enthaelt viele Stammdaten, aber Benutzer/Audit bewusst nicht.
- Pruefen, ob Rack-Fotos, SNMP-Defaults, Topologie-Scans/Links, SNMP-Secret-Felder und neue Modellfelder bewusst enthalten oder ausgeschlossen sind.

**Akzeptanzkriterien:**

- Backup-Matrix: Modell enthalten, ausgeschlossen oder nur im `pg_dump`.
- Restore-Test mit Beispieldaten.
- Hinweis zur sicheren Aufbewahrung von Backups und `NV_SECRET_KEY`.

### Upload- und Import-Haertung

**Ziel:** Ressourcenverbrauch und unerwuenschte Daten bei Importen begrenzen.

**Umfang:**

- CSV-Import mit Groessenlimit und Zeilenlimit.
- JSON-Backup-Import mit Groessenlimit und Schema-/Versionsvalidierung.
- Rack-Foto: echte Bildtyp-Pruefung statt nur MIME-Prefix, optional Re-Encoding/Metadaten-Strip.

**Akzeptanzkriterien:**

- Validierungsfehler sind nutzerfreundlich.
- Abuse-Faelle erzeugen 4xx statt 500.
- Tests fuer grosse/ungueltige Imports.

## P2 - Qualitaet, UI/UX und Wartbarkeit

### Mobile und responsive Navigation verbessern

**Ziel:** Nutzung auf Tablet/kleinen Displays erleichtern.

**Umfang:**

- Permanent Drawer auf Mobile durch temporaren Drawer ersetzen.
- Tabellen mit horizontaler Scrollbarkeit und kompakten Spaltenvarianten.
- Toolbar-Suche und Mandantenauswahl responsiv stapeln.

**Akzeptanzkriterien:**

- Dashboard, Switchdetail, Rackdetail, Einstellungen bei typischen Mobile-/Tablet-Breiten bedienbar.

### Admin-only und Forbidden-Zustaende im Frontend glaetten

**Ziel:** Rollenrechte klarer sichtbar machen.

**Umfang:**

- Admin-Tabs werden bereits ausgeblendet; direkte URL-Aufrufe sollten gute 403/404-Seiten zeigen.
- Globale API-Fehleranzeige fuer 401/403/500.
- Einheitliche Disabled-/Tooltip-Patterns fuer Leser.

**Akzeptanzkriterien:**

- Leser sieht keine verwirrenden Schreibaktionen.
- 403 fuehrt nicht zu leerer Seite oder unklarer Fehlermeldung.

### Import-, Backup- und SNMP-Workflows fuehren

**Ziel:** Riskante Admin-Aktionen weniger fehleranfaellig machen.

**Umfang:**

- Backup-Import mit Preview: Name, Version, Counts, Warnungen.
- CSV-Import mit Dry-Run.
- SNMP-Test pro Switch/Mandanten-Default vor dem Speichern oder Scannen.

**Akzeptanzkriterien:**

- Admin bestaetigt Auswirkungen vor Import/Restore.
- Fehler zeigen betroffene Zeile bzw. betroffenen Switch.

### Datenqualitaet und Validierung ausbauen

**Ziel:** Inkonsistente Netzwerkdaten frueh verhindern.

**Umfang:**

- IP-, CIDR- und MAC-Validierung im Backend.
- Eindeutigkeit fuer relevante technische IDs pro Mandant pruefen: Hostname, Management-IP, Outlet-Label-Kontext, Seriennummer optional.
- IPAM-Konflikte und doppelte MACs im Dashboard anzeigen.

**Akzeptanzkriterien:**

- Ungueltige Eingaben werden serverseitig abgelehnt.
- Konsistenzpruefung deckt IP/MAC/VLAN-Konflikte ab.

### Observability und Wartung

**Ziel:** Betrieb und Fehlersuche vereinfachen.

**Umfang:**

- Health-Endpunkt fuer API und DB.
- Strukturierte Logs mit Request-ID.
- Metriken fuer Login-Fehler, SNMP-Scans, Importfehler, Backup/Restore.
- Optional: Sentry/OpenTelemetry.

**Akzeptanzkriterien:**

- Betreiber erkennt schnell, ob API, DB und Migrationen gesund sind.
- Kritische Admin-Aktionen sind nachvollziehbar.

## P3 - Erweiterungen und Produktideen

### Netzwerk- und Monitoring-Features

- Monitoring-Integration: PRTG, Zabbix, Checkmk, LibreNMS.
- Geplante SNMP/LLDP-Scans mit Soll/Ist-Abweichungsreport.
- CDP-Unterstuetzung zusaetzlich zu LLDP.
- SSH-Konfigurationsimport fuer Cisco, Aruba, UniFi u. a.
- Port- und VLAN-Import aus Switch-Konfigurationen.

### IPAM- und Dokumentationsfeatures

- IP-Konfliktpruefung und Reservierungen.
- DHCP-/DNS-Import oder Export.
- VLAN-Detailseiten mit betroffenen Ports, Subnetzen und Endgeraeten.
- Geraete-Lifecycle: geplant, aktiv, ersetzt, ausser Betrieb.
- Attachment-System fuer Rechnungen, Fotos, Datenblaetter.

### Workflow- und Governance-Features

- Erweiterter Change-Approval-Workflow.
- Kommentarfunktion an Ports, Geraeten und Patchplaenen.
- Wiedervorlagen und Aufgaben fuer Dokumentationsluecken.
- Rollen granularer machen: Standort-/Mandanten-Admin, Auditor, Nur-Export.
- API-Tokens mit Scopes fuer Automatisierung.

### UI-Komfort

- QR-Scan-Ansicht fuer mobile Geraete.
- Gespeicherte Filter und Ansichten pro Benutzer.
- Bulk-Edit fuer Ports, VLANs und Geraete.
- Vergleichsansicht: letzter Topologie-Scan vs. dokumentierter Stand.
- Druckoptimierte Rack-, Patchfeld- und Raumansichten.

## Bereits vorhandene Staerken

- Globale JWT-Pflicht mit `@Public()`-Ausnahmen.
- Rollenmodell mit Admin, Techniker und Leser.
- Mandanten-Guard und Tenant-Kontext.
- ValidationPipe mit Whitelist und `forbidNonWhitelisted`.
- Helmet und Rate-Limits in der API.
- Auditlog mit Secret-Sanitizing und optionaler Retention.
- SNMP-Secrets werden verschluesselt abgelegt.
- e2e-Tests fuer Auth/RBAC, Mandanten-Isolation und Port-Status.
- Umfangreiche UI: Dashboard, Suche, Rack-Editor, Topologie, Historie, Exporte.
