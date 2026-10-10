# Projektanalyse: Funktionen, UI, Bedienbarkeit und Zusammenspiel

Stand: 9. Oktober 2026 · Arbeitsstand: Version 1.55.0

> **Umsetzungsstand vom 10. Oktober 2026:** Die Codeumsetzung für Version
> 1.56.0 und die automatisierte Abschlussprüfung sind im
> [Umsetzungsbericht](UMSETZUNG-2026-10-09.md) dokumentiert. Dort stehen die
> Zuordnung aller Befunde, die Erweiterungen, bestandene Tests und noch offene
> praktische Prüfungen. Die folgende Analyse beschreibt den Ausgangsstand.

## 1. Auftrag und Ergebnis

Das Projekt wurde erneut ausgehend von Navigation, Datenmodell, gemeinsamen Komponenten und den fachlichen Arbeitsabläufen untersucht. Ziel ist eine Entscheidungsgrundlage für Verbesserungen an Funktionen, Oberfläche, Bedienung und Erweiterungen. **In diesem Analysedurchlauf wurde kein Anwendungscode geändert.**

Die Anwendung besitzt bereits einen umfangreichen und brauchbaren Funktionsbestand. Standortstruktur, Rackansicht, Verkabelung, Portbearbeitung, IPAM, Patchplanung, SNMP-Erkennung, Suche, QR-Etiketten, Sicherung und Updates sind vorhanden. Viele Empfehlungen aus der Analyse vom September wurden bereits umgesetzt. Der größte weitere Nutzen liegt in der zuverlässigen Verbindung dieser Funktionen: Ein Wechsel des Kontextes muss Eingaben erhalten, eine Änderung muss alle betroffenen Ansichten aktualisieren, und Vorschau, Ausführung, Dokumentation und Sicherung müssen denselben Sachstand abbilden.

Die wichtigsten nächsten Arbeiten sind:

1. Mandantenkontext zwischen Anzeige, Browser-Tabs und API-Anfragen vereinheitlichen.
2. Schutz ungespeicherter Eingaben über alle Wechsel und Formulartypen vervollständigen.
3. Portbelegungen über alle schreibenden Wege gleich und innerhalb der Transaktion prüfen.
4. Den bereits vorbereiteten atomaren Übergang von IP-Reservierung zu Gerät in die Oberfläche integrieren.
5. CSV-Vorschau und tatsächlichen Import auf ein gemeinsames Abgleichverfahren bringen.
6. Prüfstände, Schrankdokumentation, Raumbegehung und Backup fachlich vervollständigen.
7. Tabellenansichten, Sortierung, Suchziele und Standortkontext vereinheitlichen.
8. Wiederholbare Browserprüfungen für die vollständigen Arbeitsabläufe etablieren.

Eine Freigabe als vollständig funktionsgeprüft lässt sich aus diesem Bericht **nicht** ableiten. Er ist ein umfassendes Quelltext- und Integrationsreview mit ausgewählten isolierten Reproduktionen. Die visuelle Abnahme und Tests gegen eine laufende Anwendung mit eigener Testdatenbank sind gesondert ausgewiesen.

## 2. Prüfgrundlage und Aussagekraft

### 2.1 Untersuchte Grundlage

- Lokaler, bereits vor dieser Analyse geänderter Arbeitsstand auf Basis des Commits `aabbbb3`; Paketversion 1.55.0.
- Frontend-Routen, Navigation, gemeinsame Formular-, Tabellen-, Auswahl-, Such- und Zustandskomponenten.
- Listen und Detailseiten für Standorte, Räume, Racks, Patchfelder, Datendosen, Netzwerkknoten, Geräte, VLANs und IPAM.
- Patchplanung, Topologie, Konsistenzprüfung, Änderungsverlauf, Dokumentation und Raumbegehung.
- Einstellungen für Konto, Rollen/Mandanten, SNMP, Sicherung, Betrieb und Updates.
- Relevante Backend-Dienste, Rollen- und Mandantenführung, Prisma-Datenmodell, neue Migration, vorhandene API-Tests und CI.
- Benutzeranleitung sowie frühere Analyse, Entscheidungsvorlage und Backlog als Vergleich. Alte Befunde wurden nicht ungeprüft übernommen.

Der Arbeitsstand enthält zahlreiche noch nicht eingecheckte Änderungen und neue Dateien. Vorhandensein im Quelltext bedeutet deshalb weder Veröffentlichung noch erfolgreiche Migration in einer Installation.

### 2.2 Kennzeichnung der Befunde

| Kennzeichen | Bedeutung |
|---|---|
| **R** | Mit künstlichen Daten isoliert reproduziert; keine produktive Datenbank verwendet. |
| **Q** | Durch konkrete Quelltextstellen belegter Ablauf, fehlende Integration oder widersprüchliche Logik. Die vollständige Laufzeitreproduktion steht noch aus. |
| **P** | Plausibles Risiko oder eine visuelle/bedienbezogene Frage, die einen Praxistest benötigt. |
| **V** | Produkt- oder Bedienverbesserung; kein behaupteter Defekt. |

Prioritäten:

- **P1:** Vor einer breiten Freigabe des vorliegenden Arbeitsstands bearbeiten; betrifft Datenkontext, Datenkonsistenz, Eingabeverlust oder verlässliche Sicherung.
- **P2:** Hoher praktischer Nutzen für den täglichen Arbeitsablauf und die Verständlichkeit.
- **P3:** Ausbau nach Stabilisierung der Kernabläufe; abhängig von tatsächlichem Bedarf.

Aufwand ist grob relativ eingeordnet: **S** = lokal begrenzte Änderung, **M** = mehrere Komponenten/Dienste, **L** = eigener fachlicher Ausbau mit Datenmodell und Tests. Es handelt sich nicht um eine Aufwandsschätzung in Personentagen.

### 2.3 Tatsächlich durchgeführte und noch offene Prüfungen

| Prüfung | Status |
|---|---|
| Quelltext- und Integrationsreview der nachfolgend beschriebenen Bereiche | Durchgeführt |
| Geräteimport mit identischen CSV-Zeilen: Vorschau gegenüber Ausführung | Reproduziert, siehe F05 |
| Schrankübersicht bei gleichen Namen und gemischten Höheneinheiten | Reproduziert, siehe F07 |
| Gruppierung zweier Gebäude mit jeweils einer Etage „EG“ | Reproduziert, siehe F11 |
| Zusätzliche serverseitige Renderprobe für den Sortierkonflikt | Nicht erfolgreich abgeschlossen; F10 wird als Q geführt |
| Vollständige Sichtprüfung bei verschiedenen Bildschirmgrößen, Zoom und Farbmodi | Offen |
| Vollständige Bedienprüfung mit Tastatur, Touch und Screenreader | Offen |
| API-/DB-Integration einschließlich konkurrierender Benutzeraktionen | Offen |
| Echte SNMP-/LLDP-Geräte, Kameras, Drucker und Updateinstallation | Offen |

Aus dem vorherigen Arbeitsdurchlauf liegen erfolgreiche API-/Frontend-Builds, Lint-Prüfungen, 183 bestehende Unit-Tests sowie anschließend ein zusätzlicher Dokumentations-Regressionstest vor. Außerdem wurden Port-Direktanschluss und Formularwarnung isoliert im Browser geprüft. Diese Ergebnisse sind **keine neue Gesamtprüfung dieses Analysedurchlaufs** und ersetzen die offenen Prüfungen nicht.

Beim aktuellen Umgebungscheck war Docker mit dem Container `netzwerkverwaltung-db` auf Port 5432 erreichbar. Auf den geprüften üblichen lokalen Web-/API-Ports war keine Anwendung aktiv. Die frühere Aussage „Docker läuft nicht“ beschreibt damit nicht mehr den aktuellen Zustand. Es wurde keine Anwendung gegen Bestandsdaten gestartet; insbesondere können bereits beim API-Start Hintergrundfunktionen Scan-Datensätze verändern (`topology.module.ts`, `onModuleInit`). Eine zusätzliche Test-URL wurde bis zur Erstellung dieses Berichts nicht bereitgestellt.

Für zwei Reproduktionen wurden vorhandene kompilierte Backend-Module mit künstlichen Datenbankobjekten im Arbeitsspeicher aufgerufen; die zugehörigen Quelltextstellen wurden zusätzlich gelesen. Für die Etagenprüfung wurde der aktuelle TypeScript-Helfer ausschließlich im Arbeitsspeicher übersetzt und ausgeführt. Ein zusätzlicher Renderprüfversuch scheiterte zunächst an der React-Auflösung des Prüfaufbaus. Der korrigierte Versuch wurde anschließend von der automatischen Freigabeprüfung wegen fehlenden Workspace-Guthabens nicht gestartet. Daraus wird kein Fehler der Anwendung abgeleitet; die Anwendung besitzt bereits eine React-Deduplizierung in der Vite-Konfiguration.

## 3. Bereits vorhandene Stärken

Diese Funktionen sollten erhalten und bei Erweiterungen als Grundlage genutzt werden:

- Gemeinsamer `PageHeader` mit mobilen Aktionsmenüs, Filterbereich und Filterchips.
- Zentrale Lade-, Fehler-, Leer- und Nicht-gefunden-Zustände; Navigation setzt die Fehlergrenze zurück.
- Rollenabhängige Schreib-/Löschaktionen sowie serverseitige Rollen- und Mandantenprüfungen.
- Standortbaum mit Sammelanlage und Inline-Raumanlage über den `RoomPicker`.
- Raumdetail mit Kontextaktionen für Datendose, Gerät und Rack.
- Port-Raster und editierbare Porttabelle, Sammelbearbeitung, Vorschau und Konfliktrückmeldung.
- Direkter Geräteanschluss am Port mit bedarfsgerecht geladener Geräteauswahl.
- Gemeinsame Verbindungsketten und Links auf konkrete Switch- und Patchfeld-Ports.
- IPAM mit Subnetzen, Konflikthinweisen, Reservierungen und Vorschlag einer freien Adresse.
- Patchplan mit Entwurf, Freigabe, Prüfung, Umsetzung und serverseitigen Erledigt-Häkchen.
- Automatische Topologiescans, Soll/Ist-Abgleich und Übernahme erkannter Verbindungen.
- Benannte Ansichten je Benutzer und Mandant.
- CSV-Import mit Vorlage, Spaltenzuordnung, Vorschau und herunterladbaren Meldungen.
- Schrank-PDF, QR-Etiketten und Mandanten-Backup einschließlich Rack-Fotos.
- Getrennter Update-Dienst, Passwortbestätigung für Installation, Betriebsanzeige und Auditlog.
- Erste-Schritte-Checkliste im Dashboard und umfangreiche Suchmöglichkeiten.

