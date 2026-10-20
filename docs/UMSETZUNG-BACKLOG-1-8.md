# Umsetzung der Backlogpunkte 1–8

Beauftragt am 19.10.2026. HTTPS, API-Tokens und zusätzliche Anmeldeverfahren
sind nicht Bestandteil dieses Pakets. Installation auf dem NAS erfolgt durch
den Betreiber.

- [x] 1. Patchfeld-Portänderungen korrekt auditieren und eindeutig erkennbare historische Einträge berücksichtigen.
- [x] 2. Eigene Update-Quelle im Administratorbereich, verschlüsselte Zugangsdaten, Vorschau und Herkunftsanzeige.
- [x] 3. Konfigurationen per SSH lesend abrufen und durch den bestehenden Vorschau-/Importablauf übernehmen.
- [x] 4. Monitoring-Anbindungen für PRTG, Zabbix, Checkmk und LibreNMS mit Vorschau und expliziter Zuordnung.
- [x] 5. DHCP-/DNS-Dateien importieren und exportieren, mit Vorschau und Konfliktprüfung.
- [x] 6. Kommentare und Aufgaben an Ports, Geräten und Patchplänen, einschließlich Zuständigkeit und Status.
- [x] 7. Erweiterte Freigaben als optionales, durch Administratoren aktivierbares Feature; Standard aus.
- [x] 8. Feinere Berechtigungen einschließlich Standortverwaltung, Auditor und reiner Exportrolle.

Jeder Punkt erhält passende Prüfungen und eine Bedienungsanleitung. Neue
Zugangsdaten werden nicht in Antworten, Audit-Payloads oder Mandantensicherungen
ausgegeben. Automatische Abrufe dürfen keine Änderungen an Quellsystemen
ausführen. Exporte und Vorschauen werden auf Mandanten- und Standortrechte
begrenzt. Externe Betriebsnachweise werden von lokalen Tests unterschieden.

## Entscheidungen und Bedienung

- Freigaben sind standardmäßig deaktiviert und werden durch einen Administrator
  je Mandant mit Passwortbestätigung aktiviert. Sämtliche schreibenden
  Dokumentationsabläufe einschließlich Importen und Dateien werden erfasst.
- Die bestätigte Standortrolle liest den gesamten zugewiesenen Mandanten und
  bearbeitet ausschließlich ihre zugewiesenen Standorte. Vorhandene und neue
  Verbindungsseiten werden berücksichtigt. Der Auditor liest zusätzlich die
  mandantenbezogene Historie; die Exportrolle besitzt eine eigene Oberfläche.
- [Bedienungsanleitung und Grenzen](BACKLOG-1-8-BEDIENUNG.md).

## Lokale Prüfungen am 19.10.2026

- API- und Web-Build erfolgreich; Lint ohne Fehler und Warnungen.
- 309 Unit-Tests und 153 API-Tests im vollständigen Lauf erfolgreich.
- 57 Browserprüfungen im vollständigen Lauf erfolgreich; anschließend die drei
  neuen Browserabläufe einschließlich Datei-Prüfdownload erneut erfolgreich.
- Ergänzende API-Prüfungen für Importvorschauen, Dateirechte, Entzug von
  Standortrechten und Beibehalten einer Sitzung bei unveränderten Rechten erfolgreich.
- 15 Updater-Tests im isolierten Container erfolgreich; Shell-Syntax geprüft.
- Drei Migrationen erfolgreich angewendet, Schema-Abgleich ohne Abweichung.
- Produktiver npm-Audit: 0 Befunde; bestehende Release-Angaben konsistent.

Reale SSH-Geräte und externe Monitoring-Installationen wurden nicht kontaktiert.
Die Prüfungen verwenden eine eigens angelegte PostgreSQL-Testinstanz,
Parser-Beispiele und simulierte Anbieterantworten. Bei der Browserprüfung
bleiben produktive Anmelde- und Sitzungslimits aktiv; die neuen Testclients
verwenden getrennte simulierte Adressen.

## Veröffentlichung

Release-Ziel dieses Pakets ist **1.75.0**, vorbereitet am 20.10.2026. Paketdateien,
Lockfile, Anzeigeversion, Container-Station-Vorlage und Release-Notizen sind
abgeglichen. Commit und Push umfassen gemäß AGENTS.md den Versionstag sowie
den geprüften Image-/Releasebau. Das Ergebnis der GitHub-Läufe wird nach der
Veröffentlichung separat geprüft. Auf dem NAS wird nichts automatisch installiert.

Der selbst angelegte Testcontainer, sein temporäres PostgreSQL-Volume und das
nicht mehr benötigte Updater-Testimage wurden nach den Prüfungen entfernt.
