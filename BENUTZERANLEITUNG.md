# Benutzeranleitung

Diese Anleitung erklärt die tägliche Arbeit mit der **Netzwerkverwaltung** aus
Anwendersicht (Stand v1.59.1). Sie setzt voraus, dass die Anwendung bereits läuft
(siehe [INSTALL.md](INSTALL.md); für eine Produktivinstallation siehe
[Docker & Portainer](docs/INSTALLATION-DOCKER-PORTAINER.md)).

## Inhalt

- [1. Anmeldung & Oberfläche](#1-anmeldung--oberfläche)
- [2. Rollen & Berechtigungen](#2-rollen--berechtigungen)
- [3. Mandanten wechseln](#3-mandanten-wechseln)
- [4. Dashboard & Konsistenzprüfung](#4-dashboard--konsistenzprüfung)
- [5. Stammdaten pflegen](#5-stammdaten-pflegen)
- [6. Die Verbindungskette](#6-die-verbindungskette)
- [7. Netzwerkknoten & Ports](#7-netzwerkknoten--ports)
- [8. Rack-Editor](#8-rack-editor)
- [9. Globale Suche](#9-globale-suche)
- [10. QR-Etiketten](#10-qr-etiketten)
- [11. Patchplanung](#11-patchplanung)
- [12. Export & Dokumentation](#12-export--dokumentation)
- [13. Zeitgesteuerter Topologie-Scan](#13-zeitgesteuerter-topologie-scan)
- [14. Einstellungen](#14-einstellungen)
- [15. Tipps & häufige Fragen](#15-tipps--häufige-fragen)
- [16. Tastaturbedienung](#16-tastaturbedienung)
- [17. Begriffe (Glossar)](#17-begriffe-glossar)
- [18. Neue Arbeitsabläufe und Sicherheit](#18-neue-arbeitsabläufe-und-sicherheit)

---

## 1. Anmeldung & Oberfläche

Sitzungen werden automatisch verlängert. Standardmäßig gelten 15 Minuten für
den Zugriffstoken und 7 Tage für das Refresh-Cookie; die Installation kann diese
Werte konfigurieren. Mehrere Browser oder Geräte besitzen eigene Sitzungen.
Ein weiterer Login beendet die anderen Sitzungen nicht. Gleichzeitige Verlängerungen
mehrerer Tabs werden zusammengeführt; **Abmelden** betrifft den aktuellen Browser.
Passwort-, Rollen-, E-Mail- und MFA-Änderungen machen alle bisherigen Sitzungen ungültig.
Bei einem vorübergehenden Verbindungsfehler kann **Erneut versuchen** die vorhandene
Sitzung wieder laden.

Die Anwendung wird im Browser unter `http://localhost:5173` (bzw. der von der
IT bereitgestellten Adresse) geöffnet. Nach dem Login mit E-Mail und Passwort
erscheint die Hauptoberfläche:

- **Linke Navigation** in drei Gruppen:
  - **Standorte & Verkabelung** – Standorte, Racks, Patchfelder, Datendosen,
    Patchplanung (falls für den Mandanten aktiviert).
  - **Netzwerk** – Netzwerkknoten, Topologie, VLANs, IP-Adressen, Geräte.
  - **Betrieb** – Konsistenzprüfung, Änderungen (Audit-Log), QR-Scan.
- **Kopfzeile** – globale Suche, Mandanten-Umschalter, Dark/Light-Mode,
  Update-Hinweis (falls eingerichtet), Einstellungen und Abmelden.
- **Fußzeile der Navigation** – die Versionsnummer ist anklickbar und öffnet
  die **Versionshistorie** (Neuerungen und Korrekturen je Release).

Auf schmalen Bildschirmen klappt die Navigation über das Menü-Symbol auf;
Tabellen werden dort zu Karten.

Nur in einer lokalen Entwicklungs-/Demoinstallation existiert der Seed-Zugang:

```
E-Mail:   admin@example.com
Passwort: admin123
```

> Produktiv legt die Administration bei der Installation einen individuellen
> Erstbenutzer an; dort existiert dieses Demo-Konto nicht.

---

## 2. Rollen & Berechtigungen

Jeder Benutzer hat genau eine Rolle. Sie steuert, was er tun darf:

| Rolle             | Lesen | Anlegen/Bearbeiten | Löschen | Benutzer-/Mandantenverwaltung |
| ----------------- | :---: | :----------------: | :-----: | :---------------------------: |
| **Leser**         |  ✅   |        –           |    –    |              –                |
| **Techniker**     |  ✅   |        ✅          |    –    |              –                |
| **Administrator** |  ✅   |        ✅          |   ✅    |             ✅                |

Fehlt eine Schaltfläche (z. B. „Neu" oder „Löschen"), reicht die eigene Rolle
dafür nicht aus. Leser sehen an Detailseiten und Port-Drawern einen
entsprechenden Hinweis. Der **letzte Administrator** eines Systems kann weder
gelöscht noch herabgestuft werden; die eigene Administrator-Rolle lässt sich
nicht selbst abgeben.

---

## 3. Mandanten wechseln

Die Anwendung ist **mandantenfähig**: Daten verschiedener Organisationen oder
Standorte bleiben strikt getrennt. Über den **Mandanten-Umschalter** in der
Kopfzeile wechselt man den aktiven Mandanten – alle Listen und Auswertungen
beziehen sich danach auf diesen Mandanten. Steht man gerade auf einer
Detailseite, springt die Anwendung beim Wechsel auf das Dashboard.

Ein **Standard-Mandant** kann pro Benutzer in den Einstellungen hinterlegt
werden; er ist nach dem Login automatisch aktiv.

Der aktive Mandant gilt **pro Browser-Tab**. Zwei Tabs können unabhängig in
verschiedenen Mandanten arbeiten; Anzeige, Anfragen und zwischengespeicherte
Daten benutzen jeweils denselben Kontext. Ein Reload erhält die Auswahl des
Tabs. Vor einem Wechsel oder einer Abmeldung fragt die Anwendung bei offenen
Entwürfen nach Speichern, Verwerfen oder Weiterbearbeiten. Ein fehlgeschlagenes
Speichern lässt den Entwurf geöffnet. Ohne zugewiesenen Mandanten erscheint
ein eigener Zugangshinweis mit Link zum Konto.

---

## 4. Dashboard & Konsistenzprüfung

Das **Dashboard** (Startseite) zeigt:

- **Erste Schritte** – eine Checkliste für einen neuen Mandanten (Standort,
  Raum, Rack, Netzwerkknoten, Patchfeld, VLAN). Jeder offene Punkt ist ein
  Link direkt zur passenden Seite; die Karte verschwindet, sobald alles
  angelegt ist.
- **Kennzahlen** – Standorte, Racks, Netzwerkknoten und Ports in einer Reihe;
  die Port-Kachel zeigt zusätzlich die Auslastung (belegt/frei). Jede Kachel
  führt zur zugehörigen Liste.
- **Konsistenzprüfung** – Anzahl offener Hinweise mit Sprung in die Prüfung.
- **Letzte Änderungen** – die jüngsten Einträge des Audit-Logs.
  Systemupdates nennen Ausgangs- und Zielversion, zum Beispiel **Update von
  Version 1.60.1 → Version 1.61.0**. Ältere Einträge mit ausschließlich
  gespeicherter Zielversion zeigen **Update auf Version …**.
- **Verkabelung & Link-Status** (Link-Status nur, wenn per SNMP abgerufen).
- **Zuletzt geöffnet** – die letzten fünf Detailseiten (pro Mandant).
- **Verbindungsliste exportieren** – Export der dokumentierten
  Verbindungsketten, optional eingegrenzt auf Standort/Etage (die Eingrenzung
  wirkt nur auf den Export, nicht auf die Kennzahlen).

Die **Konsistenzprüfung** (Navigation → Betrieb) deckt typische
Dokumentationsfehler auf, z. B.

- Port ohne Gegenstelle (weder Patchfeld noch direktes Endgerät noch Uplink),
  Port ohne VLAN, Port mit Gerät ohne Link,
- Datendose defekt, Datendose ohne Patchfeld,
- Gerät ohne Datendose, MAC-Adresse doppelt, IP-Adresse doppelt.

Jeder Hinweis ist ein Link zum betroffenen Objekt; „Erneut prüfen" lädt die
Prüfung neu.

---

## 5. Stammdaten pflegen

Stammdaten werden in den jeweiligen Bereichen über die linke Navigation
verwaltet. Das Bedienmuster ist überall gleich:

1. Bereich öffnen (z. B. **Netzwerkknoten**).
2. **„Neu …"** anlegen oder in der Liste auf das **Stift-Symbol**
   (Bearbeiten) bzw. **Papierkorb-Symbol** (Löschen) klicken. Ein Klick auf
   die Zeile öffnet die Detailseite.
3. Im Dialog die Felder ausfüllen und mit **Speichern** oder **Enter**
   bestätigen. Fehler (z. B. „Hostname bereits vergeben") erscheinen direkt am
   betroffenen Feld.

Alle Listen haben ein **Suchfeld** und – wo sinnvoll – einen
**Standortfilter**, der in der Adresse (`?site=`) und als Voreinstellung
gespeichert wird. Listen mit Standortbezug sind nach Standort › Etage
gruppiert; die Gruppen lassen sich auf- und zuklappen. Kleine Bestände (bis
drei Standorte oder bis 50 Zeilen) starten aufgeklappt, größere eingeklappt;
„Alle ein-/ausklappen" schaltet um.

**Auf dem Smartphone** zeigt der Seitenkopf nur die Hauptaktion (z. B. „Neues
Gerät"); alle weiteren Aktionen liegen im **⋮-Menü** daneben. Suchfeld und
Anzahl bleiben sichtbar, die übrigen Filter öffnen sich über den Knopf
**„Filter"** – ein Zähler daran zeigt, wie viele gesetzt sind, und gesetzte
Filter erscheinen als abwählbare Chips. Auf Detailseiten von Netzwerkknoten
stehen die Ports an erster Stelle; SNMP/Topologie und Verlauf sind eingeklappt.

Empfohlene Reihenfolge beim Erstaufbau, weil die Objekte aufeinander aufbauen:

```
Standort → Gebäude → Etage → Raum
        → Rack → Netzwerkknoten (mit Ports)
        → Patchfeld (+ Datendosen)
        → VLAN → Gerät
```

| Bereich            | Inhalt                                                          |
| ------------------ | --------------------------------------------------------------- |
| **Standorte**      | Standort › Gebäude › Etage › Raum als Baum                      |
| **Racks**          | Verteilerschränke mit Höheneinheiten (HE)                       |
| **Patchfelder**    | Patchfelder mit ihren Ports, Kupfer oder Glasfaser              |
| **Datendosen**     | Anschlussdosen in den Räumen                                    |
| **Netzwerkknoten** | Switches und SD-RED-Geräte inkl. Ports                          |
| **VLANs**          | VLAN-Definitionen (ID, Name, Farbe, Beschreibung)               |
| **IP-Adressen**    | Subnetze mit Belegung und IP-Reservierungen                     |
| **Geräte**         | Endgeräte (PC, Telefon, AP, Drucker …)                          |

### 5.1 Standorte

Der Bereich **Standorte** zeigt den Baum Standort › Gebäude › Etage › Raum.
Über das Plus-Symbol am jeweiligen Eintrag wird das nächste Element angelegt;
Standorte lassen sich mit den Pfeilen sortieren.

- **Mehrere Etagen oder Räume auf einmal**: das Listen-Symbol neben dem Plus
  öffnet einen Dialog, in dem je Zeile ein Name steht (z. B. `EG`, `1. OG`,
  `2. OG`). Bei Etagen kann optional die **Ebene (Zahl)** der ersten Zeile
  angegeben werden; jede weitere Zeile erhält die nächsthöhere Ebene.
- **Raum direkt aus der Auswahl anlegen**: überall, wo ein Raum gewählt wird
  (Rack, Datendose, Gerät, Patchfeld), gibt es im Raumfeld **„Raum anlegen"** –
  der neue Raum wird sofort übernommen.
- Die **Raum-Detailseite** listet Racks, Netzwerkknoten, Patchfelder,
  Datendosen und Endgeräte des Raums und bietet Schnellaktionen
  („Datendose/Gerät/Rack anlegen" mit vorbelegtem Raum).
- **Namen sind eindeutig**: je Gebäude darf ein Etagenname, je Etage ein
  Raumname nur einmal vorkommen. Ein doppelter Name wird beim Speichern
  abgelehnt; die Mehrfachanlage meldet die betroffene Zeile.

#### Gebäude- und Etagenpläne

Unter **Standorte** öffnet **Gebäudepläne** am Gebäude die Planverwaltung;
**Etagenplan** an einer Etage wählt diese direkt aus. In der Raumübersicht führt
**Im Etagenplan anzeigen** zum passenden Plan und markiert den Raum.

1. **Plan hochladen**: PDF, PNG oder JPG bis 20 MB auswählen. Bei PDFs die
   gewünschte Seite wählen, Etage und Planbezeichnung festlegen. Die Vorschau
   wird lokal im Browser erzeugt; PDF-Schriften werden mit der Anwendung ausgeliefert.
2. **Räume zuordnen**: einen vorhandenen Raum der Etage wählen und seine Fläche
   aufziehen. Alternativ Position und Größe in Prozent eingeben. **Fläche hinzufügen**
   fügt eine Teilfläche zum Entwurf hinzu. Ein Raum kann mehrere Teilflächen haben:
   überlappende oder aneinanderliegende Rechtecke erscheinen als zusammenhängende
   Raumform ohne innere Trennlinien, etwa für L-förmige Räume und verzweigte Flure.
   **Raumfläche erweitern** ergänzt weitere Bereiche; **Erweiterung übernehmen**
   fügt sie zum Entwurf hinzu. Die gemeinsame Kontur mit einer Beschriftung wird
   schon beim Zeichnen angezeigt. **Kanten einrasten** schließt beim Zeichnen
   kleine Abstände zu nahen Kanten desselben Raums und ist abschaltbar.
   Bei getrennten Bereichen erscheint ein Hinweis; echte Lücken werden nicht
   automatisch überbrückt. **Flächenentwurf verwerfen** verwirft nur die gerade
   gezeichnete oder geänderte Fläche.
   Bereits zugeordnete Räume sind in Auswahl und Raumliste gekennzeichnet.
   **Teilflächen bearbeiten** zeigt die ursprünglichen Rechtecke. Die Auswahl
   **Teilfläche bearbeiten** wählt eine vorhandene Fläche zum Ändern oder Entfernen;
   **Zuordnung entfernen** entfernt alle Teilflächen des gewählten Raums.
   **Letzte Änderung zurück** macht einen Bearbeitungsschritt rückgängig.
   **Zuordnungen speichern** speichert und lässt die Bearbeitung geöffnet.
   **Fertig** speichert die Änderungen und beendet die Bearbeitung. Pro Plan sind
   insgesamt bis zu 500 Teilflächen möglich.
3. **Raum anklicken**: die Raumvorschau zeigt aktuelle Bestandszahlen. **Raumübersicht
   öffnen** führt zu Racks, Netzwerkknoten, Patchfeldern, Dosen, Geräten und Begehung.
   **Zurück zum Etagenplan** erhält Planstand und Raumauswahl.

Die Detailansicht einer Datendose zeigt den Etagenplan, wenn ihr Raum darauf
markiert ist. Hervorgehoben wird der Raum, nicht die genaue Position der Dose.
**Raum im Etagenplan öffnen** führt zum vollständigen Plan. Enthält nur ein älterer
Planstand eine Raumzuordnung, wird dies ausdrücklich angezeigt; mehrere passende
Planstände sind auswählbar.

Die Ansicht lässt sich mit **− / +** in Schritten von 25 % zwischen **25 % und 300 %**
skalieren. **Einpassen** setzt sie auf 100 %. Die zuletzt gewählte Zoomstufe wird
in diesem Browser je Benutzer, Mandant und Planstand gespeichert, auch nach
Neuladen oder erneutem Anmelden. Bei blockiertem Browserspeicher gilt sie für die Sitzung.

Jeder Upload ist ein eigener Planstand. Alte Stände bleiben über **Planstand**
wählbar; neue Zeichnungen erhalten neue Raumzuordnungen. Umbenennen eines Raums
ändert dessen Beschriftung im Plan. Verschieben auf eine andere Etage oder Löschen
entfernt seine bisherigen Planflächen. Ohne Plan bleibt die normale Raumliste erreichbar.
Administratoren und Techniker dürfen hochladen und zuordnen, Leser ansehen und herunterladen.
Nur Administratoren löschen Planstände; Räume und Inventar bleiben dabei erhalten.

### 5.2 Netzwerkknoten

Ein Netzwerkknoten ist ein **Switch** oder eine **SD-RED** (Außenstelle ohne
Switch, mit LAN-/WAN-Ports, ohne SNMP). Beim Anlegen:

- **Port-Namensschema** wählen (Vorlagen wie `GigabitEthernet1/0/{n}`,
  `Port {n}` oder frei) – eine Vorschau zeigt die ersten Namen. Standard sind
  48 Ports.
- **Rack und Position (HE)**: das Positionsfeld bietet die **freien
  Startpositionen** des Racks passend zur Höhe (HE) an; eine freie Eingabe wird
  vom Server auf Überschneidungen geprüft.
- **Rackauswahl**: der Standortfilter grenzt die Auswahl ein. Bei „Alle
  Standorte“ erscheinen die Racks nach Standort gruppiert, mit Gebäude, Etage
  und Raum unter dem Racknamen. Im Rackfeld nach Rackname, Standort, Gebäude,
  Etage oder Raum suchen. Racks ohne Standort stehen unter „Nicht zugeordnet“;
  „Ohne Rackzuordnung“ entfernt die Auswahl. Beim Bearbeiten und beim Anlegen
  aus einem Rack sind die vorhandene Zuordnung beziehungsweise das Ausgangsrack
  vorbelegt. Ein Filterwechsel erhält Rack und HE-Position, solange das Rack
  zum gewählten Standort gehört; bei einem anderen Standort werden sie geleert.
- **Daten übernehmen**: Hersteller/Modell/Portanzahl eines bestehenden
  Netzwerkknotens als Vorlage verwenden.

Auf der Detailseite: **Bearbeiten**, **Ports umbenennen** (neues Schema für
alle Datenports mit Vorschau), **Drucken**, **Portliste exportieren** sowie die
**SNMP-Karte** (Zugangsdaten eigener oder Mandanten-Standard, „SNMP testen",
„Link-Status abrufen"). Details zu Ports in [Abschnitt 7](#7-netzwerkknoten--ports).

### 5.3 Patchfelder

- **Neues Patchfeld** legt Name, Medium (Kupfer/Glasfaser), Portanzahl, Rack
  und Position (HE) fest. Optional werden **Datendosen gleich mitangelegt**
  (Bezeichnung aus Muster, Raum für alle / je Raumgruppe / je Port) oder
  bestehende Datendosen verknüpft.
- Detailseite: Port-Raster mit Farben je Zustand, dazu die Aktionen
  **Patchen** (Massen-Patchung 1:1 auf Switch-Ports ab einer Startnummer, mit
  Probelauf), **Datendosen zuordnen** (Tabelle je Port: bestehende Datendose
  wählen oder neue anlegen, mit Ausfüllhilfen), **Aus Rack entfernen**,
  **Bearbeiten**, **Drucken**.
- Ein Klick auf einen Patchfeld-Port öffnet den **Port-Drawer**: Switch-Port
  **verbinden/trennen**, Datendose verbinden/trennen, Glasfaser-Strecke zu
  einem anderen Patchfeld, Markierung/Notiz für Fremdports. Datendose und
  Strecke schließen sich gegenseitig aus. Der geöffnete Port steht in der
  Adresse (`?port=<Portnummer>`, also die Nummer vom Etikett) – Links darauf
  sind teilbar; Verbindungskette, Datendosen und Patchpläne springen direkt
  auf den richtigen Port.
- **„QR-Etiketten je Port"** erzeugt ein Etikett pro Patchfeld-Port; der Scan
  öffnet das Patchfeld mit genau diesem Port.

### 5.4 Datendosen

- Liste: Klick auf **Bezeichnung**, **Raum**, **Patchfeld-Port** oder **Status**
  sortiert die Datendosen innerhalb ihrer Raumgruppen. Die Hierarchie
  **Standort → Etage → Raum** lässt sich einzeln auf- und zuklappen;
  die Raumzeile zeigt die Anzahl der passenden Datendosen. Ein
  weiterer Klick kehrt die Richtung um; der Pfeil zeigt die aktive Sortierung.
  Zahlen werden natürlich sortiert (Port 2 vor Port 10), fehlende Zuordnungen
  stehen am Ende. Die Sortierung bleibt erhalten und wird in **Ansichten**
  mitgespeichert.
- **Alle ausklappen** öffnet alle Ebenen wieder, auch zuvor eingeklappte Räume.
  Einzelne Klappzustände bleiben bei einem erneuten Seitenbesuch erhalten.
  Die Spalte **Raum** sortiert die Raumgruppen auf- oder absteigend.
- Anlegen einzeln oder **„Mehrere"** (Präfix/Start/Anzahl/Stellen erzeugen die
  Bezeichnungen, die Liste bleibt frei editierbar).
- **CSV-Import** (Spalten `label;raum;beschreibung`) mit Vorlage, Probelauf und
  Fehlerliste je Zeile.
- Detailseite: **Bearbeiten** (Bezeichnung, Raum, Beschreibung, defekt),
  Verbindung zum Patchfeld-Port verbinden/trennen, Liste der angeschlossenen
  Endgeräte, Verbindungskette und Verlauf. In der Liste lässt sich eine
  Datendose per Symbol als **defekt** markieren.

### 5.5 Geräte

**Gemeinsam genutzte Datendosen:** Ab zwei zugeordneten Geräten erscheint ein
blauer Hinweis **„2 Geräte · geteilt“** bzw. **„geteilt · 2“**. Er steht in der
Datendosenliste, beim Anschluss in der Geräteliste und auf den Detailseiten
sowie bei den Dosen in der Raumübersicht. Klick oder Antippen öffnet die
zugeordneten Geräte mit Links zu deren Details. Mit **„Nur mehrfach belegte“**
lassen sich solche Dosen filtern; der Filter bleibt erhalten und kann in
einer Ansicht gespeichert werden. Switch- und Patchfeld-Portkacheln zeigen
zusätzlich die Geräteanzahl. Im Portdetail ist die Geräteliste zugänglich.

Die Anzeige zählt alle gespeicherten Gerätezuordnungen, auch aus anderen
Räumen oder mit Status „Geplant“. Sie zeigt keine gemessene Erreichbarkeit.
In der Verbindungskette stehen mehrere Geräte gemeinsam in einer Gruppe;
eine bestimmte Durchschleifreihenfolge wird daraus nicht abgeleitet.
Das Häkchen **„Datendose mehrfach belegen“** erlaubt eine gemeinsame
Zuordnung; es ist selbst kein Nachweis einer Mehrfachbelegung.

- **Neues Gerät**: Name, Typ, Status (Lebenszyklus), IP/MAC, Raum, Seriennummer
  und der **Anschluss** – entweder an einer **Datendose** oder **direkt an
  einem Switch-Port** (gegenseitig exklusiv). Belegte Ports sind gesperrt und
  zeigen die Belegung; eine Datendose kann mit **„Datendose mehrfach belegen"**
  (Durchschleifung, z. B. Telefon + PC) geteilt werden. Fehlt die Datendose,
  legt **„+ Neu anlegen"** sie direkt aus dem Feld an.
- **Betriebsstatus und Anschlussstatus** werden getrennt geführt. „Aktiv“,
  „In Wartung“ oder „Defekt“ bleiben Ihre Inventarangaben. Daneben zeigt der
  Anschlussstatus automatisch, ob die dokumentierte Strecke bis zu einem
  Switch reicht. Eine Datendose allein bedeutet noch keine vollständige
  Switch-Verbindung. Der Listenfilter **Anschlussstatus** bietet unter anderem
  „Ohne Switch-Verbindung“ und „Unvollständige Strecke“; er bleibt in URL und
  gespeicherten Ansichten erhalten.
- **Kabelanschluss vorgesehen**: bei einem ausschließlich drahtlos genutzten
  Gerät ausschalten. Ohne zugeordnetes Kabel erscheint dann neutral
  „Kein Kabelanschluss vorgesehen“. Vorhandene Verbindungen werden dadurch
  nicht getrennt. Virtuelle Geräte benötigen ebenfalls keinen Kabelanschluss.
- **Freie Datendosen außerhalb des Raums anzeigen:** Der Schalter ergänzt
  freie, intakte Dosen anderer Räume desselben Mandanten. Standort, Gebäude,
  Etage und Raum stehen in der Auswahl. Der Geräteraum bleibt beim Zuweisen
  erhalten, beispielsweise bei einem Kabel zum Nachbarraum. Belegte oder
  defekte Dosen anderer Räume werden nicht ergänzt. Ausschalten begrenzt die
  Suche wieder; eine bereits ausgewählte externe Dose bleibt erhalten.
  Ohne gewählten Geräteraum werden ohnehin alle Räume angezeigt und der
  Raum einer ausgewählten Dose übernommen.
- **IP-Prüfung**: beim Tippen zeigt das IP-Feld das erkannte Subnetz und
  Konflikte an; **„Nächste freie"** schlägt die nächste freie Adresse des
  Subnetzes vor.
- Liste: Spalte **Anschluss** (Datendose oder Switch-Port als Link),
  **Sammelbearbeitung** (Häkchen setzen → Status/Typ/Raum für alle ändern),
  Menü **Import** mit „Geräte importieren" (CSV) und **„Verbindungen
  importieren"** (Switch-Port ↔ Patchfeld-Port ↔ Datendose, mit Probelauf).
- Detailseite: **Bearbeiten**, Stammdaten, Lebenszyklus-Daten, Verbindungskette
  bis zum Switch-Port, Verlauf.

**VLANs** haben dieselbe **Sammelbearbeitung**: Häkchen in der Liste setzen,
dann **Farbe** und/oder **Beschreibung** für alle gewählten VLANs in einem
Schritt ändern. Nicht angehakte Felder bleiben unverändert.

**Datendosen, Racks und Patchfelder** bieten ebenfalls eine Sammelbearbeitung:
Häkchen neben den Einträgen setzen und **Sammelbearbeitung (Anzahl)** öffnen.
Das Häkchen im Tabellenkopf wählt alle aktuell gefilterten Einträge, auch in
eingeklappten Gruppen. Herausgefilterte Einträge werden nicht mitgeändert.
Der Dialog nennt die Ziele vor dem Anwenden; maximal 500 Einträge je Vorgang.

- Bei **Datendosen** kann der Funktionsstatus auf „Defekt“ oder
  „Funktionsfähig“ gesetzt werden. „Unverändert“ behält den jeweiligen Status.
- In allen drei Listen kann **Beschreibung setzen** aktiviert werden.
  Ein leeres Beschreibungsfeld entfernt die bisherigen Beschreibungen.
- Nicht gesetzte Felder bleiben erhalten. Gerätezuordnungen, Räume,
  Rackpositionen und Verkabelungen werden durch diese Sammelaktion nicht geändert.
- Administratoren und Techniker dürfen die Aktion ausführen; Leser haben
  keine Auswahlfelder. Jede erfolgreiche Änderung wird je Objekt protokolliert.
  Fehlt ein Zielobjekt, wird die gesamte Sammeländerung zurückgenommen.

### 5.6 IP-Adressen (IPAM)

- **Subnetze** mit CIDR, VLAN und Beschreibung; das Aufklappen zeigt die
  **Belegung** (Geräte, Netzwerkknoten, Reservierungen) mit Links.
- **IP-Reservierungen** für feste Adressen. Aus einer Reservierung lässt sich
  mit einem Klick ein **Gerät anlegen** (IP und Name vorbelegt). Das Speichern
  legt das Gerät an und übernimmt die Reservierung in einem gemeinsamen Vorgang.
  Ist die IP inzwischen belegt, bleiben Formular und Reservierung erhalten.
- Der **Lookup** aus dem Geräteformular (siehe 5.5) nutzt dieselben Daten.

---

### 5.7 Gespeicherte Ansichten

Auf allen Listenseiten lassen sich die eingestellten Filter unter einem Namen
speichern und später mit einem Klick wieder laden – etwa „Defekte Dosen im
Rathaus" oder „Drucker Verwaltung".

- Filter wie gewohnt einstellen, dann auf das **Speichern-Symbol** neben dem
  Feld **Ansicht** klicken und einen Namen vergeben.
- Über das Feld **Ansicht** wird eine gespeicherte Ansicht geladen; die leere
  Auswahl setzt die Filter zurück.
- Vorhandene Ansichten lassen sich **umbenennen** und **löschen**. Wird ein
  bereits vergebener Name verwendet, fragt die Anwendung nach, ob die
  vorhandene Ansicht mit den aktuellen Filtern überschrieben werden soll.
- Sobald ein Filter von Hand geändert wird, springt die Auswahl von selbst auf
  „ohne Ansicht" zurück – die gespeicherte Ansicht bleibt unverändert.

Ansichten gehören **Ihnen persönlich** und gelten je Mandant: Andere Benutzer
sehen sie nicht, und beim Wechsel des Mandanten erscheinen dessen eigene
Ansichten.

---

## 6. Die Verbindungskette

Kernidee der Anwendung ist die durchgängige Dokumentation der physischen
Verkabelung:

```
Switch-Port → Patchfeld-Port → (Strecke) → Datendose → Endgerät
```

Diese Kette wird auf jeder Detailseite (Port, Patchfeld-Port, Datendose,
Gerät) angezeigt und ist **in beide Richtungen anklickbar**: Vom Switch-Port
aus gelangt man bis zum Endgerät – und vom Gerät aus zurück bis zum
Switch-Port. Das aktuelle Objekt ist hervorgehoben; Glasfaser-Strecken
zwischen Patchfeldern erscheinen als eigener Schritt.

Endgeräte werden entweder **über die Patchkette** (Datendose → Patchfeld →
Port) oder **direkt** an einem Switch-Port angeschlossen. Der **Port-Status**
(Frei/Gepatcht/Aktiv/Trunk-Uplink) wird daraus automatisch abgeleitet. Ein Port kann
nur eine Art Gegenstelle haben: Patchfeld **oder** direktes Endgerät **oder**
Uplink zu einem anderen Netzwerkknoten – die Oberfläche erklärt, was zuerst
getrennt werden muss.

---

## 7. Netzwerkknoten & Ports

Im Bereich **Netzwerkknoten** eine Zeile anklicken (oder das Auge-Symbol für
die Schnellansicht), um die **grafische Portansicht** zu öffnen:

- Ports sind nach Status **farbcodiert** (die Legende zeigt nur Status, die
  im Raster vorkommen); beim Überfahren erscheinen Details (VLAN, Datendose,
  Endgerät). SFP-Ports sind gestrichelt markiert; nach einem SNMP-Abruf zeigt
  ein Punkt den Link-Status.
  **Grün** bedeutet: bis zum Endgerät dokumentiert, direkt oder über die
  Verkabelung. **Gelb**: Datendose erreicht, kein Endgerät zugeordnet.
  **Orange**: Strecke unvollständig, beispielsweise Patchfeld ohne weitere
  Zuordnung. **Rot**: bekannte defekte Datendose oder Belegungskonflikt.
  **Grau**: laut Dokumentation frei. **Blau**: Trunk/Uplink, auch über eine
  Patchfeldstrecke zu einem anderen Switch. Fremdnutzung wird gesondert
  gekennzeichnet; eine absichtlich extern genutzte Strecke benötigt keine
  interne Datendose. Direkt angeschlossene Endgeräte brauchen ebenfalls keine
  Datendose. Mehrere Geräte an einer Dose zählen als ein belegter Switch-Port.
  Die Kennzeichnung gilt in Raster, Tabelle, Portdetails, Verbindungskette und
  Portlisten-/Verbindungsexporten; Patchfelder nutzen dieselben Regeln.
  Rack- und Switchlisten zeigen kompakte Zähler. In der Rackansicht steht die
  Zusammenfassung je Switch unter dem Rack; Einbauten behalten ihre Typfarben.
  Die Anzeige beschreibt die Dokumentation, nicht die Erreichbarkeit.
  Der separate **SNMP-Linkstatus** zeigt den Zeitpunkt der letzten Abfrage.
  Nach 15 Minuten gilt sie als veraltet und wird neutral dargestellt; ohne
  Abfrage ist der Link unbekannt. Ein aktiver Switch-Link bestätigt nicht jedes
  einzelne Endgerät an einer geteilten Dose.
- Ein Klick auf einen Port öffnet den **Port-Drawer** rechts. Er enthält:
  - **Bearbeiten** – Name, Beschreibung, Geschwindigkeit, Duplex (Enter
    speichert; doppelte Namen werden am Feld gemeldet),
  - **VLAN** – Trunk/Uplink, SFP-Kennzeichnung, Access-VLAN, getaggte VLANs,
  - **Verkabelung** – Patchfeld-Port **verbinden/trennen**, Endgerät
    **verbinden/trennen**, Uplink zu einem anderen Netzwerkknoten
    verbinden/trennen, **„In Patchplan aufnehmen"**. **„Endgerät direkt am Port“**
    einschalten, um die Endgeräteauswahl einzublenden. **„Neues Endgerät“**
    zeigt die Pflichtfelder Name und Gerätetyp und legt das Gerät direkt am
    Port an. Bei verbundenem Patchfeld oder Uplink ist der Schalter gesperrt.
    Einklappen trennt keine Verbindung; beim Portwechsel wird die Auswahl
    zurückgesetzt,
  - die Verbindungskette und den Verlauf des Ports.

  **„Verbindung zum Patchfeld-Port trennen“** löst nur den Switch-Anschluss.
  Die Verbindung zwischen Patchfeld-Port und Datendose sowie Geräte an der Dose
  bleiben erhalten. Eine Datendose lässt sich im Switch-Menü weiterhin verbinden;
  zum Trennen der Dose das Patchfeld oder die Datendose öffnen.

  Bei **Touch-Bedienung** öffnet das erste Antippen eines durchsuchbaren
  Auswahlfelds die Liste ohne Texteingabe. Ein zweiter Tipp auf das Suchfeld
  aktiviert Suche und Tastatur. Nach einer Auswahl oder dem Schließen beginnt
  die nächste Auswahl wieder mit der Liste. Das gilt auch für Rack- und
  Raumzuordnungen; Maus- und Hardware-Tastaturbedienung bleiben direkt möglich.

  Der gewählte Port steht in der Adresse (`?port=`), Links darauf sind teilbar.
- **Mehrfachauswahl**: Shift-Klick wählt einen Bereich, Strg/Cmd-Klick einzelne
  Ports; alternativ Bereich als Text (`1-24, 30`), „Alle", „Alle SFP",
  „Auswahl umkehren". Die **Sammelaktion** setzt VLAN, getaggte VLANs, Modus,
  Beschreibung oder Medium für alle gewählten Ports.
- **Tabellenmodus**: der Umschalter **„Raster / Tabelle"** zeigt alle Ports als
  editierbare Tabelle (Name, Beschreibung, VLAN, Geschwindigkeit, Duplex,
  Modus, Medium). Geänderte Zellen sind farbig hinterlegt; **Enter** springt in
  die nächste Zeile, Umschalt+Enter zurück. **„Prüfen"** ist ein Probelauf und
  markiert Konflikte (z. B. doppelte Namen) an der Zeile, **„Speichern"**
  schreibt alle Änderungen gemeinsam – oder bei einem Konflikt gar nichts.
  Das Tauschen zweier Portnamen ist in einem Schritt möglich. Die Ansicht steht
  in der Adresse (`?view=table`); ungespeicherte Änderungen werden beim
  Wechsel zurück zum Raster nachgefragt.
- **Ports umbenennen** wendet ein neues Namensschema auf alle Datenports an
  (Vorschau der ersten Namen, Startnummer wählbar).
- Techniker/Administratoren dürfen ändern; jede Änderung wird im
  **Audit-Log** protokolliert und im Verlauf angezeigt.

> Beispiel zum Ausprobieren (Seed-Daten): **Netzwerkknoten → SW-OG2-01**
> öffnen, **Port 24** anklicken und die Kette bis zum „Telefon Empfang"
> verfolgen.

---

### Konfigurationen importieren (ab 1.74.0)

Auf der Detailseite eines Netzwerkgeräts **Konfiguration importieren** wählen.
Unterstützt werden Cisco IOS/IOS-XE, Aruba AOS-S/HP und AOS-CX,
LANCOM-Switches mit LCOS SX, Sophos-CS-Switches sowie VLANs aus Sophos-SFOS
`Entities.xml` (XG/XGS). Text oder Datei auswählen, Vorschau prüfen, Zielports
bei Bedarf zuordnen und erst danach übernehmen. Standardmäßig werden
getaggte VLANs ergänzt und vorhandene VLAN-Namen beibehalten. Verkabelungen
und Portnamen bleiben erhalten. Anleitung, Grenzen und Beispiele:
[Konfigurationsimport](docs/KONFIGURATIONSIMPORT.md).

## 8. Rack-Editor

Im Bereich **Racks** ein Rack öffnen, um den **grafischen Rack-Editor** zu
nutzen:

- Netzwerkknoten, Patchfelder und **Rack-Geräte** (Firewall, USV, Server …
  mit farbigen Kategorien) werden **per Drag & Drop** oder per Tastatur auf
  Höheneinheiten platziert. Noch nicht montierte Einbauten liegen in der
  Ablage „Nicht montiert".
- Die Belegung der Höheneinheiten (HE) wird maßstäblich dargestellt; ein Klick
  auf einen Einbau öffnet dessen Detailseite.
- **Rack-Gerät hinzufügen** legt sonstige Geräte an; Kategorien lassen sich im
  selben Dialog verwalten.
- **Rack-Fotos** lassen sich hochladen und vergrößern. Jedes neue Foto wird
  als eigene Version gespeichert; die **Fotohistorie** enthält ältere Bilder,
  Upload-Zeitpunkt, Benutzer, Kommentare und Prüfnachweise. Fotos und Historie
  sind Teil des Mandanten-Backups.
- Beim Anlegen von Netzwerkknoten und Patchfeldern schlägt das Positionsfeld
  die **freien HE** des Racks vor.

Racks werden im Bereich **Racks** angelegt (Name, Höheneinheiten, Raum – der
Raum lässt sich dort direkt anlegen). „Aus Rack entfernen" auf der Patchfeld-
bzw. Netzwerkknoten-Seite löst den Einbau, ohne ihn zu löschen.

Beim Foto-Upload ist **Aufgenommen am** optional. Das tatsächliche Aufnahmedatum
ist vom automatisch gespeicherten Upload-Zeitpunkt getrennt. Ohne ausdrückliche
Bestätigung **„Foto zeigt den aktuellen Rack-Aufbau“** bleibt die Aktualität
ungeprüft. Bestehende Fotos erhalten kein erfundenes Aufnahmedatum.
Bei bekanntem Aufnahmedatum werden bereits dokumentierte Änderungen danach
berücksichtigt. Ohne Aufnahmedatum lassen sich Änderungen nach dem Upload
erkennen; auch ein ungeprüftes Foto erhält dann den Aktualisierungshinweis.

**„Foto aktualisieren“** erscheint, wenn nach der letzten Bestätigung relevante
Änderungen dokumentiert wurden: Einbau, Ausbau, Gerätewechsel, Position oder
Bauhöhe, Portanzahl/-medium sowie Verkabelung an Switches und Patchfeldern.
USV, KVM und andere Rack-Geräte werden ebenfalls berücksichtigt. Beim Wechsel
zwischen Racks sind beide betroffen. Reine IP-, VLAN-, Firmware-, Beschreibungs-
oder SNMP-Änderungen sowie automatisch erkannte Statusänderungen lösen keinen
Hinweis aus. **„Änderungen ansehen“** zeigt die Gründe mit Zeitpunkten und
vorherigen/neuen Werten.

Mit **„Foto geprüft“** kann ein Techniker nach Sichtprüfung bestätigen, dass
das vorhandene Foto weiterhin zum Aufbau und zur Verkabelung passt. Benutzer,
Zeitpunkt und optionale Prüfnotiz bleiben in der Fotohistorie erhalten; das
Aufnahmedatum ändert sich nicht. Wurde das Rack inzwischen verändert, wird
eine Bestätigung des alten Stands abgelehnt.

In der Rack-Liste zeigt **„Fotos aktualisieren / prüfen“** veraltete und ungeprüfte
Fotos. Der Filter bleibt erhalten und kann in einer Ansicht gespeichert werden.
**„Aktuelles Foto entfernen“** nimmt ein Foto aus der Rack-Ansicht; ältere Bilder
und Prüfnachweise bleiben in der Fotohistorie verfügbar. Leser können Fotos und
Historie ansehen, aber weder hochladen noch prüfen oder entfernen.

Die Erkennung berücksichtigt dokumentierte Änderungen. Tatsächliche Umbauten,
die nicht in der Anwendung erfasst wurden, kann sie nicht erkennen. Alte
Backup-Archive bleiben importierbar; daraus wiederhergestellte Fotos ohne
Prüfnachweis gelten als ungeprüft. Das neue ZIP-Format sichert alle Fotoversionen,
Aufnahme-/Upload-Zeitpunkte, Prüfnachweise und Rack-Änderungen.

---

## 9. Globale Suche

Das Suchfeld in der Kopfzeile (oder die Seite **Suche**, erreichbar über
`/search?q=…` und den QR-Scan) findet objektübergreifend:

- Netzwerkknoten (Hostname, IP, Seriennummer), Ports (Name, Beschreibung)
- VLAN-IDs/-Namen, Subnetze
- Standorte: Gebäude, Etagen, Räume
- Racks und Rack-Geräte, Patchfelder, Datendosen
- Geräte (Name, IP, MAC, Seriennummer) und IP-Reservierungen

Beispiele: `D-214-02`, `10.10.120.42`, `VLAN 120`, `USV`. Jeder Treffer zeigt
seinen Typ und Pfad (Standort › Raum) und führt direkt zur Detailseite;
Datendosen-Treffer nennen den verbundenen Switch-Port.

---

## 10. QR-Etiketten

Für **Netzwerkknoten, Datendosen, Geräte, Racks und einzelne
Patchfeld-Ports** lassen sich **QR-Etiketten** erzeugen:

- In der jeweiligen Liste auf **„Etiketten drucken"** klicken (erzeugt
  Etiketten für alle angezeigten Objekte, einzelne lassen sich abwählen) oder
  beim einzelnen Objekt auf das **QR-Symbol** (einzelnes Etikett).
- Im Druckdialog erscheint die Etikettenvorschau zum Drucken.
- Jeder QR-Code enthält einen **Deep-Link**: Wird er mit dem Smartphone
  gescannt, öffnet sich direkt die Detailseite des Objekts – ideal für die
  Arbeit am Schrank oder an der Datendose. Der Bereich **QR-Scan** liest
  Etiketten mit der Gerätekamera; fremde Inhalte landen in der Suche.

---

## 11. Patchplanung

> **Optionales Werkzeug** – nur sichtbar, wenn es für den aktiven Mandanten
> aktiviert ist (Einstellung pro Mandant).

Die **Patchplanung** dient dazu, Verkabelungsänderungen geordnet vorzubereiten,
statt sie sofort am Live-Bestand vorzunehmen. Ein Patchplan durchläuft drei
Status:

1. **Entwurf** – Positionen (**Verbinden**/**Trennen** zwischen Switch-Port und
   Patchfeld-Port) werden gesammelt (Techniker/Administrator).
2. **Genehmigt** – ein Administrator gibt den Plan frei (kann wieder geöffnet
   werden).
3. **Umgesetzt** – **„Umsetzen"** schreibt alle Positionen in einem Schritt in
   den Bestand; bei Konflikten wird nichts geändert und die betroffenen
   Positionen werden markiert.

Positionen entstehen auf zwei Wegen:

- Auf der Plan-Detailseite über das Formular (Dropdowns zeigen die aktuelle
  Belegung; für „Verbinden" sind nur freie Ports wählbar, bereits geplante
  Trennungen geben Ports frei).
- Direkt aus dem **Port-Drawer** eines Netzwerkknotens mit **„In Patchplan
  aufnehmen"** (Plan im Status Entwurf wählen, Aktion Verbinden/Trennen).

**„Plan prüfen"** meldet Konflikte je Position vorab. **„Arbeitsliste
drucken"** erzeugt eine Druckansicht mit Kopf, Positionen (inkl. Datendose und
Raum) und Unterschriftszeile.

**„Erledigt"-Häkchen**: In einem **genehmigten** Plan haken Techniker und
Administratoren die Positionen ab. Die Häkchen liegen auf dem Server – alle
Beteiligten sehen denselben Stand, auch auf dem Smartphone am Schrank, samt
**Name und Zeitpunkt**. „Zurück zu Entwurf" setzt alle Häkchen zurück; nach
„Umsetzen" bleiben sie als Nachweis stehen.

---

## 12. Export & Dokumentation

Listen lassen sich als Dokument exportieren – in den Formaten **CSV, Excel und
PDF**:

- **Schrankdokumentation (PDF)** – auf der Detailseite eines Netzwerkknotens, bei schmalem Fenster im ⋮-Menü. Druckfertige A4-Querformatseiten mit Standort, Schrank/HE, Switch, Erstellungszeit und Seitenzahlen. Pro Port werden Patchfeld-Port, Datendose, Zielraum, Endgeräte/Gegenstelle, VLANs und dokumentierte Belegung ausgegeben. Auch Patchfeld-Strecken, direkte Geräte und Uplinks werden berücksichtigt. Lange Angaben werden umgebrochen und bei Bedarf auf Folgeseiten fortgesetzt; Kopf und Spaltenüberschriften wiederholen sich. „Prüfen“ markiert fehlende oder widersprüchliche Zuordnungen. Die PDF bildet gespeicherte Dokumentation ab, keinen Live-Linkstatus. Ungespeicherte Tabellenänderungen zuerst speichern oder verwerfen. Nach Änderungen neu ausdrucken.
- **Portliste** – alle Ports eines Netzwerkknotens (Detailseite → „Portliste
  exportieren").
- **Verbindungsliste** – die dokumentierten Verbindungsketten, vom Dashboard
  aus optional nach Standort/Etage eingegrenzt.
- **Druckansichten** – Port-Raster, Patchfeld, Rack-Belegung und die
  Arbeitsliste eines Patchplans lassen sich direkt über „Drucken" ausgeben
  (Bedienelemente werden ausgeblendet).

Damit entstehen weitergebbare Dokumentationen für Audits, Übergaben oder die
Ablage.

---

## 13. Zeitgesteuerter Topologie-Scan

Der Topologie-Scan liest LLDP- und CDP-Nachbarschaften über die vorhandenen
SNMP-Zugangsdaten. Die Spalte **Erkennung** zeigt `LLDP`, `CDP` oder
`LLDP + CDP`; eindeutig identische Meldungen werden zusammengefasst.
CDP verwendet die Cisco-CDP-MIB. Nicht vorhandene Tabellen liefern keine
zusätzlichen Nachbarn. Die Geräte-Konfiguration wird nicht verändert.

Erkannte Uplinks zuerst prüfen und mit **Übernehmen** bestätigen. Bei teilweise
fehlgeschlagenen Abfragen bleiben erkannte Nachbarn sichtbar; eine Warnung
erläutert die fehlende Abdeckung. Für das betreffende Netzwerkgerät werden
dann keine fehlenden Uplinks abgeleitet. Dasselbe gilt bei nicht eindeutig
zugeordneten lokalen Ports. Cisco-Kurz- und Langnamen wie `Gi1/0/1` und
`GigabitEthernet1/0/1` werden für den Abgleich gleich behandelt; mehrere mögliche
Treffer erfordern eine manuelle Auswahl.

Der Abgleich zwischen dokumentierter und tatsächlicher Verkabelung lässt sich
automatisch laufen lassen, statt ihn von Hand anzustoßen.

- **Einschalten** unter **Einstellungen → SNMP** (nur Administrator): Schalter
  **„Zeitgesteuerten Scan aktivieren"**, dazu das **Intervall in Stunden**
  (1 bis 168, also bis zu einer Woche). Standardmäßig ist die Funktion **aus**.
- Der Zeitpunkt des letzten automatischen Laufs steht daneben.
- Die Läufe brauchen hinterlegte SNMP-Zugangsdaten – ohne sie findet der Scan
  nichts.

**Wo Abweichungen auftauchen:** Meldet ein Lauf Unterschiede zwischen Soll und
Ist, erscheint ein Hinweis **„Topologie weicht ab"** in der
[Konsistenzprüfung](#4-dashboard--konsistenzprüfung); ein Klick führt direkt in
die Soll/Ist-Ansicht der Topologie. Jeder automatische Lauf wird zusätzlich im
**Audit-Log** festgehalten.

Es werden bewusst **keine E-Mails** verschickt: Die Anwendung kennt keinen
Mailversand, und ein Hinweis, der unbemerkt im Spam landet, wäre schlechter als
einer, der beim nächsten Öffnen sichtbar ist.

---

## 14. Einstellungen

Über **Einstellungen** (Zahnrad in der Kopfzeile) stehen je nach Rolle
folgende Reiter bereit. Der aktive Reiter steht in der Adresse (`?tab=…`) und
lässt sich so direkt verlinken:

- **Mein Konto** – Name, E-Mail und **Passwort ändern**, eigenen
  **Standard-Mandanten** festlegen, DSGVO-Selbstauskunft („Meine Daten"); für
  alle Rollen.
- **Benutzer** *(nur Administrator)* – Benutzer anlegen/bearbeiten/löschen/
  anonymisieren, Rolle vergeben und steuern, auf welche Mandanten ein Benutzer
  zugreifen darf. Administratoren haben Zugriff auf alle Mandanten; der
  **letzte Administrator** ist geschützt.
- **Mandanten** *(nur Administrator)* – Mandanten verwalten und u. a. die
  **Patchplanung pro Mandant** aktivieren/deaktivieren.
- **SNMP** *(nur Administrator)* – SNMP-Standardzugangsdaten des Mandanten
  (v2c/v3), die Netzwerkknoten erben können. Dort lässt sich außerdem der
  **zeitgesteuerte Topologie-Scan** einschalten (siehe unten).
- **Sicherung** *(nur Administrator)* – Mandanten-Export als **ZIP-Datei**
  (Daten und Rack-Fotos) und geführter Import: erst **Vorschau mit
  Strukturprüfung** (Zähler je Objekttyp, Befundliste, Anzahl der Fotos), dann
  Import als **neuer Mandant**. Ältere Sicherungen im reinen JSON-Format
  lassen sich unverändert weiter einspielen. Nicht enthalten: Benutzer und
  Audit-Log (siehe [BACKUP.md](BACKUP.md)).
- **Audit** *(nur Administrator)* – Aufbewahrungsdauer des Audit-Logs.
- **Betrieb** *(nur Administrator)* – Systemzustand und Betriebsmetriken.
- **Updates** *(nur Administrator, falls nv-updater eingerichtet ist)* – neue
  Releases prüfen und nach erneuter Passwortbestätigung installieren. Ein
  verfügbares Update wird zusätzlich in der Kopfzeile angezeigt.

> Neue Passwörter müssen mindestens 12 Zeichen lang sein und dürfen kein
> gängiges oder triviales Passwort enthalten.

---

## 15. Tipps & häufige Fragen

**Ich sehe keine „Neu"-/„Löschen"-Schaltflächen.**
Deine Rolle reicht dafür nicht aus (siehe [Rollen](#2-rollen--berechtigungen)).
Ein Administrator kann die Rolle anpassen.

**Eine Liste ist leer, obwohl Daten existieren.**
Vermutlich ist der falsche **Mandant** aktiv oder ein **Standortfilter**
gesetzt. Mandant über den Umschalter in der Kopfzeile wechseln bzw. Filter
zurücksetzen („Filter aufheben" in der leeren Liste).

**Der Menüpunkt „Patchplanung" fehlt.**
Er ist für den aktuellen Mandanten nicht aktiviert. Ein Administrator kann das
in den Einstellungen unter „Mandanten" ändern.

**Ein Port wird als „Aktiv" angezeigt, obwohl nichts angeschlossen ist.**
Die Konsistenzprüfung listet solche Fälle auf – dort nachsehen und die
Verkabelung im Port-Drawer korrigieren.

**Ich kann kein Patchfeld/Endgerät am Port verbinden.**
Ein Port hat nur eine Gegenstelle: erst das vorhandene Endgerät, das Patchfeld
oder den Uplink trennen (der Hinweis im Drawer nennt den Grund).

**Ein Objekt wurde nicht gefunden (404).**
Die Seite bietet „Zurück zur Liste"; das Objekt wurde gelöscht oder gehört zu
einem anderen Mandanten.

**Dark Mode aktivieren.**
Über das Theme-Symbol in der Kopfzeile umschalten; ohne eigene Wahl folgt die
Anwendung der Systemeinstellung. Die Wahl bleibt erhalten.

**Wo finde ich die zuletzt bearbeiteten Objekte?**
Auf dem Dashboard unter „Zuletzt geöffnet" (pro Mandant, die letzten fünf).

---

## 16. Tastaturbedienung

- **Enter** sendet jeden Dialog (in mehrzeiligen Feldern erzeugt Enter eine
  neue Zeile).
- **Esc** schließt Dialoge und den Port-Drawer.
- **Port-Drawer**: Pfeiltasten **←/→** wechseln zum vorherigen/nächsten Port;
  die Pfeil-Schaltflächen im Kopf tun dasselbe.
- **Port-Raster**: Ports sind fokussierbar (Tab), **Enter/Leertaste** öffnet
  den Port; **Shift+Klick** wählt einen Bereich, **Strg/Cmd+Klick** einzelne
  Ports zur Mehrfachauswahl.
- **Rack-Editor**: Einbau fokussieren, **Leertaste** hebt an, **↑/↓**
  verschiebt um eine HE, **Leertaste** legt ab, **Esc** bricht ab.
- **Gruppierte Listen**: Gruppenzeilen sind Schaltflächen (Enter klappt auf/zu).
- Geöffnete Dialoge starten mit dem Fokus im ersten Feld;
  Bestätigungsdialoge starten auf „Abbrechen".

---

## 17. Begriffe (Glossar)

| Begriff                   | Bedeutung                                                                                   |
| ------------------------- | ------------------------------------------------------------------------------------------- |
| **Netzwerkknoten**        | Sammelbegriff in Navigation und Listen für Switch und SD-RED.                              |
| **Switch / SD-RED**       | Die beiden Arten von Netzwerkknoten; in Detailansichten und Ketten heißt es „Switch-Port". |
| **Port / Switch-Port**    | Anschluss eines Netzwerkknotens; Status Frei, Gepatcht ohne Endgerät, Aktiv oder Trunk/Uplink. |
| **Patchfeld**             | Rangierfeld im Rack; seine **Patchfeld-Ports** verbinden Switch-Ports mit Datendosen.       |
| **Strecke**               | Glasfaser-Verbindung zwischen zwei Patchfeld-Ports (statt einer Datendose).                |
| **Datendose**             | Anschluss im Raum mit einer **Bezeichnung** (z. B. `D-214-02`); Kurzform „Dosen" nur in Zählern. |
| **Endgerät / Gerät**      | PC, Telefon, Drucker, AP … – in Navigation und Listen „Geräte", in Ketten „Endgerät".      |
| **Rack-Gerät**            | Sonstiger Einbau im Rack (Firewall, USV, Server) mit Kategorie und Farbe; kein Endgerät.   |
| **Uplink**                | Direkte Verbindung zweier Netzwerkknoten (Port ↔ Port), auch per SNMP/LLDP erkannt.        |
| **Verbinden / Trennen**   | Verben für Patchfeld, Datendose, Strecke und Uplink.                                        |
| **Anschließen / Trennen** | Verben für Endgeräte am Port bzw. an der Datendose.                                        |
| **Etage**                 | Ebene eines Gebäudes; das Zahlenfeld **Ebene (Zahl)** dient nur der Sortierung.            |
| **Position (HE)**         | Unterste Höheneinheit eines Einbaus im Rack; **Höhe (HE)** ist seine Bauhöhe, **Höheneinheiten** die Gesamthöhe des Racks. |
| **Beschreibung**          | Freitextfeld an fast allen Objekten (früher teils „Bemerkung").                            |
| **Verbindungsliste**      | Export aller dokumentierten Verbindungsketten (Dashboard).                                  |
| **Patchplan**             | Geplante Verbinden-/Trennen-Positionen mit den Status Entwurf → Genehmigt → Umgesetzt.      |
| **Konsistenzprüfung**     | Automatische Hinweise auf Dokumentationslücken (Betrieb).                                   |
| **Rollen**                | Leser (lesen), Techniker (anlegen/bearbeiten), Administrator (alles inkl. Löschen/Verwaltung). |

---

## 18. Neue Arbeitsabläufe und Sicherheit

### Geräte umziehen und ersetzen

Im Gerätedetail öffnet **Gerät umziehen** einen geführten Ablauf. Quelle,
Zielraum, Anschluss und IP werden vor dem Speichern zusammengefasst. Ein an
eine Datendose angeschlossenes Gerät gehört zum Raum dieser Dose. Für einen
anderen Zielraum eine passende Dose wählen oder die bisherige Verbindung
ausdrücklich trennen. Die Bestätigung übernimmt den gesamten Vorgang zusammen.

**Gerät ersetzen** wählt ein freies vorhandenes Ersatzgerät oder legt ein neues
an. Der Dialog zeigt die Auswirkungen auf beide Geräte und bietet die
bewusste Übernahme der IP-Adresse an. Anschluss, Raum, Lebenszyklus und
Nachfolgebeziehung werden gemeinsam geändert. Bei einem Konflikt bleibt der
Ausgangszustand erhalten.

Hat eine andere Person ein Gerät oder einen Port zwischenzeitlich geändert,
erscheint ein Konflikthinweis. Im Geräte- und Portformular den aktuellen Stand
mit dem eigenen Entwurf vergleichen. Erst danach eigene geänderte Felder
übernehmen und erneut speichern; fremde Änderungen bleiben dabei erhalten.

### IP-Reservierungen und Tabellenansichten

Unter **IP-Adressen** kann ein Techniker oder Administrator aus einer
Reservierung direkt ein Gerät anlegen. Gerät und Übernahme der Reservierung
werden in einem Schritt gespeichert. Scheitert die Anlage oder ist die Adresse
inzwischen belegt, bleibt die Reservierung bestehen.

Subnetze, Adressbelegung und Reservierungen besitzen getrennte Ansichten.
**Spalten und Ansicht** verändert den betreffenden Tabellenbereich. Die
Identitätsspalte bleibt sichtbar; Spalten sind auch nach einem Rollenwechsel
stabil zugeordnet. Gespeicherte Ansichten enthalten Filter und Spaltenzustand
je Benutzer und Mandant. Bei gesperrtem Browser-Speicher funktionieren Filter
und Konfiguration weiterhin für die laufende Sitzung.

### Rack, Suchziele und Rückkehr

**Einbau hinzufügen** im Rack bietet Netzwerkknoten/SD-RED, Patchfeld und
Rack-Gerät. Rack und Standort sind vorbelegt; für Netzwerkknoten und Patchfeld
wird eine freie Höheneinheit vorgeschlagen. Bei größerer Bauhöhe die freie
Position im Formular prüfen. Sonstige Rack-Geräte erscheinen zuerst in der
Ablage und werden im Rack positioniert.

Suchtreffer für Gebäude, Etagen, Subnetze, Reservierungen und Rack-Einbauten
öffnen und markieren die konkrete Position. Standortpfade unterscheiden auch
gleichnamige Räume in verschiedenen Gebäuden. **Zurück zum Arbeitsablauf**
führt zur vorherigen Liste oder Begehung; Filter und gespeicherte
Scrollposition werden wiederhergestellt.

### Raumbegehung und Dokumentationsprüfung

Im Raum **Begehung starten** wählen, Positionen prüfen und Notizen eintragen.
**Zwischenstand sichern** speichert den Fortschritt lokal und auf dem Server.
Beim Bearbeiten einer Position wird der Zwischenstand vor dem Wechsel
gesichert. Über den Rücksprung die Begehung wieder aufnehmen. Wurde derselbe
Zwischenstand inzwischen von einer anderen Person gespeichert, neu laden und
den Konflikt prüfen.

Eine Prüfbestätigung gilt für den beim Beginn eingefrorenen Sachstand,
einschließlich Standort und dokumentierter Anschlussketten. Ändern sich diese
Daten während der Prüfung, muss der aktuelle Stand erneut geprüft werden.
**Prüfverlauf anzeigen** zeigt frühere Bestätigungen mit Zeitpunkt, Prüfer und
Bemerkung. **Dokumentation prüfen** bündelt ungeprüfte Objekte, Änderungen seit
der Prüfung und veraltete PDF-Exporte.

Bei vielen Prüfungen zeigt die Detailseite die 100 neuesten Ereignisse mit
einem Begrenzungshinweis. Die vollständige Historie bleibt in der Datenbank
bis zur Löschung des Mandanten erhalten und ist im Mandanten-Backup enthalten.

### Offline arbeiten

Vor Ort ohne Empfang kann eine Raumseite über **Für Offline-Begehung
vorbereiten** als lokale Kopie gespeichert werden. Das benötigt HTTPS oder
localhost und den produktiven Web-Build. Die Kopie gilt höchstens 24 Stunden
und enthält Raumdaten; auf gemeinsam benutzten Geräten entsprechend bewusst
verwenden. Die Offline-Ansicht bleibt ohne Anmeldung lesbar und ermöglicht
lokale Positionsnotizen. Sie bestätigt keine serverseitige Prüfung.

Nach der Rückkehr ins Netz die Notizen ausdrücklich übernehmen. Die Anwendung
prüft den eingefrorenen Sachstand und den serverseitigen Zwischenstand und
meldet Konflikte. Eine endgültige Prüfbestätigung erfolgt erst online. Beim
Abmelden werden vorbereitete Kopien auf diesem Gerät entfernt.

### Patchplanung, Hinweise und Verlauf

Patchplanpositionen markieren die physische Arbeit. **Umsetzen** übernimmt die
dokumentierten Verbindungen nach erneuter Belegungs- und Versionsprüfung.
Bei offenen Positionen ist eine ausdrückliche Abschlussbegründung erforderlich.
Der gespeicherte Abschluss ist später sichtbar; regelmäßige Aktualisierung
zeigt Änderungen anderer Bearbeiter.

Die Konsistenzliste lässt sich nach Hinweisart, Schweregrad, Standort,
Zuständigkeit und Fälligkeit filtern. Hinweise einer berechtigten Person
zuweisen oder mit Begründung bis zu einem Termin zurückstellen. **Erneut
prüfen** aktualisiert die Liste. Ein leeres Ergebnis bedeutet, dass die
ausgeführten Regeln keine Hinweise ergeben haben.

Das Glockensymbol bündelt Hinweise zu Abweichungen, veralteten Prüfständen,
Scans und fehlgeschlagenen Sicherungen. Die angezeigten Kategorien sind pro
Benutzer einstellbar. **Änderungen** durchsucht die Historie serverseitig und
lädt ältere Einträge nach; Feldänderungen sind lesbar gegenübergestellt und
Rohdaten zusätzlich verfügbar.

### Anhänge, Kabeldaten, Export und Sicherung

An Detailobjekten können berechtigte Bearbeiter Anhänge bis 2 MB hinterlegen:
PDF, PNG, JPEG, WebP oder Text. Kabel-/Streckenmetadaten enthalten Kabel-ID,
Typ, Länge, Farbe und Messdatum. Wird die zugehörige Verbindung geändert,
fordert die Anwendung zur Überprüfung der Metadaten auf.

**Exportauswahl** bietet je Seite das Objekt, eine vorhandene Auswahl, die
Filteransicht, einen Standort oder den Mandanten und die Formate PDF, CSV oder
Excel. Die Schrank-PDF mit vollständigen Anschlussketten bleibt separat
verfügbar. QR-Etiketten verwenden die administrativ konfigurierte
`PUBLIC_LABEL_URL`; der Objektlink prüft Zugriff und erforderlichen
Mandantenwechsel nach der Anmeldung.

Das Mandanten-Backup enthält zusätzlich Prüfstände und Prüfverlauf,
Begehungszwischenstände, gespeicherte Ansichten, Anhänge, Kabeldaten,
Abgleichquellen und Hinweiszuständigkeiten. Der Import erzeugt neue IDs und
ordnet Beziehungen sowie Filter neu zu. Vorschau und Ergebnis unterscheiden
enthaltene, importierte und übersprungene Einträge. Benutzerkonten,
Anmeldegeheimnisse und globale Betriebsdaten gehören in die separate
Systemsicherung. Details und der Weg für Sicherungen über 64 MB stehen in
[BACKUP.md](BACKUP.md).

### MFA, Unternehmenslogin und externe Quellen

Unter **Einstellungen → Mein Konto** kann MFA mit Authenticator aktiviert
werden. Das aktuelle Passwort eingeben, QR-Code einlesen, Einmalcode bestätigen
und die Wiederherstellungscodes sicher aufbewahren. Die Codes werden nur einmal
ausgegeben und können jeweils nur einmal zur Anmeldung verwendet werden.

Ein Unternehmenslogin erscheint bei konfiguriertem OpenID-Connect-Anbieter.
Administratoren ordnen vorhandene Konten ausdrücklich einer Anbieter-Identität
zu; Rollen und Mandanten bleiben hier verwaltet. **Einstellungen →
Integrationen** definiert außerdem Monitoring-, DHCP- oder DNS-Abgleichquellen
und deren Feldhoheit. JSON-Abgleiche zunächst prüfen, dann bewusst übernehmen.
Die Einrichtung eines konkreten Anbieters ist in
[INTEGRATIONEN.md](docs/INTEGRATIONEN.md) beschrieben.

### Gerätetypen, USV, KVM und weitere Infrastruktur (ab 1.60.0)

Administratoren stellen unter **Einstellungen → Gerätetypen** eigene Vorlagen
aus der Feldsammlung zusammen. **Infrastruktur & Inventar** vereint bestehende
Netzwerkknoten, Rack-Geräte und Endgeräte ohne doppelte Inventareinträge.
Geräte nach Vorlage lassen sich auch aus dem Rack-Kontext anlegen.

25 Standardvorlagen decken Netzwerk, Telefonie, Stromversorgung, KVM,
serielle Konsole, Server, Speicher und Sensoren ab. Anschlüsse dokumentieren
zum Beispiel USV → PDU → Server oder KVM → Computer. Messwerte tragen Quelle
und Zeitpunkt; neue automatische USV-/Sensorabfragen sind nicht enthalten.
Feldkonfiguration, Einbauarten, Typwechsel, Umwandlung und Sicherung erklärt
die [Anleitung zu Gerätetypen und Vorlagen](docs/GERAETETYPEN-UND-VORLAGEN.md).