Insbesondere sind „erstmals Tabellenbearbeitung“, „erstmals Inline-Raumanlage“, „erstmals gespeicherte Ansichten“, „erstmals mobile Seitenköpfe“ und „erstmals Rack-Fotos im Backup“ keine passenden neuen Featurevorschläge mehr.

## 4. Bewertung aller Menü- und Funktionsbereiche

Die Bewertung dieser Tabelle beruht auf dem Quelltext und den definierten Abläufen; sie behauptet keine bereits durchgeführte visuelle Abnahme jeder Seite.

| Bereich | Vorhandener Nutzen | Wichtigste Verbesserung bzw. Prüffrage |
|---|---|---|
| Anmeldung/Sitzung | Geschützter Zugriff, Wiederherstellung, Rückkehr zum ursprünglichen Link | Mandantenlose Benutzer verständlich führen; mehrere Tabs und Sitzungswechsel testen. |
| Hauptnavigation | Sinnvolle Gruppen für Verkabelung, Netzwerk und Betrieb | Aktuellen Standortkontext besser zwischen Menüs mitführen; globale Suche und Kontextaktionen verbinden. |
| Dashboard | Kennzahlen, Hinweise, letzte Änderungen, zuletzt geöffnet, Einstiegshilfe | Prüfstand/Handlungsbedarf verdichten; optionale Erstschritte abschließbar machen. |
| Standorte | Hierarchie, Reihenfolge, Einzel- und Sammelanlage | Aus Suchtreffern gezielt zur richtigen Gebäude-/Etagenposition springen. |
| Raumdetail | Raumbezogene Objekte und Anlegeaktionen | Begehung ohne Fortschrittsverlust mit Objektbearbeitung verbinden. |
| Racks | Standortgruppen, Detailansicht, Einbauten, Foto | Switch/Patchfeld direkt mit vorbelegtem Rack anlegen; Schrankübersicht korrigieren. |
| Patchfelder | Portansicht, Zuordnung von Dosen, Strecken, Sammelaktionen | Einheitliche Anschlussprüfung und durchgängige Cache-Aktualisierung. |
| Datendosen | Standortfilter, Defektstatus, Anschlüsse, Import, Sortierung | Zwei Sortiermechanismen zusammenführen; Gebäude in Gruppen sichtbar machen. |
| Patchplanung | Planen, Freigeben, Prüfen, Umsetzen, Abarbeiten | Endgültige Prüfung innerhalb der Umsetzung; Zusammenarbeit und Statuswechsel prüfen. |
| Netzwerkknoten | Switch/SD-RED, Raster/Tabelle, Ports, SNMP, Export | Sofort gespeicherte Aktionen und Entwürfe überall klar unterscheiden. |
| Topologie | Scan, Nachbarn, bestätigte Links, Graph, Soll/Ist | Nach Übernahme auch Port-/Geräteansichten aktualisieren; Fehler einzelner Abfragen sichtbar halten. |
| VLANs | Stammdaten, Sammelbearbeitung, zugehörige Objekte | Spaltensemantik verbessern; Anzahl und Zugehörigkeit konsistent über Portänderungen aktualisieren. |
| IP-Adressen | Subnetze, Belegungen, Konflikte, Reservierungen | Reservierung atomar in Gerät überführen; Suchtreffer gezielt öffnen. |
| Geräte | Liste, Raum/Anschluss, Lebenszyklus, Verlauf | Gerätetausch als geführte Aktion nutzbar machen; Raum und Dose konsistent halten. |
| Konsistenzprüfung | Zentrale Hinweise mit Sprung zum Objekt | Filtern, priorisieren, erneut prüfen und zum bearbeiteten Hinweis zurückkehren. |
| Änderungen | Änderungsverlauf mit Vorher-/Nachherwerten | Begrenzte Ergebnismenge deutlich machen; Namen/Links und lesbare Feldänderungen statt vorwiegend JSON. |
| QR-Scan/Etiketten | Direkter mobiler Einstieg in Objekte | Mandantenkontext und dauerhaft gültige Basis-URL berücksichtigen. |
| Suche | Viele Objektarten, IP/MAC, Seriennummern | Zielseiten sollen das gesuchte Objekt aufklappen, markieren oder direkt öffnen. |
| Mein Konto | Profil, Passwort, Standardmandant, eigener Export | Entwurfswarnung ergänzen; Kontextwechsel nach Profilaktualisierung prüfen. |
| Benutzer | Rollen, Zuordnung, Kontoverwaltung | Berechtigungsänderungen in offenen Sitzungen und leere Mandantenzuordnung testen. |
| Mandanten | Trennung, Funktionen, Einstellungen | Explizite Übersicht, welche Einstellungen global und welche mandantenbezogen gelten. |
| SNMP | Zugangsdaten, Vererbung, Tests und Scanintervall | Ungespeicherte Änderungen schützen; nächsten Lauf und betroffene Knoten zeigen. |
| Sicherung | Export, Vorschau, Import als neuer Mandant | Prüfstände ergänzen; Umfang und Ausschlüsse klar beschreiben; Fortschritt und kleine Displays prüfen. |
| Audit-Einstellungen | Aufbewahrung und Bereinigung | Auswirkungen und Geltungsbereich verständlich darstellen; Ausführung separat testen. |
| Betrieb | Health, Version, Laufzeit, Zähler | Letzte erfolgreiche Sicherung/Prüfung und handlungsfähige Fehlerhinweise ergänzen. |
| Updates | Prüfung, Installation, Verlauf/Status | Abschluss mit erreichbarer Anwendung, passender UI-Version und Wiederanlauf prüfen. |
| Versionshinweise/Anleitung | Nachvollziehbare Entwicklung und Hilfe | Neue noch unvollständige Funktionen korrekt einordnen und nach Fertigstellung dokumentieren. |

## 5. Befunde mit hoher Priorität

### F01 · Mandantenkontext kann zwischen Browser-Tabs auseinanderlaufen

**Priorität P1 · Nachweis Q · Aufwand M**

Der ausgewählte Mandant steht global in `localStorage` unter `nv_tenant`. Der Request-Interceptor liest diesen Wert bei jeder Anfrage. Anzeige und Query-Kontext werden dagegen je Tab über Zustand und `queryScope` gehalten. Der Mandanten-Store synchronisiert fremde `storage`-Änderungen nicht.

**Konkreter Ablauf:** Tab A zeigt Mandant A. In Tab B wird zu Mandant B gewechselt. Die nächste Anfrage von Tab A kann dadurch bereits den Header für B senden, während in Tab A weiterhin A angezeigt wird. Bei einem Benutzer mit Zugriff auf beide Mandanten verhindert die serverseitige Berechtigungsprüfung diese Kontextverwechslung nicht. Das ist kein Nachweis einer Umgehung serverseitiger Mandantenrechte, sondern ein Fehler zwischen sichtbarem Arbeitskontext und angefragtem Mandanten.

**Empfehlung:** Eine verbindliche Kontextquelle für Header, Anzeige und Cache verwenden. Entweder ist der Mandant tabbezogen oder der Wechsel wird einschließlich Warnung vor offenen Eingaben tabübergreifend synchronisiert. Laufende Mutationen müssen ihren ursprünglichen Kontext behalten.

**Abnahme:** Zwei Tabs mit verschiedenen Mandanten; Lesen, Anlegen, Bearbeiten und Wechsel während einer laufenden Anfrage. Kein Datensatz darf unter einer abweichenden Mandantenanzeige gelesen oder angelegt werden.

**Belege:** [tenant.ts](../apps/web/src/store/tenant.ts), insbesondere `KEY`, `setCurrent`; [client.ts](../apps/web/src/api/client.ts), Request-Interceptor ab Zeile 30; [queryScope.ts](../apps/web/src/api/queryScope.ts); [Layout.tsx](../apps/web/src/components/Layout.tsx), `switchTenant` ab Zeile 212.

### F02 · Schutz ungespeicherter Eingaben ist nicht durchgängig

**Priorität P1 · Nachweis Q/P · Aufwand M**

Der globale Schutz ist vorhanden, wird aber nicht von allen Kontextwechseln und Formularen benutzt. `switchTenant` setzt den Mandanten vor einer eventuellen Navigation. Der `Layout`-Schlüssel in `App.tsx` ändert sich mit dem Mandanten und kann dadurch den bearbeiteten Inhalt aushängen. Auch Abmeldung muss als eigener Zustandswechsel betrachtet werden. Kontoeinstellungen und SNMP-Einstellungen besitzen eigene Eingabestände, sind aber nicht an `useUnsavedChanges` angeschlossen. Das neue Direktgerät-Formular im Portbereich hat ebenfalls keinen eigenen Eintrag im Schutzmechanismus.

Bei allgemeinen Dialogen ohne explizites `dirty` wird der Zustand über DOM-Felder und Änderungsereignisse geschätzt. Programmgesteuerte Änderungen, beispielsweise „Nächste freie“ am IP-Feld, sind damit gesondert zu prüfen. Ein einfacher Textfeldtest deckt diese Fälle nicht ab.

**Empfehlung:** Einheitlichen Entwurfszustand aus den Formulardaten ableiten. Mandantenwechsel und Abmeldung erst nach erfolgreicher Entscheidung ausführen. Kontoeinstellungen, SNMP, Direktgerät-Anlage, Tabellenbearbeitung und verschachtelte Dialoge einbeziehen.

**Abnahme:** Je Formulartyp Text ändern, Auswahl ändern, programmatisch vorbelegen, Zurücksetzen, Tab wechseln, Mandant wechseln, abmelden, Browser-Zurück, Dialog schließen. „Weiterbearbeiten“ erhält alles; „Speichern“ darf erst nach Erfolg wechseln; „Verwerfen“ hat einen klaren Geltungsbereich.

**Belege:** [App.tsx](../apps/web/src/App.tsx), `Layout key`; [Layout.tsx](../apps/web/src/components/Layout.tsx); [FormDialog.tsx](../apps/web/src/components/FormDialog.tsx); [unsavedChanges.tsx](../apps/web/src/lib/unsavedChanges.tsx); [AccountTab.tsx](../apps/web/src/pages/settings/AccountTab.tsx); [SnmpDefaultTab.tsx](../apps/web/src/pages/settings/SnmpDefaultTab.tsx); [PortCabling.tsx](../apps/web/src/components/switch/PortCabling.tsx).

