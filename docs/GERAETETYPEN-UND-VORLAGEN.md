# Gerätetypen und Vorlagen

Ab Version 1.60.0 verwaltet **Einstellungen → Gerätetypen** die Vorlagen des aktiven Mandanten. Administratoren können Standardvorlagen anpassen, eigene Typen erstellen und Typen für neue Geräte deaktivieren. Techniker erfassen und bearbeiten Geräte; Leser können Bestand und Verbindungen ansehen sowie exportieren.

## Vorlagen erstellen

Mit **Gerätetyp anlegen** entweder mit einer vorhandenen Vorlage beginnen oder einen Typ selbst zusammenstellen. Der Erfassungsbereich bestimmt das vorhandene Inventarobjekt:

| Bereich | Verwendung |
| --- | --- |
| Netzwerkgerät | Switch, Firewall, Router und weitere Geräte mit Netzwerkports, Patchzuordnungen und optionalen VLAN-/SNMP-/LLDP-Funktionen |
| Infrastruktur / Rack-Gerät | USV, PDU, KVM, Fachboden, Blende, Kabelführung und weitere Infrastruktur, auch ohne Rack oder seitlich mit 0U |
| Endgerät | PC, Notebook, Drucker, Telefon, Kamera, IoT, Server, NAS, AP, virtuelle Maschine und eigene Typen mit Raum-, Datendosen- und Direktportzuordnung; Server und NAS auch mit Rackeinbau |

Die Sammlung enthält Vorlagen für Netzwerk, Stromversorgung, KVM, Konsole, Telefonie, Endgeräte und passives Rackzubehör. Server/Hypervisor und NAS/Storage werden jeweils einmal erfasst; die Aufstellung bestimmt den Rackeinbau. Die bisherigen separaten Rack-Server- und Rack-Storage-Standardtypen sind für Neuanlagen deaktiviert. Vorhandene Objekte bleiben erhalten und bearbeitbar.

Felder aus der Sammlung hinzufügen oder eigene Felder konfigurieren: Beschriftung, Abschnitt, Einheit, Pflichtangabe, Standardwert, Reihenfolge und Anzeigebedingung. Unterstützt werden Text, Zahl, Ja/Nein, Datum, Auswahl, Webadresse, IP-Adresse, Objektzuordnung, wiederholbare Listen und Messwerte mit Quelle und Zeitpunkt. Die **Formularvorschau** zeigt das spätere Erfassungsformular. Objektzuordnungen werden am einzelnen Gerät gewählt.

Für USV stehen unter anderem VA/W, Spannung, Phasen, Bypass, Batteriedaten, Wechseltermine, Laufzeittests und Messwerte bereit. KVM enthält Computerkanäle, IP-Zugriff, Video-/Tastaturanschlüsse, Adapter und Computerzuordnungen. Weitere Felder dokumentieren HA, WAN/VPN, PoE, WLAN, SIP, Lizenzen, CPU/RAM, Speicher, serielle Schnittstellen, Stromkreise und Verantwortlichkeiten.

## Geräte erfassen und wiederfinden

**Gerät hinzufügen** beziehungsweise **Neues Gerät** öffnet denselben Assistenten wie **Rack → Einbau hinzufügen**. Die Schritte sind **Typ → Angaben → Standort & Anschluss → Prüfen**. Der durchsuchbare Katalog ist nach Netzwerkgeräten, Endgeräten, Infrastruktur und Rackzubehör gegliedert. Im Rack werden passende Typen und das Patchfeld angeboten; Rack und Raum sind vorbelegt. Zusätzliche Technik-, Inventar- und Lebenszyklusfelder bleiben aufklappbar.

HE-belegende Geräte erhalten beim neuen Einbau einen Vorschlag für eine passende freie Startposition; Überschneidungen und Rackgrenzen werden auch serverseitig geprüft. Seitliche/0U-Geräte gehören zum Rack, belegen aber keine HE. Virtuelle Geräte erhalten keinen Rackeinbau und keinen physischen Datendosen- oder Switch-Port-Anschluss.

**Vorhandenes Gerät aus Bestand wählen** ordnet ein bestehendes Objekt zu. Es wird kein zweiter Server angelegt; Geräte-ID, Verkabelung, Zusatzdaten und Historie bleiben erhalten. Beim Rackwechsel wird der Geräteraum aus dem Rack übernommen. Der Einbau ist in Rackansicht, Geräteübersicht, Schrankdokumentation und Fotohinweisen enthalten.

Eigene Endgerätetypen werden unter **Einstellungen → Gerätetypen** im Bereich **Endgerät** angelegt. Die Endgeräteliste bietet den Einstieg **Endgerätetypen verwalten**. Der Katalog erlaubt auch **Eigenen Typ anlegen**. Eigene Typen erscheinen in der normalen Geräteanlage, Typanzeige, Suche, Filtern und Sammelbearbeitung. Der CSV-Import akzeptiert Typname oder Typkennung; optionale Zusatzwerte können über die JSON-Spalte `equipmentValues` zugeordnet werden. Pflichtangaben werden vor dem Schreiben geprüft.

