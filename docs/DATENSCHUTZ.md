# Datenschutz-Betriebskonzept (DSGVO)

> **Hinweis:** Dieses Dokument beschreibt die **technische** Sicht der Anwendung
> „Netzwerkverwaltung" und dient als Vorlage. Die rechtliche Bewertung
> (Rechtsgrundlagen, Aufbewahrungsfristen, Meldewege) ist mit dem/der
> **Datenschutzbeauftragten (DSB)** bzw. der Rechtsabteilung abzustimmen. Mit
> `<…>` markierte Stellen vor dem Produktivbetrieb ausfuellen.

Stand: 2026-10-16 · App-Version ab 1.70

Der Betreiber hat die organisatorischen Freigaben am 2026-10-16 bestätigt.
Die personenbezogenen Angaben dieser Vorlage werden intern geführt; die
Platzhalter sind keine erneut offenen Entwicklungsaufgaben.

## 1. Verantwortlichkeit

- **Verantwortlicher (Art. 4 Nr. 7):** `<Organisation, Anschrift>`
- **Datenschutzbeauftragte/r:** `<Name, Kontakt>`
- **Technischer Betrieb:** `<Team/Person>` (Betrieb auf QNAP Container Station,
  siehe `docker-compose.cs.yml`).
- Prüfplan und Rollen stehen in [BETRIEBSPRUEFUNG.md](BETRIEBSPRUEFUNG.md).
  Konkrete Namen, Fristen und Freigaben werden gemäß Betreiberbestätigung
  intern geführt.
- **Auftragsverarbeitung (Art. 28):** Die Anwendung laeuft selbst-gehostet (kein
  externer Cloud-Dienst). Werden Backups/Logs an Dritte ausgelagert, ist ein
  **AVV** abzuschliessen. `<ggf. Dienstleister benennen>`

## 2. Verarbeitungsverzeichnis (Art. 30)

| Verarbeitung | Zweck | Datenarten | Betroffene | Rechtsgrundlage | Aufbewahrung |
|--------------|-------|-----------|-----------|-----------------|--------------|
| Benutzerkonten | Authentifizierung, Rollen/Zugriff | E-Mail, Name, `passwordHash` (bcrypt), Rolle, `refreshToken` (gehasht), `lastLoginAt` | Beschäftigte (Admins/Technik) | Art. 6 (1) b/f; § 26 BDSG | bis Kontolöschung |
| Browsersitzungen | Sitzungsverlängerung, getrennte Logins und parallele Tabs | Benutzer-ID, Sitzungs-ID, Token-Hashes, AES-GCM-verschlüsselter Nachfolger, Ablaufzeit, absolute Grenze, Sitzungsrevision, Browserangabe, IP bei Anmeldung und ungefähre letzte Servernutzung | Beschäftigte (Admins/Technik) | wie Benutzerkonten | bis Abmeldung oder Ablauf; neue Sitzungen standardmäßig maximal 30 Tage; abgelaufene Einträge werden täglich bereinigt |
| Anmeldepausen | Schutz vor wiederholten Fehlversuchen | Kontobezogener Zähler oder HMAC einer unbekannten Anmeldeadresse, Beobachtungsfenster und Ende der Pause | Benutzer/Anmeldeversuche | wie Benutzerkonten | veraltete Zähler werden nach Ablauf des 15-Minuten-Fensters und einer etwaigen Pause bereinigt; Prüfung alle 30 Minuten |
| Sicherheitsereignisse | Erkennen und Nachvollziehen von Anmeldeproblemen und Sitzungswiderrufen | Zeitpunkt, Ereignisart, gegebenenfalls Konto-/auslösende Benutzer-ID und Client-IP; keine Passwörter, MFA-Codes oder Tokens | Benutzer/Anmeldeversuche | wie Benutzerkonten | standardmäßig 30 Tage; konfigurierbar von 1 bis 365 Tagen |
| Änderungsprotokoll (Audit) | Nachvollziehbarkeit von Änderungen, IT-Sicherheit | Akteur (User), Zeitstempel, Objekt, alte/neue Werte (Secrets maskiert) | Beschäftigte | Art. 6 (1) f (IT-Sicherheit) | `AUDIT_RETENTION_DAYS` (empf. 365 Tage) |
| Netzdokumentation | Betrieb/Doku des Netzwerks | Gerätenamen, IP, MAC, Standort, Beschreibungen | ggf. mittelbar Personen (Gerätezuordnung) | Art. 6 (1) f | bis Ausserbetriebnahme |
| SNMP-Topologie | Automatische Verkabelungserkennung | SNMP-Zugangsdaten (verschlüsselt), Nachbarschaftsdaten | – (technische Daten) | Art. 6 (1) f | bis Löschung des Geräts |
| Backups | Ausfallsicherung | s. unten (enthält PII) | s. o. | Art. 6 (1) f | Rotation, z. B. 14 Tage |

> **IP/MAC** gelten nach EuGH (Breyer) als ggf. personenbeziehbar; Gerätenamen
> können Klarnamen enthalten → s. Datenminimierung (Abschnitt 6).

## 3. Rollen- und Berechtigungskonzept

Drei Rollen (RBAC, serverseitig erzwungen über Guards):

| Rolle | Rechte |
|-------|--------|
| **ADMIN** | Vollzugriff inkl. Benutzer-/Mandantenverwaltung, Auditlog, Backup, SNMP-Defaults |
| **TECHNICIAN** | Anlegen/Ändern fachlicher Daten; kein Auditlog, keine Benutzerverwaltung |
| **READER** | Nur Lesen |