### F03 · Anschlussregeln sind über mehrere Schreibwege verteilt

**Priorität P1 · Nachweis Q/P · Aufwand M–L**

Geräteanlage und Geräteänderung verwenden bereits `assertPortAssignment` innerhalb einer serialisierbaren Transaktion. Patchfeldzuordnung, direkte Links, Topologieübernahme und Patchplanumsetzung besitzen eigene Prüfungen. Bei der Patchplanumsetzung wird der Plan vor der Transaktion geprüft; innerhalb der Transaktion wird anschließend hauptsächlich die aktuelle Patchfeldzuordnung gelesen und geändert. Eine zwischenzeitlich neu entstandene Geräte- oder Uplinkbelegung wird dort nicht in gleicher Weise erneut geprüft.

Zusätzlich berücksichtigt `checkPlan` `linkedPortId`, lädt aber `linkedFrom` nicht. Das ist vor allem für bestehende einseitige Verknüpfungen bzw. importierte Altdaten relevant. Normale neue Direktverbindungen werden in anderen Wegen bereits beidseitig geschrieben.

**Empfehlung:** Eine gemeinsame fachliche Belegungsprüfung für alle Wege verwenden, einschließlich beider Uplinkrichtungen und Strecken. Endgültige Prüfung und Schreiben müssen sich auf denselben Transaktionszustand beziehen. Konflikte sollen einheitlich den belegenden Anschluss nennen. Serialisierungskonflikte benötigen eine verständliche Wiederholungs-/Konfliktbehandlung; der Prisma-Filter behandelt `P2034` derzeit nicht eigens.

**Abnahme:** Zwei gleichzeitig gestartete Aktionen für denselben Port, darunter Gerät gegen Patchplan, Topologie gegen Direktanschluss und zwei Patchpläne. Genau eine gültige Zuordnung bleibt bestehen; die andere Aktion erhält einen verständlichen Konflikt.

**Belege:** [port-assignment.ts](../apps/api/src/common/port-status/port-assignment.ts); [devices.module.ts](../apps/api/src/devices/devices.module.ts), `create`/`update`; [ports.module.ts](../apps/api/src/ports/ports.module.ts); [patchplans.module.ts](../apps/api/src/patchplans/patchplans.module.ts), `itemInclude`, `checkPlan`, `implement`; [topology.module.ts](../apps/api/src/topology/topology.module.ts), `confirm`; [prisma-exception.filter.ts](../apps/api/src/common/prisma/prisma-exception.filter.ts).

### F04 · Reservierung zu Gerät: vorbereitete atomare Funktion wird nicht benutzt

**Priorität P1 · Nachweis Q · Aufwand M**

Das Backend unterstützt `reservationId` bei der Geräteanlage. Damit können Adresse geprüft, Gerät angelegt und Reservierung in derselben Transaktion entfernt werden. Im Frontend wird diese ID nicht übergeben. Dort wird zuerst ein normales Gerät erstellt und anschließend separat gefragt, ob die Reservierung gelöscht werden soll.

Das erzeugt einen zwischenzeitlichen bzw. bleibenden IP-Konflikt. Techniker dürfen ein Gerät anlegen, die normale Löschroute für Reservierungen ist jedoch auf Administratoren beschränkt. Der Folgedialog kann einem Techniker damit eine Aktion anbieten, die anschließend abgelehnt wird. Außerdem behauptet der Dialog die Übernahme der ursprünglichen Adresse, auch wenn diese im Geräteformular geändert wurde.

**Empfehlung:** „Reservierung in Gerät umwandeln“ als eigenständigen, atomaren Ablauf ausführen. Die Reservierungs-ID an das Geräteformular übergeben. Bei Änderung der IP muss der Benutzer ausdrücklich zwischen Übernahme und unabhängiger Neuanlage wählen können.

**Abnahme:** Administrator und Techniker können dieselbe erlaubte Umwandlung erfolgreich abschließen. Bei Konflikt oder Fehler bleiben Gerät/Reservierung konsistent. Bei abweichender IP wird die ursprüngliche Reservierung nicht versehentlich entfernt.

**Belege:** [Ipam.tsx](../apps/web/src/pages/Ipam.tsx), `deviceFrom`, `releaseAsk`, Zeilen 394–399 und 620–645; [DeviceFormDialog.tsx](../apps/web/src/components/device/DeviceFormDialog.tsx), `save`; [devices.module.ts](../apps/api/src/devices/devices.module.ts), `create`; [ipam.module.ts](../apps/api/src/ipam/ipam.module.ts), Reservierungs-Löschroute.

### F05 · Geräteimport: Vorschau und Ausführung unterscheiden sich bei Dateidubletten

**Priorität P1 · Nachweis R · Aufwand M**

Bei jeder CSV-Zeile werden die vorhandenen Geräte neu aus dem Datenbestand gelesen. Im Probelauf entstehen keine zusätzlichen Datensätze. Im echten Lauf beeinflusst die erste Zeile deshalb den Abgleich einer identischen zweiten Zeile, im Probelauf hingegen nicht.

**Reproduktion im Arbeitsspeicher:** Datei mit zwei identischen Zeilen `Test-AP;ACCESS_POINT` bei leerem Gerätebestand:

| Modus | Neu | Übersprungen | Tatsächlich gespeicherte künstliche Datensätze |
|---|---:|---:|---:|
| Vorschau | 2 | 0 | 0 |
| Ausführung | 1 | 1 | 1 |

Der Test bestätigt einen Unterschied im Planungsverfahren; er benötigt keine gleichzeitige externe Änderung.

**Empfehlung:** Den vollständigen Import vorab in einem gemeinsamen Arbeitsbestand simulieren. Zeilen innerhalb derselben Datei müssen sich gegenseitig beeinflussen. Beim Ausführen den Plan erneut validieren und Abweichungen klar melden. Anzeige um eindeutige Kategorien „neu“, „aktualisiert“, „unverändert“, „übersprungen“ und „Konflikt“ ergänzen.

**Abnahme:** Identische Datei, gleicher Ausgangsbestand und gleiche Optionen ergeben in Vorschau und Ausführung dieselben Kategorien und Mengen. Tests auch mit doppelter MAC, Seriennummer, expliziter ID und aktiviertem Aktualisieren.

**Belege:** [import.module.ts](../apps/api/src/import/import.module.ts), `importDevices`, insbesondere Zeilen 203–224; [CsvImportDialog.tsx](../apps/web/src/components/CsvImportDialog.tsx).

### F06 · Neue Prüfstände fehlen im Mandanten-Backup

**Priorität P1 · Nachweis Q · Aufwand M**

`DocumentationRecord` speichert Bestätigung, Prüfer, Fingerabdruck, Exportstand und Bemerkung. Diese Daten stehen weder in den exportierten Listen noch in der Backup-Validierung bzw. Wiederherstellung. Der Benutzer erhält beim Wiederherstellen deshalb die Hardware und Verkabelung, aber nicht die zugehörigen neuen Prüfstände.

Zusätzlich fehlen benannte Ansichten und die Einstellungen für automatische Topologiescans im exportierten Mandantenobjekt. Benutzer, Auditdaten und SNMP-Zugangsdaten sind teilweise bewusst ausgenommen; diese Ausschlüsse müssen von versehentlich nicht integrierten neuen Fachdaten unterschieden werden. Ein Backup als neuer Mandant verlangt für Prüfer und personenbezogene Ansichten eine ausdrückliche Zuordnungsstrategie.

**Empfehlung:** Sicherungsumfang versionieren und dokumentieren. Prüfstände einschließlich Objekt-ID-Remapping ergänzen. Festlegen, ob historische Prüfernamen als Text erhalten bleiben oder als nicht mehr zugeordneter Benutzer gekennzeichnet werden. Scanzeitplan und Ansichten entweder geeignet übernehmen oder ausdrücklich als ausgeschlossen anzeigen.

**Abnahme:** Export → Import als neuer Mandant → Vergleich von Objekten, Anschlüssen, Fotos, Prüfzeitpunkten, Bemerkungen und Einstellungen. Alte Backups bleiben lesbar. Nicht übertragbare Prüferzuordnungen werden verständlich erklärt.

**Belege:** [schema.prisma](../apps/api/prisma/schema.prisma), `DocumentationRecord`; [backup.module.ts](../apps/api/src/backup/backup.module.ts), `export` und `importInto`; [backup-validation.ts](../apps/api/src/backup/backup-validation.ts), `BACKUP_LISTS`; [BackupTab.tsx](../apps/web/src/pages/settings/BackupTab.tsx).

## 6. Konkrete Funktions- und Bedienverbesserungen

### F07 · Schrankübersicht kann gleichnamige Einbauten verlieren

**P1 · R · Aufwand S–M**

Die Übersicht erzeugt zunächst gemischte Einbauzeilen. Anschließend entfernt sie alle Zeilen, die mit einem Switch-Hostnamen enden, und hängt Switches erneut an. Damit wird ein Patchfeld oder Rack-Gerät mit demselben Namen ebenfalls entfernt. Die anschließend angehängten Switches stehen außerdem nicht mehr in der gemeinsamen HE-Sortierung.

Reproduziert mit Switch `SW-01` auf HE 40, Patchfeld `SW-01` auf HE 20 und `Panel-B` auf HE 10: Die Übersicht enthielt nur `Panel-B` auf HE 10 und den Switch auf HE 40. Das Patchfeld auf HE 20 fehlte.

**Verbesserung:** Einbauten über Typ und ID identifizieren, Positionen vor dem Sortieren zusammenführen, anschließend genau einmal sortieren. **Abnahme:** Gleichnamige Objekte bleiben erhalten; alle Einbauten erscheinen in derselben HE-Reihenfolge.

Quelle: [documentation.module.ts](../apps/api/src/documentation/documentation.module.ts), `snapshot('rack', ...)`.

### F08 · Dokumentationskarten und fachliche Daten können unterschiedliche Aktualität haben

**P2 · Q · Aufwand M**

Die neuen Karten benutzen eigene `documentation`-Queries. Gemeinsame Port-Invalidierungen enthalten diese nicht. Auch Geräteänderungen aktualisieren beispielsweise Geräte, Räume und Switches, aber nicht alle IPAM-/Reservierungs- und Dokumentationsdaten. Topologieübernahmen aktualisieren überwiegend Topologie-Queries. Eine Ansicht kann dadurch einen alten Prüfstand oder eine alte Belegung zeigen, obwohl eine zugehörige Änderung bereits gespeichert ist.

