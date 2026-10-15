# Betriebsprüfungen und Wiederherstellung

Stand: 2026-10-16. Technischer Ablauf für die selbst gehostete Installation.
Der Betreiber hat am 2026-10-16 den NAS-Restore-Nachweis und die organisatorischen
Freigaben als erledigt bestätigt. Die folgenden Rollen und Fristen beschreiben
die Vorlage; die konkreten internen Freigabedaten werden beim Betreiber geführt.

## Wiederholbarer Restore-Test

Voraussetzungen: Node gemäß `package.json`, Docker und ein lokal vorhandenes
`postgres:16-alpine`-Image. Die Prüfung startet ausschließlich einen neuen
Container ohne Netzwerkzugriff, veröffentlichte Ports oder Host-Volumes.
Die Quelldatenbank wird weder angehalten noch beschrieben.

Aus einer laufenden lokalen Installation (Name des DB-Containers anpassen):

```sh
node scripts/deploy/verify-restore.mjs --source-container nv-db --report restore-report.json
```

Aus einer bestehenden Sicherung:

```sh
node scripts/deploy/verify-restore.mjs --dump backups/netzwerkverwaltung-DATUM.dump --report restore-report.json
```

Geprüft werden Archivformat, vollständiger transaktionaler Restore, erwartete
Anwendungstabellen und – bei einer laufenden Quelle – alle Tabelleninhalte
einschließlich Binärdaten, Verknüpfungen und Sequenzständen. Die Quelle wird
vor und nach dem Dump verglichen. Ändert sie sich zwischenzeitlich, schlägt
der Vergleich bewusst fehl; die Prüfung in einem ruhigen Zeitfenster wiederholen.
Bei einer Datei ohne laufende Quelle kann keine Übereinstimmung mit dem
ursprünglichen Datenbestand behauptet werden.

Der Bericht enthält nur technische Metadaten, Tabellenzähler und Prüfsummen.
Er enthält keine Datensätze, Kennwörter oder Schlüssel. Temporäre Dumps und
der eindeutig markierte Testcontainer samt anonymem Volume werden auch bei
Fehlern entfernt. Meldet die Bereinigung einen Fehler, den im Fehler genannten
Testcontainer prüfen und entfernen. Einen abgebrochenen Prozess kann das
Skript nicht selbst bereinigen.

Für einen vollständigen Wiederanlauf zusätzlich die Anwendung in einer
separaten Testinstallation mit passender Konfiguration starten. Anmeldung,
Mandantenauswahl, Verkabelungswege, Rack-Fotos, Grundrisse und Anhänge prüfen.
`NV_SECRET_KEY`, JWT-Schlüssel, MFA-/SSO-Konfiguration und weitere
Installationsgeheimnisse getrennt geschützt vorhalten. Eine Datenbanksicherung
ersetzt diese Konfiguration nicht. Details: [BACKUP.md](../BACKUP.md).

## Prüfplan für den Betreiber

| Prüfung | Vorschlag für den Turnus | Zuständige Rolle | Nachweis |
| --- | --- | --- | --- |
| Sicherung erstellen und Erfolg prüfen | täglich und vor jedem Update | Technischer Betrieb | Zeit, Dateigröße, verschlüsselter Ablageort, erfolgreicher Job |
| Restore einer tatsächlichen Sicherung | monatlich und vor größeren Migrationen | Technischer Betrieb mit Stellvertretung | Restore-Bericht, Dauer, Stichproben, Ergebnis |
| NAS-Wiederanlauf | nach Einrichtung und wesentlichen Änderungen | Technischer Betrieb | Image-Digests, Versionen, Anwendungsprüfung in separater Umgebung |
| Konten, Sitzungen, Sicherheitsereignisse | monatlich und bei Auffälligkeiten | Administration | Berechtigungsprüfung und dokumentierte Maßnahmen |
| Wiederherstellungsziel festlegen | einmalig und bei geänderten Anforderungen | Fachlich Verantwortliche und Betrieb | Freigegebene maximale Ausfallzeit und maximaler Datenverlust |
| Fristen und Zuständigkeiten freigeben | vor verbindlicher Übernahme, danach jährlich | Verantwortliche/Datenschutz | Namen, Stellvertretung, beschlossene Fristen |
| Zertifikatsablauf | erst mit Einführung von HTTPS; danach regelmäßig | Technischer Betrieb | Erneuerung und Client-Vertrauen prüfen |

Als technische Ausgangswerte gelten 365 Tage Audit-Aufbewahrung, 30 Tage
Sicherheitsereignisse und die in der Backup-Anleitung beispielhaft verwendeten
14 Tage Sicherungsrotation. Diese Werte sind keine organisatorisch oder
rechtlich bestätigten Aufbewahrungsfristen. Die betriebliche Freigabe wurde vom
Betreiber bestätigt; die konkrete interne Festlegung ist maßgeblich. HTTPS ist auf Benutzerwunsch
zurückgestellt.

## Lokaler Nachweis vom 2026-10-15

Die bestehende lokale Datenbank wurde lesend im PostgreSQL-Custom-Format
gesichert und in einen isolierten PostgreSQL-16-Container zurückgespielt.
Alle 29 Tabellen waren vollständig wiederherstellbar; Zähler und
Inhaltsprüfsummen stimmten überein. Der temporäre Container wurde entfernt.
Dieser Bestand ist älter als die neue Sitzungsverwaltung. Zusätzlich wurde
die aktuelle Testdatenbank mit allen 47 Tabellen einschließlich Sitzungen,
Sicherheitsereignissen, Geräteprofilen und Grundrissen erfolgreich gesichert
und wiederhergestellt. Alle Tabellen- und Sequenzstände stimmten überein;
auch der Restore-Container dieser Prüfung wurde entfernt.

Auch der Import einer gespeicherten Dump-Datei mit 47 Tabellen ist geprüft.
Ein absichtlich beschädigtes Archiv wurde abgelehnt; die Bereinigung des
Restore-Containers funktionierte auch im Fehlerfall.

Die Anwendung ist zusätzlich mit 240 Unit-, 126 API- und 43 Browserprüfungen
verifiziert. Produktionsbuild, Lint und Schema-Abgleich waren erfolgreich.
Die Browserprüfung umfasst die Filter nach Neuladen, Zurücknavigation und
in einem anderen Browser sowie Raum-/Listendruck und die dunkle Topologie.

## Betreiberbestätigung vom 2026-10-16

Der Betreiber hat die Durchführung auf dem NAS und die organisatorischen
Freigaben als abgeschlossen bestätigt. Der NAS-Nachweis wird intern geführt
und ist von den oben dokumentierten lokalen Tests getrennt zu betrachten.
Der Prüfplan dient weiterhin den regelmäßigen Wiederholungen.