- **Mandantentrennung:** Jeder Datenzugriff ist auf den aktiven Mandanten
  (`X-Tenant-Id`) beschränkt; Fremdschlüssel werden serverseitig gegen den
  Mandanten geprüft (`TenantFkService`). READER/TECHNICIAN sehen nur zugewiesene
  Mandanten.
- **Auditlog-Einsicht** ist auf ADMIN beschränkt; der Objekt-Verlauf auf
  Detailseiten zeigt nur Name (ohne E-Mail) und ist daher allen Rollen zugänglich.

## 4. Betroffenenrechte (Art. 15–18, 21)

Prozesse für Auskunft, Berichtigung, Löschung, Einschränkung:

- **Auskunft (Art. 15):** Benutzer können ihre personenbezogenen Kontodaten und
  Audit-Bezüge selbst als JSON exportieren; Admins können den Export zusätzlich
  in der Benutzerverwaltung auslösen. `<Zuständigkeit/Frist intern festlegen>`
- **Berichtigung (Art. 16):** Benutzerdaten über die Benutzerverwaltung änderbar.
- **Löschung (Art. 17):** Admins können ein Benutzerkonto datenschutzgerecht
  anonymisieren. Personenbezug und Zugangsdaten werden entfernt, während
  Audit-Nachweise unter einer neutralen Kennung erhalten bleiben. Audit-Einträge
  werden zusätzlich über `AUDIT_RETENTION_DAYS` nach Frist entfernt.
- **Einschränkung/Widerspruch (Art. 18/21):** organisatorisch über Konto-
  Deaktivierung (Rolle/Zugang entziehen). `<Prozess festlegen>`

## 5. Technisch-organisatorische Maßnahmen (Art. 32)

**Umgesetzt in der Anwendung:**

- **Passwörter:** bcrypt-Hash; Policy für neue Passwörter (min. 12 Zeichen +
  Blockliste). Login rate-limitiert (10/min).
- **Sessions:** Kurzlebiges JWT-Access-Token ausschließlich im Arbeitsspeicher;
  rotierendes Refresh-Token als `HttpOnly`, `SameSite=Strict` und über HTTPS
  `Secure` markiertes Cookie, zusätzlich als vollständiger SHA-256-Fingerabdruck
  in der DB. Sicherheitskritische
  Änderungen (Passwort/Rolle/E-Mail) und Sitzungswiderrufe sperren auch bereits
  ausgestellte Zugriffstokens bei der nächsten Anfrage. Bei einer bestätigten
  MFA-Änderung wird nur die bestätigte Sitzung erneuert, damit Wiederherstellungscodes
  übernommen werden können; andere Anmeldesitzungen werden ungültig.
- **SNMP-Zugangsdaten** ruhend AES-256-GCM-verschlüsselt (`NV_SECRET_KEY`); in
  Auditlog/Backup maskiert bzw. ausgeschlossen.
- **Zugriffskontrolle:** globale JWT-Pflicht, RBAC, Mandanten-Guard.
- **Transportverschlüsselung:** HTTPS opt-in (nginx, `apps/web/nginx.https.conf`),
  Security-Header (CSP, HSTS bei HTTPS, X-Content-Type-Options u. a.).
- **Härtung:** Helmet, Rate-Limiting (Throttler), Fail-Fast bei unsicherer
  Konfiguration, Upload-/Import-Limits, echte Bildtyp-Prüfung.
- **Datenminimierung Logging:** Audit maskiert Secrets (Deny-by-default);
  reine Statusabfragen sind vom Audit ausgenommen (`@NoAudit`).
- **Speicherbegrenzung:** Audit-Retention (`AUDIT_RETENTION_DAYS`), Backup-Rotation.

**Organisatorisch (umzusetzen/zu dokumentieren):**

- Backups verschlüsselt und zugriffsbeschränkt ablegen, `NV_SECRET_KEY` getrennt
  aufbewahren (siehe [BACKUP.md](../BACKUP.md) Abschnitt 3).
- Patchmanagement: Abhängigkeiten regelmäßig prüfen
  (siehe [DEPENDENCY-AUDIT.md](DEPENDENCY-AUDIT.md)).
- Produktiv den einmaligen Bootstrap-Admin aus `scripts/deploy/` verwenden. Der
  bekannte Demo-Seed (`admin@example.com`) bleibt auf Entwicklung beschränkt.
- Berechtigungen/Konten regelmäßig prüfen (Need-to-know).

## 6. Datenminimierung

- In Gerätenamen/Beschreibungen **keine Klarnamen** verwenden (z. B. „PC-Raum101"
  statt „PC Max Mustermann"). `<als interne Vorgabe verankern>`
- Nur erforderliche Felder pflegen; Altdaten regelmäßig bereinigen.

## 7. Verarbeitete personenbezogene Daten (Übersicht)

User (E-Mail, Name, `passwordHash`, `refreshToken`, `lastLoginAt`) · Device
(Name, IP, MAC) · Audit (Akteur + Änderungs-Payloads) · Freitext-Beschreibungen
in Room/Outlet/Switch · Backups (JSON ohne Benutzer/Audit; `pg_dump` inkl.
`passwordHash`).

## 8. Offene Punkte / Backlog

- HTTPS in der konkreten Umgebung aktivieren (Zertifikate verteilen).
- Interne Zuständigkeiten, Fristen und Freigabeprozesse sind laut
  Betreiberbestätigung vom 2026-10-16 festgelegt; regelmäßig intern überprüfen.
- MFA/SSO, Sitzungsverwaltung und Anmeldepausen sind umgesetzt. Optional verbleiben
  Passkeys und eine direkte LDAP/AD-Anbindung.

Verweise: [BACKUP.md](../BACKUP.md), [DEPENDENCY-AUDIT.md](DEPENDENCY-AUDIT.md),
[BACKLOG.md](../BACKLOG.md).