**Verbesserung:** Eine Abhängigkeitsmatrix für Mutationen pflegen und gemeinsame Invalidierungshelfer benutzen. Bei Änderungen an Verkabelung, Raum, Rack, Geräten oder IP die fachlich betroffenen Listen, Details, Kennzahlen, Hinweise und Prüfstände aktualisieren. **Abnahme:** Nach Speichern stimmen alle relevanten bereits geöffneten und anschließend aufgerufenen Ansichten ohne Seitenreload überein.

Quellen: [portUtils.ts](../apps/web/src/components/switch/portUtils.ts), `switchInvalidationKeys`; [DeviceFormDialog.tsx](../apps/web/src/components/device/DeviceFormDialog.tsx), `onSuccess`; [Topology.tsx](../apps/web/src/pages/Topology.tsx), `onConfirmed`; [DocumentationCard.tsx](../apps/web/src/components/DocumentationCard.tsx); [main.tsx](../apps/web/src/main.tsx), Cache-Vorgaben.

### F09 · Raumbegehung führt beim Bearbeiten einzelner Objekte aus der Aufgabe heraus

**P2 · Q/P · Aufwand M**

Häkchen und Bemerkung liegen nur im lokalen Komponentenstand. „Anschluss / Gerät bearbeiten“ navigiert auf eine andere Seite. Bei einer begonnenen, unvollständigen Begehung verlangt der globale Dialog eine Entscheidung; Speichern versucht aber bereits die gesamte Raumprüfung abzuschließen und scheitert bei ungeprüften Positionen. Verwerfen verliert den lokalen Fortschritt.

Die Vollständigkeitsprüfung vergleicht lediglich die Anzahl der Häkchen mit der Anzahl der Positionen. Nach einer Defektmeldung wird zudem der Ausgangsfingerabdruck durch den aktuellen Gesamtstand ersetzt. Bei parallelen Änderungen muss geprüft werden, ob dadurch Änderungen mitbestätigt werden, die noch nicht kontrolliert wurden. „Begehung zurücksetzen“ löscht Häkchen, aber nicht die Bemerkung und besitzt keine Rückfrage.

**Verbesserung:** Begehung als resumierbaren Arbeitsstand behandeln. Einzelobjekte in einem Seitenbereich bearbeiten oder nach Rückkehr den Begehungsstand wiederherstellen. Geprüfte Objekt-IDs und Versionen statt nur einer Anzahl abgleichen. Zwischen „Zwischenstand sichern“ und „Prüfung abschließen“ unterscheiden.

Quelle: [RoomWalkthrough.tsx](../apps/web/src/components/RoomWalkthrough.tsx), `items`, `finish`, `defect`, Navigations- und Rücksetzaktionen.

### F10 · Datendosen besitzen zwei konkurrierende Sortierzustände

**P2 · Q · Aufwand S–M**

Die Datendosenseite sortiert über `sortBy`/`sortOrder`. `ScrollTable` ergänzt für weitere Spalten eine zweite Sortierung aus `TablePreferences`. Klickt man zunächst die generisch sortierte Spalte „Geräte“ und danach eine eigene Sortierspalte wie „Bezeichnung“, bleibt der generische Sortierzustand bestehen. Dieser kann die zuvor fachlich sortierten Zeilen erneut sortieren. Pfeilanzeige und tatsächliche Reihenfolge können auseinanderfallen.

**Verbesserung:** Genau eine Sortierquelle pro Tabelle verwenden. Die Spaltendefinition soll Sortierschlüssel, Vergleichsfunktion und Anzeige gemeinsam beschreiben. **Abnahme:** Wechsel zwischen allen Spalten, Richtungen, gespeicherten Ansichten und Zurücksetzen; maximal eine wirksame Sortierung und passende Pfeilanzeige.

Quellen: [Outlets.tsx](../apps/web/src/pages/Outlets.tsx), `handleSort`, `OUTLET_SORT_COLUMNS`; [ScrollTable.tsx](../apps/web/src/components/ScrollTable.tsx), `settings.sort`, `transform`.

### F11 · Gebäude gehen in gruppierten Listen als sichtbarer Kontext verloren

**P2 · R · Aufwand S–M**

Listen werden nach Standort und Etage gruppiert. Gebäude sind in den Daten vorhanden, die Etagenbeschriftung enthält aber nur den Etagennamen. Der Aufruf mit zwei Gebäuden „Haus A“ und „Haus B“, jeweils Etage „EG“, erzeugt innerhalb desselben Standorts zwei Gruppen mit der sichtbaren Beschriftung „EG“.

**Verbesserung:** Gebäude als zusätzliche Gruppierung oder mindestens als Bestandteil „Haus A · EG“ anzeigen. Dasselbe Muster in Auswahlfeldern, Suchtreffern, Breadcrumbs und Exporten verwenden. **Abnahme:** Gleichnamige Räume und Etagen sind ohne Öffnen weiterer Seiten eindeutig zuzuordnen.

Quelle: [location.ts](../apps/web/src/lib/location.ts), `groupBySiteThenFloor`; verwendende Listen unter [pages](../apps/web/src/pages).

### F12 · Tabellenkonfiguration braucht stabile Spalten und fachliche Sortierwerte

**P2 · Q/P · Aufwand M**

Spalten werden über numerische Positionen gespeichert. Rollenabhängige Checkbox-/Aktionsspalten oder spätere Spaltenänderungen verschieben diese Positionen. Bereits serverseitig gespeicherte Ansichten eines Benutzers können nach einer Rollenänderung deshalb eine andere Spalte meinen. Gruppenköpfe behalten außerdem ihre ursprünglichen `colSpan`-Werte, wenn Spalten ausgeblendet werden. Die sichtbare Auswirkung ist zu prüfen.

Die generische Sortierung leitet Werte aus React-Kindern und `label` ab. Für rein visuelle Inhalte wie den VLAN-Farbpunkt existiert dabei kein fachlicher Vergleichswert. Alle fachlich wichtigen Spalten lassen sich außerdem ausblenden; der Benutzer kann sich eine schwer bedienbare Liste erzeugen.

**Verbesserung:** Stabile Spalten-IDs, explizite Vergleichswerte, Versionsmigration gespeicherter Ansichten und eine geschützte Identitätsspalte. Nicht sinnvoll sortierbare Spalten erhalten keinen Sortierpfeil. Gruppenspannen dynamisch berechnen.

Quellen: [ScrollTable.tsx](../apps/web/src/components/ScrollTable.tsx); [tablePreferences.ts](../apps/web/src/lib/tablePreferences.ts); [SavedViews.tsx](../apps/web/src/components/SavedViews.tsx); [Devices.tsx](../apps/web/src/pages/Devices.tsx); [Vlans.tsx](../apps/web/src/pages/Vlans.tsx).

### F13 · IPAM-Ansichten konfigurieren nicht die erwartete Haupttabelle

**P2 · Q · Aufwand S–M**

`SavedViews scope="ipam"` steht am Seitenkopf. `ScrollTable scope="ipam"` wird aber für die eingebettete Liste belegter Adressen verwendet. Subnetzhauptliste und Reservierungstabelle besitzen keinen eigenen konfigurierbaren Scope. Damit wirken gespeicherte Spalteneinstellungen auf einen Unterbereich, während die Hauptliste unverändert bleibt.

**Verbesserung:** Subnetze, Belegung und Reservierungen als getrennte, benannte Ansichten definieren. Klar anzeigen, welchen Bereich eine Einstellung betrifft. **Abnahme:** Ansicht speichern/laden verändert genau die angekündigten Filter und Spalten.

Quelle: [Ipam.tsx](../apps/web/src/pages/Ipam.tsx), `SubnetDetailRow`, Hauptliste und `ReservationsCard`.

### F14 · Suche und Kontextnavigation enden teilweise zu weit vom Ziel entfernt

**P2 · Q/V · Aufwand M**

Subnetz- und Reservierungstreffer führen pauschal nach `/ipam`, Gebäude und Etagen nach `/sites`. Rack-Geräte führen zum Rack, ohne ein bestimmtes Einbauteil zu markieren. Der Benutzer muss einen bereits gefundenen Gegenstand erneut suchen. Die Standort-Breadcrumbs nennen meist Raum/Rack, enthalten aber nicht den vollständigen Gebäude-/Etagenkontext.

**Verbesserung:** Stabile URL-Parameter für Subnetz, Reservierung, Standortbaumknoten und Rack-Einbau einführen; Ziel öffnen, scrollen und kurz hervorheben. Ursprüngliche Filter und sinnvollerweise Scrollposition bei Rückkehr erhalten. **Abnahme:** Jeder Suchtreffer führt mit einem Klick zum erkennbaren Objekt.

Quellen: [search.module.ts](../apps/api/src/search/search.module.ts), Ergebnis-`path`; [search.ts](../apps/web/src/lib/search.ts); [Breadcrumbs.tsx](../apps/web/src/components/Breadcrumbs.tsx); [Ipam.tsx](../apps/web/src/pages/Ipam.tsx).

### F15 · Kontextbezogene Anlage im Rack bleibt unvollständig

**P2 · Q/V · Aufwand S–M**

Im Rackdetail kann ein Rack-Gerät angelegt werden. Entsprechende Aktionen für Switch/SD-RED und Patchfeld mit vorbelegtem Rack fehlen dort. Die Raumseite besitzt bereits passende Kontextaktionen und liefert ein gutes Vorbild.

**Verbesserung:** „Einbau hinzufügen“ mit den Typen Netzwerkknoten, Patchfeld und Rack-Gerät. Rack und bei Bedarf freie Höheneinheit vorbelegen; nach Abschluss zum selben Rack zurückkehren. **Abnahme:** Ein kompletter Schrank kann aus seinem Detailkontext aufgebaut werden.

Quellen: [RackDetail.tsx](../apps/web/src/pages/RackDetail.tsx), Kopfaktionen; [RoomDetail.tsx](../apps/web/src/pages/RoomDetail.tsx); [SwitchFormDialog.tsx](../apps/web/src/components/SwitchFormDialog.tsx).

### F16 · Gerätetausch ist als Backend-Funktion vorbereitet, aber nicht als Ablauf nutzbar

**P2 · Q/V · Aufwand M**

`POST /devices/:id/replace` übernimmt Anschluss, Raum und optional IP in einer Transaktion. In der Oberfläche wurde kein Aufruf dieses Endpunkts gefunden. Das Geräteformular bietet lediglich die Beziehung zu einem Nachfolgegerät an. Diese Beziehung allein ist kein vollständiger Tauschvorgang.

