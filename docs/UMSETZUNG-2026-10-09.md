# Umsetzung der Projektanalyse vom 9. Oktober 2026

Stand: 10. Oktober 2026 · Arbeitsstand: **1.56.0** · Codeumsetzung und automatisierte Abschlussprüfung abgeschlossen.

Auftrag ist die Umsetzung aller Befunde F01–F30 und der 14 empfohlenen
Erweiterungen aus [PROJEKTANALYSE-2026-10-09.md](PROJEKTANALYSE-2026-10-09.md).
Vorhandene Änderungen wurden erhalten und als Grundlage verwendet. Die
ursprüngliche Analyse bleibt als historische Bestandsaufnahme erhalten;
ein Verweis auf diesen Umsetzungsbericht wurde ergänzt.
Die folgenden Ergebnisse beschreiben den lokalen Arbeitsstand, keine bereits
veröffentlichte oder produktiv installierte Version.

## Fachliche Entscheidungen

- Der aktive Mandant gilt pro Browser-Tab. Anzeige, Request-Header und Cache
  verwenden dieselbe Kontextquelle; verspätete Antworten aus einem verlassenen
  Kontext werden nicht angezeigt.
- Eine Prüfung bestätigt den beim Beginn eingefrorenen Standort-, Objekt- und
  Anschlussstand. Änderungen an der vollständigen Verbindungskette machen den
  Prüfstand ungültig; die Bestätigung verlangt eine erneute Sichtprüfung.
- Begehungen speichern Positionsfortschritt und Notizen lokal und serverseitig.
  Fremde Änderungen am Zwischenstand werden anhand einer Version erkannt.
- Ein Gerät an einer Dose gehört zum Raum dieser Dose. Beim Umzug wird eine
  passende Dose gewählt oder die Verbindung ausdrücklich getrennt.
- Die Übernahme einer IP-Reservierung und Gerätetausch müssen konfliktfrei und
  atomar erfolgen. IP-Übernahme beim Tausch erfordert eine bewusste Entscheidung.
- Offene Patchplanpositionen verlangen eine gespeicherte Abschlussbegründung.
- Mandanten-Backups sichern fachliche Arbeits- und Prüfdaten. Konten, MFA-/SSO-
  Geheimnisse, globale Audit-/Betriebsdaten und Scanläufe gehören in eine
  Systemsicherung, nicht in einen fachlichen Mandantenimport.
- Externe Quellen bestimmen ausdrücklich die Hoheit über Gerätename/IP.
  Der gemeinsame Adapter prüft Vorschau und Ausführung nach denselben Regeln.
  Konkrete Anbieter und deren Zugangsdaten wurden nicht benannt.

## Zuordnung der Befunde

Alle nachstehenden Codeänderungen sind umgesetzt. Die tatsächliche
Testabdeckung und die verbleibenden Infrastrukturprüfungen sind separat
ausgewiesen; „umgesetzt“ bedeutet nicht die Abnahme jeder Variante der
ursprünglichen Prüfmatrix.