Vorhandene Netzwerkknoten, Rack-Geräte und Endgeräte erscheinen im gemeinsamen Bestand mit einem Geräteprofil. Es wird kein zweites Inventarobjekt angelegt. Geräteansichten und Raumübersichten verlinken die vollständigen Angaben. Die globale Suche berücksichtigt Zusatzfelder; im gemeinsamen Bestand sind Suche und Typfilter verfügbar. CSV/XLSX-Exporte enthalten Feldkennungen, Beschriftungen, Werte und Einheiten, einschließlich archivierter Angaben.

## Anschlüsse und Beziehungen

Die Netzwerkport-Anzahl erstellt tatsächliche Netzwerkports. Stromeingänge/-ausgänge, KVM-Computerkanäle und Konsolenports erzeugen jeweils einzelne Anschlüsse. Verbundene Anschlüsse lassen sich nicht durch Verkleinern der Anzahl entfernen. Steckerstandards gelten für neue Anschlüsse; vorhandene individuelle Konfigurationen bleiben bestehen.

Unter **Anschlüsse & Beziehungen** einzelne Anschlüsse bearbeiten oder ergänzen. Funktion, Steckerform, Richtung und Zusatzangaben sind getrennt: Ein RJ45-Konsolenport ist beispielsweise kein Ethernet-Port. Unterstützt werden Netzwerk, Stromversorgung, KVM, serielle Konsole und Telefonie. Verbindungen tragen optional Kabelkennung und Notiz.

Beispiele: USV-Ausgang → PDU-Eingang → Server-Netzteil; KVM-Kanal → Computeranschluss; Konsolenserver → Firewall-Konsole. Nur kompatible, verfügbare Anschlüsse können verbunden werden. Netzwerkverbindungen zwischen Netzwerkknoten benutzen die bestehenden Uplink-Ports; Rack-Geräteschnittstellen können ebenfalls einen nativen Netzwerkport belegen. Endgeräte weiterhin über ihren bestehenden Datendosen-/Direktportdialog verbinden.

SNMP-Portstatus und LLDP stehen nur bei entsprechend aktivierten Netzwerkknoten zur Verfügung. Messwerte für USV, PDU und Sensoren werden mit Quelle und Zeitpunkt dokumentiert. Diese Version enthält keinen neuen automatischen USV-/Sensor-Pollingadapter. Zugangsdaten gehören nicht in Zusatzfelder: das Feld **Zugangsdaten-Referenz** verweist auf die externe Ablage; SNMP verwendet die bestehende verschlüsselte Konfiguration.

## Änderungen, Umwandlung und Sicherung

Entfernte Felder bleiben mit ihren bisherigen Werten als archivierte Angaben erhalten. Datentypen verwendeter Felder können nicht umgedeutet werden. Neue Pflichtfelder markieren fehlende Angaben bei bestehenden Geräten, verhindern aber nicht die Pflege des Altbestands. Deaktivierte Typen bleiben bei vorhandenen Geräten sichtbar und bearbeitbar. Unbenutzte eigene Typen können gelöscht werden; Standardtypen und verwendete Typen werden deaktiviert.

Ein Wechsel innerhalb desselben Erfassungsbereichs erfolgt beim Bearbeiten. **Erfassungsbereich umwandeln** ist eine gesonderte Administratoraktion, etwa Rack-Gerät → Netzwerkknoten. Die Profil-ID, Zusatzangaben, Anhänge und geeignete Anschlüsse bleiben erhalten; Objektzuordnungen werden auf das neue Inventarobjekt übertragen. Verkabelte oder geplante Netzwerkports sowie angeschlossene Endgeräte verhindern eine Umwandlung. Vorhandene VLAN-Zuordnungen müssen vor dem Wechsel zu einem Typ ohne VLAN-Funktion gelöst werden.

Veraltete gleichzeitige Bearbeitungen werden als Konflikt abgewiesen. Nach dem Löschen eines Inventarobjekts werden zugehörige Objektverweise bereinigt; Netzwerkports werden beim Löschen ihrer Infrastruktur-Gegenstelle freigegeben.

Mandantensicherungen enthalten Typen, Profile, Anschlüsse, Beziehungen, Fotohistorie und Rackeinbauten von Endgeräten. Das Sicherungsformat ist **Version 4**; Formate 1 bis 3 bleiben importierbar. Version 4 mit Anwendung 1.66.0 oder neuer wiederherstellen. Bei der Wiederherstellung werden Objekt-, Rack- und Anschluss-IDs einschließlich verschachtelter Zuordnungen auf den neuen Mandanten übertragen.