**Verbesserung:** Aktion „Gerät ersetzen“ im Gerätedetail: freies Ersatzgerät wählen oder anlegen, Übernahme von Anschluss/IP anzeigen, Auswirkungen auf beide Lebenszyklen zusammenfassen, bestätigen. Vor der UI-Freigabe auch belegte bzw. bereits verwendete IP des Ersatzgeräts und wiederholte Aufrufe testen.

**Abnahme:** Alter und neuer Datensatz, Verbindungskette, Raum, IPAM und Verlauf stimmen nach dem Tausch überein; Fehler hinterlassen den Ausgangszustand.

Quellen: [devices.module.ts](../apps/api/src/devices/devices.module.ts), `replace`; [DeviceDetail.tsx](../apps/web/src/pages/DeviceDetail.tsx); [DeviceFormDialog.tsx](../apps/web/src/components/device/DeviceFormDialog.tsx), `replacedById`.

### F17 · Geräte-Raum und Raum der Datendose können auseinanderlaufen

**P2 · Q/P · Aufwand M**

Bei einer expliziten Dosenzuordnung wird der Raum der Dose übernommen. Eine reine Änderung von `roomId` bei bestehender Dose prüft diese Beziehung im allgemeinen Update jedoch nicht gleichermaßen. Die Sammelbearbeitung kann ebenfalls einen Raum setzen, ohne eine beibehaltene Dose abzugleichen. Damit kann ein Gerät räumlich anders erscheinen als sein dokumentierter Anschluss.

**Verbesserung:** Fachliche Regel verbindlich festlegen: Entweder ergibt sich der Geräte-Raum aus der Dose, oder ein bewusst abweichender Standort wird ausdrücklich getrennt modelliert. Bei einem Umzug eine passende Neuzuordnung bzw. Trennung anbieten. **Abnahme:** Einzeländerung, Sammelbearbeitung, Import und API liefern dieselbe Ortslogik.

Quelle: [devices.module.ts](../apps/api/src/devices/devices.module.ts), `update`, `bulkUpdate`, `loadUsableOutlet`.

### F18 · Prüfbestätigung muss einen klar definierten Sachstand bestätigen

**P2 · Q/P · Aufwand M**

Die Prüffingerabdrücke sind ein guter Ansatz, ihr Umfang ist jedoch fachlich festzulegen. Beim Raum werden Dosen- und Gerätemerkmale berücksichtigt, aber nicht die vollständige Standort-/Verkabelungskette. Eine Änderung der Switchzuordnung hinter demselben Patchfeld-Port ist dadurch nicht zwingend Bestandteil dieses Raumfingerabdrucks. Die Formulierung „Beschriftung, Anschluss und Gerätestand“ verspricht mehr als eine reine Raum-Stammdatenprüfung.

Der Bestätigungsdialog verwendet beim Absenden `query.data?.fingerprint` und hält keinen explizit beim Öffnen eingefrorenen Prüfstand. Ein Hintergrund-Refetch muss deshalb in der Abnahme berücksichtigt werden. Wiederholte Prüfungen ersetzen den aktuellen `DocumentationRecord`; ein eigener lesbarer Prüfverlauf ist nicht vorhanden. Bei Löschung des fachlichen Objekts gibt es keine direkte Objekt-Fremdschlüsselbeziehung des generischen Records.

**Verbesserung:** Prüfungsumfang je Objektart definieren, beim Beginn einfrieren und nach Änderungen eine neue Sichtprüfung verlangen. Historische Prüfungen und gelöschte Objekte nachvollziehbar behandeln. **Abnahme:** Jede fachlich relevante Änderung erzeugt zuverlässig „seit Prüfung geändert“, unveränderte Daten erzeugen keinen Fehlalarm.

Quellen: [documentation.module.ts](../apps/api/src/documentation/documentation.module.ts); [DocumentationCard.tsx](../apps/web/src/components/DocumentationCard.tsx); [RoomWalkthrough.tsx](../apps/web/src/components/RoomWalkthrough.tsx); [schema.prisma](../apps/api/prisma/schema.prisma), `DocumentationRecord`.

### F19 · Gleichzeitiges Bearbeiten besitzt keinen allgemeinen Versionsschutz

**P2 · Q/P · Aufwand M–L**

Normale Formulare senden teilweise den vollständigen bearbeiteten Feldsatz. In den betrachteten Standard-Updatewegen gibt es keinen allgemeinen Vergleich mit einer beim Öffnen gelesenen Objektversion. Zwei Bearbeiter können dadurch Änderungen des jeweils anderen überschreiben. Der Schutz vor doppelter Portbelegung löst nicht das gleichzeitige Ändern von Name, Raum, Beschreibung oder Lebenszyklus.

**Verbesserung:** Für wichtige Objekte einen Änderungsstand mitsenden und bei veraltetem Stand die Unterschiede anzeigen. Zunächst Geräte, Ports und Patchpläne priorisieren. **Abnahme:** Zwei Sitzungen öffnen denselben Datensatz; die zweite speichert nach einer Änderung der ersten und erhält eine konkrete Konfliktentscheidung.

Quellen: [DeviceFormDialog.tsx](../apps/web/src/components/device/DeviceFormDialog.tsx), vollständige Payload; [devices.module.ts](../apps/api/src/devices/devices.module.ts); [ports.module.ts](../apps/api/src/ports/ports.module.ts); [patchplans.module.ts](../apps/api/src/patchplans/patchplans.module.ts).

### F20 · Patchplanung braucht einen klareren Arbeitsabschluss

**P2 · Q/V · Aufwand M**

Serverseitige Erledigt-Häkchen und Statusregeln sind bereits vorhanden. Die fachliche Unterscheidung zwischen „physisch erledigt“ und „Dokumentation umgesetzt“ sollte im Kopf der Seite deutlich bleiben. Vor der endgültigen Umsetzung sollten offene Positionen, Auswirkungen und Konflikte als Zusammenfassung sichtbar sein. Eine noch nicht vollständig abgehakte Liste ist nicht automatisch ein technischer Fehler; das gewünschte Abschlussverhalten muss festgelegt werden.

**Verbesserung:** Abschlusszusammenfassung, sichtbarer Fortschritt, optionale Begründung für offene Positionen, einfache Rückkehr zum zuletzt bearbeiteten Port. Bei Teamarbeit regelmäßige Aktualisierung oder sichtbarer Aktualisieren-Knopf mit Zeitstand. **Abnahme:** Zwei Techniker arbeiten denselben Plan ab und erkennen fremde Änderungen ohne versehentliche Rücknahme.

Quellen: [PatchPlanDetail.tsx](../apps/web/src/pages/PatchPlanDetail.tsx); [patchplans.module.ts](../apps/api/src/patchplans/patchplans.module.ts).

### F21 · Konsistenzprüfung sollte als abarbeitbare Liste dienen

**P2 · Q/V · Aufwand M**

Hinweise sind verlinkt und nach Typ zusammengezählt. Die Typchips filtern die Liste jedoch nicht. Bei vielen Meldungen fehlen Priorität, Standortfilter und ein Ablauf „Hinweis öffnen → korrigieren → erneut prüfen → zur nächsten Meldung“. Der Leerzustand formuliert eine weitgehende Vollständigkeit, obwohl nur implementierte Regeln geprüft werden.

**Verbesserung:** Filterbare Typchips, Standort/Schweregrad, Zeitstand und Rücksprung zum bearbeiteten Hinweis. Meldung bei leerem Ergebnis präzisieren: „Keine Hinweise aus den ausgeführten Prüfregeln“. Bewusste Ausnahmen mit Begründung und optionalem Ablaufdatum erst als spätere Erweiterung vorsehen.

Quellen: [Consistency.tsx](../apps/web/src/pages/Consistency.tsx); [dashboard.module.ts](../apps/api/src/dashboard/dashboard.module.ts).

### F22 · Änderungsverlauf ist für fachliche Nachverfolgung zu technisch und begrenzt

**P2 · Q/V · Aufwand M**

Die Seite lädt die letzten 500 Einträge und filtert anschließend lokal. Ein fehlender Treffer bedeutet deshalb nicht, dass eine ältere Änderung nicht existiert. Objekte werden überwiegend als Typ und ID gezeigt, Details als JSON. Neue Objektarten wie Dokumentationsprüfungen benötigen eine konsistente Bezeichnung und Verlinkung.

**Verbesserung:** Sichtbare Angabe „letzte 500“, anschließend serverseitige Zeit-/Objekt-/Benutzerfilter und Nachladen. Objektnamen sowie Links anzeigen; geänderte Felder verständlich gegenüberstellen. Rohdaten als zusätzliche Detailansicht behalten.

**Abnahme:** Änderung außerhalb der ersten 500 Einträge ist über Datum/Objekt auffindbar; gelöschte Objekte bleiben lesbar benannt.

Quellen: [Changes.tsx](../apps/web/src/pages/Changes.tsx), `useAuditLog(500)`, `ChangeRow`, `ValueBlock`; [audit.module.ts](../apps/api/src/audit/audit.module.ts); [labels.ts](../apps/web/src/lib/labels.ts).

### F23 · QR-Etiketten benötigen einen belastbaren Objekt- und Mandantenkontext

**P2 · Q/V · Aufwand M**

Etiketten werden aus `window.location.origin` plus Detailpfad erzeugt. Ein Druck aus einer temporären Adresse enthält entsprechend eine temporäre Basis-URL. Ein Objekt eines anderen zugänglichen Mandanten wird beim Scannen nicht automatisch in dessen Kontext geöffnet; die aktuelle Mandantenauswahl kann zu „nicht gefunden“ führen.

**Verbesserung:** Konfigurierte öffentliche/interne Etiketten-Basisadresse und einen serverseitig aufgelösten Objektlink verwenden. Ein notwendiger Mandantenwechsel soll verständlich angeboten und mit dem Eingabeschutz verbunden werden. **Abnahme:** Druck, Abmeldung, erneute Anmeldung, anderer aktiver Mandant und Smartphone-Zugriff funktionieren für berechtigte Benutzer nachvollziehbar.

Quellen: [QrLabelsDialog.tsx](../apps/web/src/components/QrLabelsDialog.tsx); [QrScan.tsx](../apps/web/src/pages/QrScan.tsx); [App.tsx](../apps/web/src/App.tsx), Rückkehr nach Anmeldung.

### F24 · Mobile Bedienung ist noch nicht überall auf das gemeinsame Muster umgestellt

**P2 · Q/P · Aufwand M**