| ID | Umgesetztes Ergebnis |
|---|---|
| F01 | Gemeinsamer Benutzer-/Mandantenkontext, tabbezogene Auswahl mit Speicherfallback, Cache-Trennung, Schutz vor verspäteten Antworten und paralleler Sitzungswiederherstellung. |
| F02 | Entwurfsschutz für Formular-, Konto-, SNMP-, Port- und Tabellenbearbeitung sowie Mandantenwechsel und Logout; Unterdialoge schützen ihren eigenen Entwurf. |
| F03 | Gemeinsame Belegungsregeln für Gerät, Patchfeld, Uplink, Topologie und Patchplan; endgültige Prüfung in serialisierbarer Transaktion, verständlicher 409-Konflikt. |
| F04 | Geräteformular übergibt die Reservierungs-ID; Erstellung und Reservierungsverbrauch erfolgen atomar, auch für Techniker. |
| F05 | CSV-Vorschau simuliert vorherige Zeilen derselben Datei und verwendet denselben Abgleich wie der Import. |
| F06 | Backup enthält Prüfstände/-ereignisse, Begehungen, Ansichten, Anhänge, Kabeldaten, Quellen, Zuständigkeiten und Mandanten-Einstellungen; konsistenter Export-Snapshot und ID-Neuzuordnung. |
| F07 | Schrankübersicht führt gleichnamige Einbauten verschiedener Typen vollständig auf und sortiert deren Höheneinheiten gemeinsam. |
| F08 | Zentrale Invalidierung aktualisiert Anschluss-, Geräte-, IPAM-, Dokumentations-, Historien- und Hinweisansichten nach allen relevanten Schreibwegen. |
| F09 | Wiederaufnehmbare Raumbegehung mit Positionsnotizen; vor Objektbearbeitung sichern und über Rücksprung fortsetzen. |
| F10 | Datendosen benutzen eine fachliche Sortierquelle; generische Tabellensortierung greift dort nicht konkurrierend ein. |
| F11 | Vollständige Standortpfade mit Gebäude in Gruppen, Breadcrumbs und Verbindungsexport; gleichnamige Etagen bleiben unterscheidbar. |
| F12 | Versionierte stabile Spalten-IDs, semantische Sortierwerte, geschützte Identitätsspalte und dynamische Gruppenspannen; unsortierbare Farbspalten ohne Pfeil. |
| F13 | Eigene Tabellen-/Ansichtskontexte für Subnetze, Belegung und Reservierungen. |
| F14 | URL-Ziele für Standortbaum, IPAM und Rack-Einbauten mit Öffnen/Fokus/Markierung; Rücksprung mit Filter- und Scrollzustand. |
| F15 | Rackaktion „Einbau hinzufügen“ für Netzwerkknoten/SD-RED, Patchfeld und Rack-Gerät mit vorbelegtem Rack/Standort; Vorschlag einer freien HE. |
| F16 | Geführter Geräteersatz mit bestehendem oder neuem Ersatzgerät, Auswirkungen, IP-Entscheidung, Versions- und Konfliktprüfung. |
| F17 | Geführter Umzug; Raum-/Dosenregel auch bei Einzeländerung, Sammelbearbeitung und Import im Backend verbindlich. |
| F18 | Fachliche Fingerabdrücke einschließlich Standort und Verbindungsketten, eingefrorene Prüfbestätigung, appendierter Verlauf und lesbare historische Objektbezeichnung. |
| F19 | Versionsschutz für Geräte, Ports und Patchpläne; Geräte-/Portformular zeigt Vergleich und erlaubt bewusste Übernahme eigener Felder. |
| F20 | Abschlusszusammenfassung, Fortschritt, gespeicherte Begründung offener Positionen und regelmäßige Aktualisierung für Teamarbeit. |
| F21 | Hinweisarbeitsliste mit Typ, Schweregrad, Standort, Suche, Zuständigkeit, Fälligkeit und begründeter Zurückstellung. |
| F22 | Serverseitige Historienfilter und cursorbasiertes Nachladen, lesbare Feldänderungen, Objektnamen/-links und zusätzliche Rohdaten. |
| F23 | Konfigurierbare `PUBLIC_LABEL_URL`, berechtigungsgeprüfter Objektresolver und bewusster Mandantenwechsel einschließlich Entwurfsschutz. |
| F24 | Mobile Haupt-/Zusatzaktionen für Raum, Rack und Plan; umbrochene Sicherungs-/Dialogzeilen und erreichbare Exportauswahl. Gemeinsamer Seitenkopf verhindert auch am Desktop, dass viele Aktionen den Titel verdrängen; lange Hinweise bleiben lesbar. |
| F25 | Eindeutige Titel-/Beschreibungs-IDs, Eigentümer je Entwurf, MUI-Fokusführung und geschützte Escape-/Abbrechen-Aktionen. |
| F26 | Eigener Zustand ohne Mandant mit Konto-/Zugangsaktionen statt fehlschlagender Datenrouten. |
| F27 | Filter und Tabellenkonfiguration funktionieren im Arbeitsspeicher bei blockiertem oder vollem Browser-Storage; Kontexttrennung bleibt erhalten. |
| F28 | Importführung mit Vorschau, zurückgesetzten Optionen, Fehlern/Ergebnissen; tatsächliche Import- und Überspringzahlen, Export-Busyzustand und Anleitung für große Systemsicherungen. |
| F29 | Topologie mit Nachbarschaftsfokus, Rackgruppen und gespeicherten Positionen; sichtbarer Scanzeitstand, nächste Ausführung und Fehler-/Wiederholungsaktionen. |
| F30 | Version 1.56.0, Release-Metadaten, Anleitung, Backup-/Integrationshilfe und dauerhafte Browserprüfung einschließlich CI und Fehlerartefakten. |

