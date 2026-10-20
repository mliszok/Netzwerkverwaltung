# Ports und VLANs aus Konfigurationen importieren

Ab Version 1.74.0 steht auf der Detailseite eines Netzwerkgeräts für
Administratoren und Techniker **Konfiguration importieren** bereit. Der Import
aktualisiert die Dokumentation eines bereits angelegten Geräts. Er stellt keine
Verbindung zum echten Gerät her und ändert dessen Konfiguration nicht. Ergänzend
gibt es den getrennten lesenden SSH-Abruf mit anschließender identischer Vorschau;
Einrichtung und Grenzen: [Integrationen und Freigaben](BACKLOG-1-8-BEDIENUNG.md#konfiguration-per-ssh).

## Unterstützte Exporte

| Auswahl | Erkannte Angaben |
|---|---|
| Cisco IOS / IOS-XE | Physische Interfaces und begrenzte Interface-Ranges, Beschreibungen, expliziter Access-/Trunk-Modus, Access-/Native-/Voice-VLAN, endliche Allowed-VLAN-Listen, VLAN-Namen |
| Aruba AOS-S / HP ProCurve | Interface-Namen/Beschreibungen sowie VLAN-Blöcke mit `tagged` und `untagged` |
| Aruba AOS-CX | Physische Interfaces, Beschreibungen, `vlan access`, `vlan trunk native` und endliche `vlan trunk allowed`-Listen |
| LANCOM-Switch (LCOS SX) | Physische Interfaces, Beschreibungen, Access-/Trunk-VLANs; Hybrid nur mit ausdrücklich abbildbarem `egress-tag all except-native` |
| Sophos-Switch (CS) | Interface-Beschreibungen, VLAN-Namen, `ports ... gigabitethernet`-Mitgliedschaften; ungetaggt nur bei passender PVID und ungetaggter Egress-Mitgliedschaft |
| Sophos-Firewall (XG/XGS mit SFOS) | VLAN-Name und ID aus `Entities.xml`, getaggte VLAN-Mitgliedschaften an eindeutig erkannten physischen Elternports |

Lesbaren UTF-8-Text exportieren und als Datei auswählen oder einfügen. Bei
SFOS den Export entpacken und die darin enthaltene `Entities.xml` wählen.
Binäre, verschlüsselte oder komprimierte Backups, LCOS-Routerkonfigurationen
sind nicht Bestandteil des Dateiimports. Der optionale SSH-Abruf ist ein eigener,
ausdrücklich gestarteter Lesevorgang; SFOS bleibt ein XML-Dateiimport.
Maximal 1 MB, 512 physische Ports und 512 VLANs pro Import.

Die Unterstützung betrifft die genannten Befehle, keine vollständige
Wiederherstellung sämtlicher Herstellerkonfigurationen. Modell- und
Firmwarevarianten können abweichen. Die Parser sind mit dokumentierter Syntax
und Testdateien geprüft; ein Nachweis mit den tatsächlichen Exporten der
eingesetzten Geräte bleibt erforderlich. Nicht erkannte Syntax immer anhand
des Originals und der Vorschau prüfen.

## Ablauf

1. Zielgerät öffnen und **Konfiguration importieren** wählen. Noch nicht
   gespeicherte Änderungen der Portliste vorher speichern oder verwerfen.
2. Herstellerformat wählen und Konfiguration einfügen oder Datei auswählen.
3. Optionen prüfen und **Vorschau erstellen** wählen. Dieser Schritt schreibt
   weder Ports noch VLANs oder Audit-Einträge.
4. Portnamen, Vorher-/Nachher-Werte, VLAN-Aktionen und Hinweise vergleichen.
   Nicht erkannte Zielports einzeln **zuordnen** oder ausdrücklich **nicht
   übernehmen**. Ein Zielport darf nur einmal vorkommen.
5. Optional **Portnummern vorschlagen** wählen: Die letzte Zahl des Portnamens
   dient nur bei beidseitig eindeutigen Treffern als Vorschlag. Beispielsweise
   ist `1/1` nicht automatisch derselbe Port wie `Gi1/0/1`. Vorschläge prüfen.
6. Nach geänderten Zuordnungen erneut die Vorschau erstellen. Erst
   **Änderungen übernehmen** schreibt die angezeigten Änderungen gemeinsam.

Bei zwischenzeitlich geänderten Daten oder Optionen wird die Übernahme
abgewiesen. Eine neue Vorschau ist erforderlich. Auf kleinen Displays ist die
Vergleichstabelle seitlich scrollbar. Abbrechen schützt nicht übernommene
Eingaben durch die gewohnte Rückfrage.

## Optionen und Grenzen

- **VLANs und Portmodus übernehmen:** ausschalten, um ausschließlich explizite
  Portbeschreibungen zu übernehmen. Gerätetypen ohne VLAN-Fähigkeit können
  dadurch ebenfalls Beschreibungen importieren.
- **Fehlende VLANs anlegen:** standardmäßig aktiv. Ohne diese Option blockieren
  fehlende VLANs die Übernahme; sie werden nicht stillschweigend ausgelassen.
- **Bestehende VLAN-Namen aktualisieren:** standardmäßig aus. Namen gelten für
  den gesamten Mandanten und können auch an anderen Geräten sichtbar sein.
- **Getaggte VLANs ersetzen:** standardmäßig aus. Normalerweise werden
  erkannte getaggte VLANs ergänzt. Ersetzen nur bei einem vollständigen Export
  wählen; dabei wird ausschließlich eine tatsächlich erkannte endliche Liste
  ersetzt. Ein ungetaggtes VLAN wird aus der getaggten Liste desselben Ports
  entfernt; das Ergebnis steht in der Vorschau.
- Fehlende Befehle erzeugen keine angenommenen Standardwerte und löschen keine
  Angaben. Implizites `all`, nicht auflösbare relative VLAN-Listen, geroutete
  oder logische Interfaces und nicht abbildbare Tagging-Modi werden nicht in
  erfundene Portzuordnungen umgewandelt. Hinweise erklären erkannte Grenzen.
- Aruba AOS-S und Sophos-CS-Mitgliedschaften setzen keinen angenommenen
  Trunk-/Uplink-Modus. SFOS überträgt keine Firewall-Regeln, Zonen,
  IP-Adressen, Zugangsdaten oder Einstellungen logischer Elterninterfaces.
- Portanzahl und Portnamen, Verkabelungen, Endgeräte und Rackzuordnungen werden
  nicht verändert. Fehlende physische Ports müssen zuvor angelegt werden.

## Datenverarbeitung

Die Quelldatei wird zur Auswertung an die eigene API gesendet, aber nicht
dauerhaft gespeichert. Die beiden Endpunkte verwenden `Cache-Control:
no-store`. Das normale Request-Audit ist dort abgeschaltet, weil vollständige
Konfigurationen Geheimnisse enthalten können. Im Audit stehen ausschließlich
die tatsächlich übernommenen Port- und VLAN-Metadaten mit Benutzer,
Zeitpunkt und Importformat. Transportverschlüsselung richtet sich nach der
vorhandenen Installation.

XML-DTDs, zusätzliche Verarbeitungsanweisungen, übermäßig tiefe Strukturen,
binäre Daten und übergroße Dateien werden abgewiesen. Ungültiges XML wird
nicht teilweise übernommen; Fehlermeldungen enthalten keine Quellausschnitte.

## Verwendete Herstellerreferenzen

- [Cisco: Interface ranges](https://www.cisco.com/c/en/us/td/docs/ios/interface/configuration/guide/ir_ifrange.html)
- [Cisco: VLAN trunks](https://www.cisco.com/c/en/us/td/docs/switches/lan/c9000/lyr2-fwd/vlan/vlan-configuration-guide/configure-vlan-trunks.html)
- [Aruba AOS-S 16.08: VLANs](https://www.arubanetworks.com/techdocs/AOS-Switch/16.08/ATMG/Aruba%202540%20Advanced%20Traffic%20Management%20Guide%20for%20AOS-S%20Switch%2016.08.pdf)
- [Aruba AOS-CX 10.07: Layer 2](https://www.arubanetworks.com/techdocs/AOS-CX/10.07/PDF/5200-7853.pdf)
- [LANCOM LCOS SX 4: CLI reference](https://www.lancom-systems.com/download/documentation/Reference_Manual/MA_LCOS-SX-4.00-CLI-Reference_EN.pdf)
- [LANCOM LCOS SX 5.20: CLI reference](https://www.lancom-systems.de/fileadmin/download/documentation/CLI-Reference/MA_LCOS-SX-5.20-CLI-Reference_EN.pdf)
- [Sophos CS: VLAN CLI](https://docs.sophos.com/nsg/switch/help/en-us/cliGuide/networkServices/vlan/index.html)
- [Sophos Firewall: Import/Export](https://docs.sophos.com/nsg/sophos-firewall/21.0/Help/en-us/webhelp/onlinehelp/AdministratorHelp/BackupAndFirmware/ImportExport/index.html)
- [Sophos Firewall: VLAN XML schema](https://docs.sophos.com/nsg/sophos-firewall/20.0/api/configure/network/vlan/operations/AddVLAN&EditVLAN.html)