Der gemeinsame Seitenkopf unterstützt mobile Aktionsmenüs. Freie `actions` werden jedoch immer angezeigt. Raum- und Rackdetail verwenden mehrere solche Aktionen; hier ist der Platzbedarf auf schmalen Displays zu prüfen. Die Sicherungsseite kombiniert eine Mindestauswahlbreite von 220 px mit einem Exportknopf in einer nicht umbrechenden Zeile. Auch die Spaltenkonfiguration kombiniert Beschriftung, Checkbox, zwei Pfeile und Breitenfeld in einer Zeile.

**Verbesserung:** Pro Seite eine Hauptaktion, weitere Aktionen in ein beschriftetes Menü; Dialogzeilen mobil stapeln. Kritische Daten nicht ausschließlich durch horizontales Scrollen oder ausgeblendete Spalten zugänglich machen. **Abnahme:** 320, 375, 768, 1024 und 1440 px, lange Namen, 200 % Zoom, Hoch-/Querformat; kein abgeschnittener Bestätigungs- oder Fehlertext.

Quellen: [PageHeader.tsx](../apps/web/src/components/PageHeader.tsx); [RoomDetail.tsx](../apps/web/src/pages/RoomDetail.tsx); [RackDetail.tsx](../apps/web/src/pages/RackDetail.tsx); [BackupTab.tsx](../apps/web/src/pages/settings/BackupTab.tsx); [ScrollTable.tsx](../apps/web/src/components/ScrollTable.tsx).

### F25 · Verschachtelte Dialoge und Tastaturführung gezielt absichern

**P2 · Q/P · Aufwand S–M**

Die Formularbasis verwendet eine feste ID `form-dialog-title`. Mehrere gleichzeitig geöffnete Formulare können dadurch dieselbe Titel-ID besitzen, etwa bei Inline-Anlagen. Die Verlassen-Warnung verwaltet alle offenen Entwürfe global; das Abbrechen eines untergeordneten Dialogs kann deshalb auch andere Entwürfe in die Entscheidung einbeziehen.

**Verbesserung:** Eindeutige Dialog-IDs und ein klarer Eigentümer/Geltungsbereich je Entwurf. Fokus nach Schließen zum auslösenden Feld zurückführen. **Abnahme:** Raum inline aus Geräteformular anlegen, abbrechen, speichern, mit Escape schließen; äußere Eingaben bleiben erhalten und Titel/Fokus sind eindeutig.

Quellen: [FormDialog.tsx](../apps/web/src/components/FormDialog.tsx); [RoomPicker.tsx](../apps/web/src/components/RoomPicker.tsx); [UnsavedChangesGuard.tsx](../apps/web/src/components/UnsavedChangesGuard.tsx).

### F26 · Benutzer ohne zugänglichen Mandanten brauchen einen eigenen Zustand

**P2 · Q · Aufwand S**

Liefert die Mandantenliste keine Einträge, setzt `load` dennoch `ready: true` und `currentId: null`. Die geschützten Datenrouten werden anschließend gerendert, obwohl normale Datenzugriffe einen Mandanten benötigen. Folge sind technische Fehlermeldungen statt einer verständlichen Erklärung der fehlenden Zuordnung.

**Verbesserung:** Eigener Zustand „Noch kein Mandant zugewiesen“ mit sinnvollen Konto-/Abmeldeaktionen; Administratoren erhalten gegebenenfalls eine passende Einrichtungsaktion. **Abnahme:** Neuer Leser ohne Zuordnung und entfernter letzter Zugriff führen zu einer verständlichen Oberfläche.

Quellen: [tenant.ts](../apps/web/src/store/tenant.ts), `load`; [App.tsx](../apps/web/src/App.tsx), `ProtectedRoutes`; [tenant.guard.ts](../apps/api/src/common/tenant/tenant.guard.ts).

### F27 · Tabellen-/Filterzustand fällt bei gesperrtem Browser-Speicher aus

**P2 · Q/P · Aufwand S–M**

`usePersistentState` liest ausschließlich aus `localStorage`. Schlägt das Schreiben fehl, gibt es keinen ergänzenden Zustand im Arbeitsspeicher. Der Kommentar, dass der Wert dann für die Sitzung gilt, passt nicht zum aktuellen Ablauf. Betroffen sind Filter und Tabelleneinstellungen bei blockiertem oder vollem Storage.

**Verbesserung:** Funktionsfähiger Speicher im Arbeitsspeicher mit optionaler Persistenz. **Abnahme:** Simulierte Lese-/Schreibfehler des Storage verhindern weder Filtern noch Sortieren; lediglich die Wiederherstellung nach Neuladen entfällt.

Quelle: [usePersistentState.ts](../apps/web/src/lib/usePersistentState.ts), `writePersistent`, `usePersistentState`.

### F28 · Import und Sicherung benötigen präzisere Fortschritts- und Ergebnisführung

**P2 · Q/V · Aufwand S–M**

Der CSV-Import behält die ausgewählte Datei und besitzt inzwischen eine Spaltenzuordnung. Die Ergebniszusammenfassung hebt aber weiterhin vor allem `created` hervor, obwohl aktualisierte oder übersprungene Zeilen wichtig sind. Die Aktualisieren- und Ohne-Raum-Optionen werden beim allgemeinen Dialog-Reset nicht zurückgesetzt. Das kann sinnvoll sein, muss beim erneuten Öffnen jedoch bewusst und sichtbar sein.

Beim Backup-Export fehlt ein eigener laufender Zustand zur Verhinderung mehrfacher Klicks. Ein sehr großes Backup wird mit Verweis auf ein Datenbankbackup abgewiesen, ohne den Benutzer direkt durch den alternativen Weg zu führen.

**Verbesserung:** Ablauf „Datei → Zuordnung → Vorschau → Ausführen → Ergebnis“ deutlich kennzeichnen; Optionen und Teilübernahmen ausdrücklich benennen. Laufende Exporte sperren und passende Anleitung verlinken. **Abnahme:** Wiederholtes Öffnen, Dateiwechel, Teilfehler, große Datei, Netzwerkabbruch und Doppelklick sind verständlich behandelt.

Quellen: [CsvImportDialog.tsx](../apps/web/src/components/CsvImportDialog.tsx); [BackupTab.tsx](../apps/web/src/pages/settings/BackupTab.tsx).

### F29 · Topologie und SNMP brauchen bessere Orientierung im laufenden Betrieb

**P2 · Q/P/V · Aufwand M**

Scanlisten werden bereits regelmäßig aktualisiert, laufende Scans häufiger. Der Detailabruf des gewählten Scans übernimmt allerdings nur `data`; sein eigener Fehlerzustand ist nicht so deutlich eingebunden wie bei anderen `QueryState`-Bereichen. Der Graph beginnt mit einem Kreis-Layout und zeigt Knoten auf Klick im Detail. Für größere Bestände sind Standort-/Rackgruppen und ein gezielter Einstieg aus einer Abweichung hilfreicher.

**Verbesserung:** Scanstatus, ausgewählten Lauf, Teilfehler und letzte Aktualisierung getrennt zeigen. „Nächster automatischer Lauf“, betroffene Knoten und vererbte Zugangsdaten verständlich darstellen. Graphansicht mit Fokus auf den betroffenen Knoten bzw. die Verbindung; Verschieben und Zurückkehr zur Ansicht praktisch prüfen.

Quellen: [Topology.tsx](../apps/web/src/pages/Topology.tsx); [TopologyGraphView.tsx](../apps/web/src/components/TopologyGraphView.tsx); [SnmpDefaultTab.tsx](../apps/web/src/pages/settings/SnmpDefaultTab.tsx); [SnmpConfigCard.tsx](../apps/web/src/components/SnmpConfigCard.tsx).

### F30 · Oberflächenfunktionen und Dokumentation sind noch nicht im gleichen Fertigstellungsstand

**P2 · Q · Aufwand S–M**

Der aktuelle Code enthält unter anderem Raumbegehung, Dokumentationsprüfstände, Spaltenkonfiguration und vorbereitete neue Geräteabläufe. Versionshinweise 1.55.0 beschreiben primär den Direktgeräte-Schalter. Die Benutzeranleitung beschreibt bei Reservierungen noch den bisherigen zweistufigen Ablauf. Das passt zum unfertigen Arbeitsstand, darf bei einer Veröffentlichung aber nicht als geschlossene Version behandelt werden.

**Verbesserung:** Für jede neue Funktion festhalten: Backend fertig, UI eingebunden, Migration vorhanden, Backup berücksichtigt, Rechte geprüft, Tests vorhanden, Anleitung aktualisiert. Anleitung und Versionshinweise anschließend auf den tatsächlich freigegebenen Umfang bringen. Auch README-Technologieangaben mit Paketdateien abgleichen.

Quellen: [release-notes.json](../apps/web/src/release-notes.json); [BENUTZERANLEITUNG.md](../BENUTZERANLEITUNG.md); [README.md](../README.md); [Migration](../apps/api/prisma/migrations/20261009120000_documentation_records/migration.sql).

## 7. Zielbild für das Zusammenspiel der Menüs

### 7.1 Einen neuen Standort vollständig dokumentieren

**Zielablauf:** Standort → Gebäude/Etagen/Räume → Raum → Rack → Netzwerkknoten/Patchfelder → Datendosen → Geräte → Prüfung → Schrank-PDF.

Bereits gut: Standortbaum, Sammelanlage, Inline-Raumdialog, Raumaktionen und Erste-Schritte-Karte.

Verbessern: Beim Übergang den Standort/Raum/Rack mitführen; im Rack alle Einbautypen anlegen; erfolgreiche Anlage im gewählten Filter sichtbar machen; am Ende Vollständigkeitsprüfung und Dokumentation anbieten. Optionale Schritte wie ein Patchfeld bei rein direkter SD-RED-Verkabelung sollen in der Einstiegshilfe als nicht erforderlich markierbar sein.

### 7.2 Eine Dose bzw. einen Anschluss entstören

**Zielablauf:** Suche/QR → Dose oder Gerät → vollständige Verbindungskette → betroffener Port → Korrektur → Konsistenzprüfung → geänderter Prüfstand/PDF.

Verbessern: Vorherigen Such-/Filterkontext erhalten, Hinweisliste wiederfinden, alle beteiligten Ansichten aktualisieren und eine notwendige Neudokumentation anzeigen. In der Kette sollte an jeder Stelle klar sein, welche Verbindung tatsächlich geändert wird und welche nur angezeigt wird.

### 7.3 Ein Gerät umziehen oder austauschen

**Zielablauf:** Gerät → „Umziehen“ oder „Ersetzen“ → Zielanschluss/Ersatzgerät → Konfliktprüfung → Zusammenfassung → atomare Änderung → Verlauf.