Die wesentlichen gemeinsamen Komponenten sind
[queryScope.ts](../apps/web/src/api/queryScope.ts),
[unsavedChanges.tsx](../apps/web/src/lib/unsavedChanges.tsx),
[tablePreferences.ts](../apps/web/src/lib/tablePreferences.ts),
[NavigationContext.tsx](../apps/web/src/components/NavigationContext.tsx)
und [port-assignment.ts](../apps/api/src/common/port-status/port-assignment.ts).
Neue Fachmodule liegen unter
[documentation](../apps/api/src/documentation/documentation.module.ts) und
[resources](../apps/api/src/resources/resources.module.ts).

## Erweiterungen aus Abschnitt 8

| Erweiterung | Ergebnis und Umfang |
|---|---|
| Geführter Gerätetausch | Gerätedetail, Auswahl oder Anlage des Ersatzgeräts, atomare Übernahme und nachvollziehbarer Verlauf. |
| Geführter Umzug | Geräteformular mit Quelle/Ziel, Anschluss-/Raumprüfung, IP-Hinweis und Bestätigung; keine automatische Neuplanung einer unbekannten physischen Strecke. |
| Wiederaufnehmbare Raumbegehung | Lokaler und serverseitiger Zwischenstand, Positionsnotizen, Versionskonflikte und Rückkehr aus Korrekturen. |
| Dokumentations-Arbeitsliste | Räume, Racks und Netzwerkknoten nach Prüfbedarf und veraltetem Export, mit eindeutiger Ortsangabe. |
| Prüfverlauf | Separate Prüfereignisse mit Prüfer, Zeitpunkt, Bemerkung und geprüftem Fingerabdruck; Backup eingeschlossen. |
| Kontextbezogene Schnellaktionen | Rack-/Raumanlage, Portanschluss, Begehung und Rücksprung aus Arbeitslisten. |
| Zentrale Exportauswahl | Objekt, Auswahl, Filteransicht, Standort oder Mandant; CSV, XLSX und PDF, separate Schrankdokumentation. |
| Scan-/Prüfhinweise mit Zuständigkeit | Zuweisung, eigene Hinweise, begründete Zurückstellung und Fälligkeit mit Versionsschutz. |
| Fotos und Anhänge an weiteren Objekten | PDF, PNG, JPEG, WebP und Text bis 2 MB pro Anhang; Inhaltsprüfung, Rollen, Download, Löschen und Backup. |
| Kabel-/Streckenmetadaten | Kabel-ID, Typ, Länge, Farbe und Messdatum mit Bindung an den aktuellen Anschluss; Änderungshinweis bei abweichender Verbindung. |
| Gezielte Benachrichtigungen | Persönlich wählbare Kategorien für Prüfstände, Konsistenz, Scans und Sicherungsfehler; Zusammenfassung ohne externe Nachrichten. |
| Optionale Offline-Begehung | 24-Stunden-Lesekopie und lokale Notizen, Service Worker für den Web-Build, bewusster Online-Abgleich mit Versionsprüfung. |
| SSO/MFA | Authenticator-MFA mit verschlüsseltem Geheimnis, Replay-Schutz und einmaligen Wiederherstellungscodes; optionales OpenID Connect mit PKCE/State/Nonce und expliziter Kontozuordnung. |
| Monitoring-/DHCP-/DNS-Anbindung | Konfigurierbarer JSON-Adapter mit Feldhoheit, Vorschau, Mandanten-/IP-/Versionsprüfung und atomarem Abgleich bis 500 Geräte. Anbieterbezogener Abruf benötigt das konkret eingesetzte System. |