Verbessern: Raum, Dose, direkter Port und IP als zusammenhängenden Vorgang behandeln. Lebenszyklusbeziehung und tatsächliche Übernahme von Anschluss/IP unterscheiden. Der Tausch-Endpunkt ist eine vorhandene Grundlage.

### 7.4 Eine IP-Adresse vergeben

**Zielablauf:** Subnetz → freie Adresse → Reservierung → Geräteanlage → Reservierung verbraucht → Gerät/Belegung konsistent.

Verbessern: Suchtreffer öffnet das Subnetz; „Nächste freie“ als Vorschlag kennzeichnen; endgültige Vergabe serverseitig erneut prüfen; Techniker nicht auf eine anschließend verbotene Löschaktion verweisen.

### 7.5 Geplante Verkabelung im Team umsetzen

**Zielablauf:** Port oder Patchfeld → Patchplan → Prüfung/Freigabe → Arbeitsliste vor Ort → physisch erledigt → Dokumentation umsetzen → PDF/Prüfstand aktualisieren.

Verbessern: Prüfen und Umsetzen auf denselben sicheren Zustand beziehen; Fortschritt anderer Bearbeiter sichtbar halten; offene Positionen bewusst behandeln. Nach Rücksprung aus einem Port muss die vorherige Planposition leicht auffindbar bleiben.

### 7.6 Einen Raum begehen

**Zielablauf:** Raum → Begehung beginnen → Position prüfen → bei Bedarf Objekt korrigieren → zur Begehung zurück → Zwischenstand sichern → vollständig bestätigen.

Verbessern: Unterbrechungen als normalen Arbeitsablauf unterstützen; Prüfumfang und Änderungsversion sichtbar machen; Bemerkung/Defektmeldung an die konkrete Position hängen können.

### 7.7 Daten importieren und später wiederherstellen

**Zielablauf:** CSV wählen → Spalten zuordnen → Vorschau mit Dubletten-/Konfliktprüfung → Import → Ergebnis/Verlauf → Mandantenbackup → Vorschau → Wiederherstellung → Vollständigkeitsvergleich.

Verbessern: Vorschau und Ausführung verwenden dasselbe Abgleichverfahren. Neue Fachdaten werden beim Backup automatisch in einer festgelegten Vollständigkeitsprüfung berücksichtigt. Import als neuer Mandant wird nach Abschluss mit einer klaren Aktion zum Öffnen angeboten.

## 8. Sinnvolle Erweiterungen

Diese Vorschläge sind nach dem beobachteten Nutzen priorisiert. Sie sind keine Aussage, dass jede Erweiterung für jede Installation benötigt wird.

| Erweiterung | Nutzen und sinnvoller Umfang | Priorität / Aufwand | Voraussetzung |
|---|---|---|---|
| Geführter Gerätetausch | Bestehenden Backend-Ablauf mit verständlicher Vorher-/Nachheransicht nutzbar machen. | P2 / M | F03, F08, F16 |
| Geführter Umzug | Gerät oder komplette Anschlussstrecke mit Raum-/IP-Prüfung umziehen. | P2 / M–L | Einheitliche Anschlussregeln |
| Wiederaufnehmbare Raumbegehung | Zwischenstände, Positionsnotizen, Rückkehr aus der Objektbearbeitung. | P2 / M | F09, F18, Backupstrategie |
| Dokumentations-Arbeitsliste | „Ungeprüft“, „seit Prüfung geändert“, „PDF veraltet“ über alle Räume/Racks bündeln. | P2 / M | Verlässliche Fingerabdrücke und Invalidierung |
| Prüfverlauf | Mehrere Prüfereignisse, Prüfumfang, Zeitpunkt und nachvollziehbare Bemerkungen. | P2 / M | Aufbewahrung und Backup festlegen |
| Kontextbezogene Schnellaktionen | „Hier Gerät/Dose/Einbau anlegen“, „in Patchplan“, „Dokumentation öffnen“. | P2 / S–M | Einheitlicher Kontext-/Rücksprungmechanismus |
| Zentrale Exportauswahl | Umfang vor dem Download: Objekt, Auswahl, sichtbarer Filter, Standort oder Mandant. | P2 / M | Bestehende Exportendpunkte abgleichen |
| Scan-/Prüfhinweise mit Zuständigkeit | Hinweise zuweisen, begründet zurückstellen und erneut fällig machen. | P3 / M–L | Konsistenzliste als Arbeitsliste |
| Fotos und Anhänge an weiteren Objekten | Beschriftung, Messprotokoll oder Datenblatt direkt bei Dose/Gerät/Patchfeld. | P3 / L | Dateigrößen, Rechte, Löschung, Backup |
| Kabel-/Streckenmetadaten | Kabel-ID, Typ, Länge, Farbe, Messdatum für tatsächlich benötigte Strecken. | P3 / M–L | Gemeinsames Anschlussmodell |
| Gezielte Benachrichtigungen | Zusammenfassung über veraltete Prüfstände, neue Abweichungen oder fehlgeschlagene Sicherungen. | P3 / M | Verlässliche Zustände; Empfänger/Schwellen definieren |
| Optionale Offline-Begehung | Lesen und lokale Notizen in Räumen ohne Empfang; späterer bewusster Konfliktabgleich. | P3 / L | Resumierbare Begehung und Versionsschutz |
| SSO/MFA bzw. feinere Rollen | Sinnvoll bei größerem Benutzerkreis oder organisatorischem Bedarf. | P3 / L | Konkrete Anforderungen statt pauschaler Einführung |
| Monitoring-/DHCP-/DNS-Anbindung | Vermindert doppelte Pflege, wenn bereits entsprechende Systeme eingesetzt werden. | P3 / L | Datenhoheit und Abgleichregeln definieren |

**Für die nächsten Schritte besonders lohnend:** Gerätetausch, rackbezogene Anlage, atomare Reservierungsübernahme und eine Dokumentations-Arbeitsliste. Dafür existiert bereits ein großer Teil der fachlichen Grundlage.

**Zurückstellen:** Ein umfangreiches Ticketsystem, frei konfigurierbare Workflow-Engine, flächendeckende Echtzeitübertragung und groß angelegte Listenvirtualisierung. Zunächst reale Anforderungen bzw. messbare Größenprobleme nachweisen. Die bestehende modulare Anwendung lässt sich schrittweise verbessern.

## 9. UI- und Bedienleitlinien für weitere Änderungen

1. **Kontext vor Aktion:** Mandant, Standort und betroffenes Objekt sind bei jeder schreibenden Aktion eindeutig.
2. **Eine Hauptaktion je Ansicht:** Häufige Aktion sichtbar, weitere Aktionen erreichbar und verständlich beschriftet.
3. **Ein Speichermodell je Bereich:** Sofortige Änderungen kennzeichnen; Entwürfe mit Änderungsanzeige und Speichern/Verwerfen führen.
4. **Eine Sortierquelle je Tabelle:** Spalten-ID, Darstellung, Vergleich und gespeicherte Ansicht zusammen definieren.
5. **Fachliche Identität sichtbar halten:** Objektname und Ort dürfen durch Spaltenkonfiguration nicht vollständig verschwinden.
6. **Durchgängige Begriffe:** „Netzwerkknoten“, „Switch/SD-RED“, „Gerät“, „Rack-Gerät“, „Rack/Schrank“ in Menüs, Aktionen, Hinweisen und PDF bewusst verwenden. Im Hilfetext die Unterschiede erklären.
7. **Fehler mit nächstem Schritt:** Bei Konflikten das belegende Objekt verlinken; bei fehlendem Kontext eine passende Auswahl bzw. Einrichtungsaktion anbieten.
8. **Sucherfolg nicht wieder verlieren:** Treffer gezielt öffnen, im Objekt hervorheben und Rückkehr zur vorherigen Liste ermöglichen.
9. **Tastatur und Touch gleichwertig:** Keine wichtige Funktion nur über Hover; Fokus, Escape, Enter und Rückkehr aus Dialogen prüfen.
10. **Lange Angaben ernst nehmen:** Hostnamen, Standortpfade, Fehlermeldungen und Bemerkungen dürfen mobil und im Ausdruck nicht verschwinden.
11. **Zeitstand benennen:** Erkennung, dokumentierter Zustand, letzte Prüfung und letzter Export sind unterschiedliche Zeitstände.
12. **Erfolg fachlich bestätigen:** Beispielsweise „Gerät angelegt und Reservierung übernommen“ statt einer unspezifischen Erfolgsmeldung.

## 10. Erforderliche Gesamtprüfungen vor Freigabe

Die folgenden Prüfungen bilden die noch offene vollständige Funktionsprüfung. Der Bericht dokumentiert die Testfälle, führt sie aber nicht als bestanden.

### 10.1 Testbestand

- Zwei Mandanten; ein Administrator mit Zugriff auf beide, Techniker und Leser mit gezielten Zuordnungen, ein Benutzer ohne Mandant.
- Zwei Browser-Tabs und zwei unabhängige Benutzersitzungen.
- Zwei Standorte, je mindestens zwei Gebäude mit gleichnamigen Etagen/Räumen.
- Kleiner Bestand für Leer-/Normalzustände und größerer Bestand für Listen, Filter und Suche.
- Switch und SD-RED, Kupfer/SFP, direkte Endgeräte, Uplinks in beiden Richtungen, Patchfeld-Dose-Kette und Strecke über zwei Patchfelder.
- Gleiche Namen unterschiedlicher Objektarten, lange Bezeichnungen, fehlende Standortzuordnung, defekte Dose, belegter Zielport, IP-Konflikt.
- Entwurf, genehmigter und umgesetzter Patchplan; geprüfte, veränderte und ungeprüfte Dokumentation.
- Alte JSON-Sicherung und neue ZIP-Sicherung mit Bildern; CSV mit Dubletten und mehrdeutigen Räumen.

### 10.2 Prüfmatrix