Einrichtung und Grenzen:
[INTEGRATIONEN.md](INTEGRATIONEN.md),
[BENUTZERANLEITUNG.md](../BENUTZERANLEITUNG.md#18-neue-arbeitsabläufe-und-sicherheit)
und [BACKUP.md](../BACKUP.md).

## Prüfung und Isolation

Es wurde ausschließlich die künstliche Datenbank
`netzwerkverwaltung_test_review_20261009` auf dem vorhandenen PostgreSQL-Dienst
verwendet. Produktive Tabellen wurden nicht migriert oder für Tests verwendet.
API- und Browserprüfungen laufen nacheinander; die API-Suite setzt ihren
Testbestand zurück. Guard-Prüfungen verhindern die Ausführung gegen einen
Datenbanknamen außerhalb `netzwerkverwaltung_test` / `netzwerkverwaltung_test_*`.
Browser-Fixtures erzeugen eigene Mandanten, Administrator, Techniker, Leser
und einen Benutzer ohne Mandant.

| Prüfung | Zuletzt belegter Status |
|---|---|
| API- und Web-Build | Erfolgreich für den finalen Arbeitsstand. |
| API-/Web-Lint und Release-Metadaten | Erfolgreich für 1.56.0. |
| Unit-Tests | 20 Suites, 204 Tests bestanden. |
| API-Integration | 2 Suites, 74 Tests bestanden mit Testkonfiguration; einschließlich genauer Import-/Überspringzahlen. |
| Browser | 14/14 bestanden, 28 Menü-/Einstellungsansichten, Rack bei 320/375/768/1024/1440 px sowie neun Ansichten bei 320 px im dunklen Modus. |
| Updater | 9 Python-Tests bestanden im isolierten Container. |
| Migrationen | 34 Migrationen erfolgreich auf Testdatenbank; Schema-Diff ohne Abweichung. |
| Docker-Images | API, Web und Updater lokal erfolgreich gebaut (`review-1.56.0`); API-Module einschließlich OIDC laden im Runtime-Image, nginx-Konfiguration gültig. Keine Veröffentlichung. |
| Deployment-Dateien | Produktions-, Container-Station- und Updater-Compose gültig; Shellsyntax der Deploymentskripte geprüft. |
| Sichtprüfung | Rack auf 375/1440 px, Switchdetail auf 1440 px und Sicherung im dunklen Modus auf 320 px visuell kontrolliert; Titel, Hinweise und Aktionen lesbar. |
| Abhängigkeiten | Produktions-Audit: 4 High über Prisma-CLI; gesamter Baum: 20 Moderate + 4 High, keine Critical. Siehe [DEPENDENCY-AUDIT.md](DEPENDENCY-AUDIT.md). |

Dauerhafte Prüffälle:
[review.e2e-spec.ts](../apps/api/test/review.e2e-spec.ts),
[app.e2e-spec.ts](../apps/api/test/app.e2e-spec.ts),
[review.spec.ts](../apps/web/tests/review.spec.ts),
[run-browser-tests.mjs](../scripts/run-browser-tests.mjs)
und [CI](../.github/workflows/ci.yml).

Der Browserbericht liegt nach dem Lauf unter
[playwright-report/index.html](../apps/web/playwright-report/index.html).
Die Screenshots liegen unter `apps/web/test-results` und werden zusammen mit
Fehler-Traces in der CI aufbewahrt. Während der Abschlussprüfung wurden die
unnötige Entwurfswarnung bei vorbelegten Netzwerkknoten und ein verdrängter
Titel im Switchdetail gefunden und behoben. Die gespeicherte Ansicht wird
gegen zwischenzeitlich geänderte Filter **und** Spalten geprüft. Die Suite
verwendet gültige Refresh-Sitzungen weiter, ohne das Login-Limit abzuschalten.

## Abdeckung der ursprünglichen Prüfmatrix

„Automatisiert“ bezeichnet konkrete vorhandene Testfälle für den Kernablauf.
„Teilweise“ bedeutet, dass einzelne Varianten oder die vollständige praktische
Abnahme des ursprünglichen Falls nicht durchgeführt wurden.

| ID | Nachweis / verbleibende praktische Prüfung |
|---|---|
| T01 | API-Auth/RBAC und Browser-Deep-Link/Reload automatisiert; vollständiger Zeitablauf einer lange geöffneten Sitzung teilweise. |
| T02 | Zwei Browser-Tabs mit getrennten Mandanten, Request-Headern und Reload automatisiert. |
| T03 | Verschachtelte Formularentwürfe und Weiterbearbeiten/Verwerfen im Browser; sämtliche Wechsel je Formulartyp teilweise. |
| T04 | Administrator, Techniker und Leser in API/Browser; nicht jede Kombination sämtlicher Endpunkte erneut manuell ausgeführt. |
| T05 | Mandantenloser Leser im Browser; Zugriffsentzug während jeder geöffneten Ansicht teilweise. |
| T06 | Standort-CRUD in API-Bestand; vollständige Bedienfolge der Sammelanlage teilweise. |
| T07 | Inline-Raumdialog und Schutz des äußeren Entwurfs im Browser. |
| T08 | Rack-/Kollisionsregeln in API und Export; physisches Foto-/Drag-/Touch-Szenario teilweise. |
| T09 | Regressionstest für gleichnamige Einbauten und gemischte HE im Schrankreport. |
| T10 | Anschluss-/Portregeln in Unit- und API-Tests; alle physischen Anschlussvarianten teilweise. |
| T11 | Konkurrierende Patch-/Gerätezuordnung mit atomarem Konflikt in API-Tests. |
| T12 | Port-/Batchregeln und Versionsschutz in API; komplette Porttastaturbedienung teilweise. |
| T13 | Dosen-/Geräte- und Statusregeln in API; jede Export-/UI-Variante teilweise. |
| T14 | Veralteter Umzug, Geräteersatz, Wiederholung und Rollback automatisiert; kompletter Sammelumzug im Browser teilweise. |
| T15 | VLAN- und Portregeln in API-Bestand; alle Ansichten nach Sammeländerung teilweise. |
| T16 | Techniker-Reservierungsübernahme und Konflikt in API; Anlage aus Reservierung im Browser. |
| T17 | Spalten-/Storage-Prüfung und Wiederherstellung zuvor veränderter Filter/Spalten aus gespeicherter Ansicht im Browser; jede Sortierspalte teilweise. |
| T18 | Stabile semantische Spalten-/Ansichtsdaten umgesetzt; vollständige Laufzeit-Rollenänderung mit alten Ansichten teilweise. |
| T19 | Blockierter Browser-Storage mit weiter funktionierenden Filtern/Spalten automatisiert. |
| T20 | CSV-Dateidubletten: gleiche Vorschau-/Importmengen automatisiert. |
| T21 | Importvalidierung in vorhandenen API-/Unit-Tests; sämtliche UI-Optionen und Teilfehlerkombinationen teilweise. |
| T22 | Planstatus und Umsetzung in API, offene Positionen mit gespeicherter Begründung automatisiert. |
| T23 | Versionskonflikte in API und zwei echte Browser-Sitzungen mit Vergleich/Übernahme am Gerät. |
| T24 | Scan-Dienste/Statusführung im Code; echte SNMP-Geräte, Teilabbrüche und Neustart unter Last offen. |
| T25 | Übernahme-/Belegungsregeln in API und Graph im Browser; echter LLDP-Soll/Ist-Abgleich offen. |
| T26 | Zwischenstand, Objektbearbeitung und Rückkehr im Browser; Offline-Notizen einschließlich Reload automatisiert. |
| T27 | Vollständige Verbindungskette, eingefrorene Prüfung und Verlauf in API; jede visuelle Exportvariante teilweise. |
| T28 | ZIP/JSON, Fotos im vorhandenen API-Bestand sowie neue Prüfdaten/Ansichten/Anhänge mit ID-Neuzuordnung und unverändertem Fingerabdruck automatisiert. |
| T29 | Such-/Resolverwege in API, konkrete URL-Ziele umgesetzt; vollständige Such-/MAC-Matrix teilweise. |
| T30 | Portresolver mit Mandantenberechtigung in API; echte Smartphonekamera und gedruckte Etiketten offen. |
| T31 | Serverseitiger Treffer jenseits von 500 Historieneinträgen automatisiert. |
| T32 | Exportformatter-/Reporttests und Browser-CSV-Download; reale Druckausgabe mit langen Angaben offen. |
| T33 | Rack bei 320/375/768/1024/1440 px, verschachtelte Dialoge und mobile Aktionen im Browser; sämtliche Tastatur-/Touchfolgen und Screenreader teilweise. |
| T34 | Helle Rack-/Switch-Sichtprüfung und dunkle 320-px-Menüprüfung bestanden. 200-%-Zoom und vollständige Fehler-/Leerzustandsmatrix teilweise. |
| T35 | 9 Updater-Tests und Docker-Build; echte Installation mit Update/Wiederanlauf auf einer gesonderten Zielinstallation offen. |

## Installation und noch benötigte Umgebung

Die Migrationen sind Teil des Arbeitsstands und werden beim regulären
Deployment mit `prisma migrate deploy` angewendet. Vor Installation eine
Systemsicherung einschließlich `NV_SECRET_KEY` erstellen. Für MFA muss dieser
Schlüssel dauerhaft erhalten bleiben. `PUBLIC_LABEL_URL` auf die dauerhafte
Adresse der Installation setzen; Offline-Vorbereitung benötigt HTTPS oder
localhost und den produktiven Web-Build.

Für einen realen SSO-Test werden Issuer, Clientregistrierung, Redirect-URI,
bestätigte Subjects und gegebenenfalls der MFA-ACR des eingesetzten Anbieters
benötigt. Monitoring-/DHCP-/DNS-Abrufe benötigen Produkt, Format und Zugang.
SNMP-/LLDP-Abnahme, Smartphonekamera, physischer Druck und Updateinstallation
benötigen reale Geräte beziehungsweise eine getrennte Zielinstallation.
Diese äußeren Voraussetzungen sind keine stillschweigend als bestanden
geführten Prüfungen. Es wurde nichts produktiv ausgerollt oder veröffentlicht.