| ID | Ablauf | Erwartung |
|---|---|---|
| T01 | Login, Reload, abgelaufene Sitzung, Logout, geschützter Deep-Link | Verständliche Anmeldung und Rückkehr; keine falschen Daten aus vorherigem Kontext. |
| T02 | Mandantenwechsel in zwei Tabs | Header, Anzeige, Cache und Mutation beziehen sich stets auf denselben Mandanten. |
| T03 | Formular ändern, dann Mandant/Seite/Tab wechseln oder abmelden | Speichern/Verwerfen/Weiterbearbeiten erhalten ihre zugesagte Wirkung. |
| T04 | Leser, Techniker, Administrator führen jede Aktionsart aus | UI-Angebot und API-Berechtigung passen zusammen. |
| T05 | Benutzer ohne Mandant und Entzug der letzten Zuordnung | Eigener verständlicher Zustand; kein endloses Laden oder irreführende Datenfehler. |
| T06 | Standortstruktur einzeln und gesammelt anlegen, ändern, löschen | Eindeutige Namen im Kontext; Löschfolgen entsprechen der Bestätigung. |
| T07 | Raum inline aus Geräte-/Rackformular anlegen | Äußere Eingaben bleiben erhalten; Fokus und Zuordnung stimmen. |
| T08 | Rack bestücken, Einbau verschieben, Kollision, Ablage, Foto | Positionen korrekt; dieselbe Belegung in Detail, Übersicht und PDF. |
| T09 | Gleichnamige Switches/Patchfelder/Rack-Geräte im Schrank | Alle Objekte bleiben in der Übersicht und sind richtig sortiert. |
| T10 | Direkter Geräteanschluss, Patchfeldanschluss und Uplink | Exklusivität, verständliche Konflikte, richtige Statusableitung. |
| T11 | Zwei parallele Anschlussaktionen auf denselben Port | Keine Doppelbelegung; verständliche Rückmeldung des unterlegenen Vorgangs. |
| T12 | Porttabelle bearbeiten, prüfen, speichern, Portnamen tauschen | Gemeinsame atomare Änderung; keine verlorenen Entwürfe. |
| T13 | Dose defekt setzen/aufheben, Gerät verbinden/trennen | Richtiger Status in Dose, Gerät, Port, Konsistenz und Export. |
| T14 | Gerät einzeln/gesammelt umziehen und austauschen | Raum, Anschluss, Lebenszyklus, IP und Verlauf bleiben konsistent. |
| T15 | VLAN ändern/löschen, getaggte VLANs und Sammelbearbeitung | Alle Zähler, Details und Ports aktualisieren sich. |
| T16 | IP vorschlagen, reservieren und als Techniker in Gerät umwandeln | Keine verwaiste Reservierung; Konflikt zwischenzeitlich belegter Adresse erkannt. |
| T17 | Gespeicherte Ansichten, alle Sortierspalten, Ausblenden, Reihenfolge | Passende Pfeilanzeige, eindeutige Identität und korrekte Gruppenköpfe. |
| T18 | Rolle ändern und alte gespeicherte Tabellenansicht laden | Spalten behalten ihre fachliche Bedeutung. |
| T19 | Browser-Storage sperren oder Schreibfehler simulieren | Filter und Sortierung funktionieren weiterhin während der Sitzung. |
| T20 | CSV-Vorschau und Import: identische Zeilen, ID, MAC, Seriennummer | Gleiche Kategorien/Mengen; kein unbeabsichtigtes Aktualisieren. |
| T21 | CSV mit unbekanntem/mehrdeutigem Raum, Teilfehlern und geänderten Optionen | Explizite Entscheidung, nachvollziehbare Meldungen und korrekter Verlauf. |
| T22 | Patchplan genehmigen, abhaken, zurücksetzen, prüfen, umsetzen | Erlaubte Statusübergänge und korrekte sichtbare Arbeitsstände. |
| T23 | Zwei Personen bearbeiten denselben Plan oder Datensatz | Keine still verlorenen Änderungen; nachvollziehbare Konflikte. |
| T24 | Topologiescan starten, abbrechende/unerreichbare Geräte, Neustart | Lauf und Teilfehler verständlich; kein dauerhaft fälschlich laufender Scan. |
| T25 | Nachbarschaft übernehmen und Soll/Ist prüfen | Ports, Graph, Verbindungsketten und Konsistenz zeigen denselben Zustand. |
| T26 | Raumbegehung unterbrechen, Objekt korrigieren, zurückkehren | Fortschritt erhalten; nur tatsächlich geprüfter Stand wird bestätigt. |
| T27 | Dokumentation bestätigen, verkabeln, neu exportieren | „Seit Prüfung/Export geändert“ erscheint und verschwindet korrekt. |
| T28 | Backup exportieren, Vorschau, Import, Vollständigkeitsvergleich | Alle zugesagten Daten erhalten; neue IDs/Zuordnungen korrekt. |
| T29 | Suche nach allen Objektarten, MAC-Schreibweisen und Seriennummer | Eindeutiger Treffer und gezieltes Öffnen; Begrenzungen erkennbar. |
| T30 | QR nach Login, anderem Mandanten und vom Smartphone | Berechtigter Zugriff auf das richtige Objekt; verständlicher Kontextwechsel. |
| T31 | Historie über mehr als 500 Einträge und gelöschte Objekte | Vollständigkeit/Begrenzung verständlich, relevante Änderung auffindbar. |
| T32 | PDF/CSV/XLSX und Browserdruck mit langen Angaben | Vollständige Inhalte, lesbare Seitenumbrüche, passender Umfang. |
| T33 | Alle Hauptabläufe mit Tastatur und auf kleinem Display | Fokus sichtbar, keine unerreichbaren Aktionen, verständliche Dialogtitel. |
| T34 | Heller/dunkler Modus, Zoom, lange Texte, leere/fehlerhafte Antworten | Lesbare Informationen und brauchbare Lade-/Fehler-/Leerzustände. |
| T35 | Updateprüfung und Installation in isolierter Installation | Sicherung, Status, Wiederanlauf und UI-Version passen zusammen. |

### 10.3 Automatisierung

Die vorhandene API-e2e-Datei deckt wichtige Grundlagen wie Auth/RBAC, Mandantentrennung, Anschlüsse, Export und Backup ab. Eine vollständige Browser-Suite für die obigen Arbeitsabläufe ist in den Frontend-Skripten bzw. der betrachteten CI nicht eingebunden. Die bisherige Browser-QA liegt in temporären Prüfdateien.

Empfohlene erste dauerhafte Browserprüfungen:

1. Login → Mandant → Standort/Raum → Gerät anlegen → wieder öffnen.
2. Direkter Portanschluss und Konflikt mit Patchfeld/Uplink.
3. Ungespeicherte Eingaben einschließlich Mandantenwechsel und Inline-Dialog.
4. IP-Reservierung atomar übernehmen, jeweils als Administrator und Techniker.
5. CSV-Dateidubletten: Vorschau und Import vergleichen.
6. Raumbegehung mit Unterbrechung und Objektkorrektur.
7. Prüfstand ändern und anschließend sichern/wiederherstellen.
8. Datendosen sortieren und gespeicherte Ansicht wieder laden.

Visuelle Prüfbilder sollten auf wenige repräsentative Seiten begrenzt und mit realistischen Daten erstellt werden: Dashboard, Standortbaum, Geräteliste, Port-Drawer, Porttabelle, Rack, Raumbegehung, IPAM und Sicherung. Dabei Desktop und schmales Smartphone abdecken. Die Bedienprüfung bleibt wichtiger als ein reiner Bildvergleich.

## 11. Empfohlene Umsetzung in Paketen

| Paket | Inhalt | Ergebnis / Freigabekriterium |
|---|---|---|
| **A: Kontext und Datenzuverlässigkeit** | F01–F04, F06; zentrale Anschluss-/Kontextregeln und Schutz offener Eingaben | Keine Kontextverwechslung, atomare Anschlüsse/Reservierungsübernahme, zugesagter Backupumfang. |
| **B: Dokumentation und Import** | F05, F07–F09, F18 | Vorschau stimmt mit Ausführung überein; Schrankübersicht vollständig; Prüfstände nachvollziehbar. |
| **C: Einheitliche Bedienung** | F10–F15, F21–F28 | Verlässliche Tabellen, gezielte Navigation, mobile und tastaturbedienbare Arbeitsabläufe. |
| **D: Geführte Fachabläufe** | F16–F17, F19–F20, F29 sowie resumierbare Begehung | Tausch, Umzug und Teamarbeit als zusammenhängende Vorgänge. |
| **E: Freigabe und Hilfe** | F30, dauerhafte Testfälle, vollständige Prüfmatrix, Anleitung/Versionshinweise | Nachvollziehbarer Releaseumfang mit dokumentierten bestandenen und offenen Prüfungen. |

Tests für das jeweilige Paket gehören in dasselbe Paket; Paket E ist die abschließende Gesamtprüfung. Neue Erweiterungen aus Abschnitt 8 anschließend nach Bedarf auswählen.

## 12. Entscheidungen vor der Umsetzung

Für die Umsetzung sind insbesondere diese fachlichen Entscheidungen sinnvoll; sie verhindern widersprüchliche Einzelkorrekturen:

- **Mandant pro Tab oder global pro Browser?** Beides ist möglich, Anzeige und Requests müssen derselben Entscheidung folgen.
- **Was bedeutet „vor Ort geprüft“ je Objektart?** Nur Beschriftung/Stammdaten oder die vollständige Anschlusskette einschließlich Switch-Port?
- **Wie werden unfertige Begehungen gespeichert?** Nur auf dem Gerät oder serverseitig für Unterbrechung/Teamarbeit?
- **Welche Daten muss das Mandanten-Backup zusagen?** Prüfverlauf, Scanzeitplan, persönliche Ansichten und Benutzerzuordnungen ausdrücklich einordnen.
- **Darf eine IP bewusst mehrfach dokumentiert sein?** Warnung und bewusste Ausnahme von einer verpflichtend eindeutigen Vergabe unterscheiden.
- **Welche Auswirkungen hat „Gerät ersetzt“?** Anschluss, Raum, IP, Lebenszyklus und Historie gemeinsam festlegen.
- **Wann darf ein Patchplan umgesetzt werden?** Offene Häkchen erlauben, warnen oder Abschlussbegründung verlangen.

## 13. Abschlussstatus dieser Analyse

Die angeforderte Bestandsaufnahme, die Untersuchung des Zusammenspiels und die Priorisierung von Verbesserungen sind in diesem Dokument festgehalten. Reproduzierte Fehler und belegte Integrationslücken wurden von Vorschlägen und offenen Praxistests getrennt.

Es wurden keine Änderungen an Anwendungscode, Konfiguration, Migrationen oder Bestandsdaten vorgenommen. Die vorhandenen Änderungen aus früheren Arbeiten sind weiterhin der untersuchte Ausgangsstand. Die einzige beabsichtigte neue Projektdatei dieses Auftrags ist dieser Bericht.

**Offen bleibt die vollständige Laufzeit- und UI-Abnahme anhand Abschnitt 10.** Dieser Bericht bildet dafür die Arbeitsgrundlage und ist keine pauschale Funktionsfreigabe.
