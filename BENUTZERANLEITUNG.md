# Benutzeranleitung

Diese Anleitung erklärt die tägliche Arbeit mit der **Netzwerkverwaltung** aus
Anwendersicht. Sie setzt voraus, dass die Anwendung bereits läuft (siehe
[INSTALL.md](INSTALL.md); für eine Produktivinstallation siehe
[Docker & Portainer](docs/INSTALLATION-DOCKER-PORTAINER.md)).

## Inhalt

- [1. Anmeldung & Oberfläche](#1-anmeldung--oberfläche)
- [2. Rollen & Berechtigungen](#2-rollen--berechtigungen)
- [3. Mandanten wechseln](#3-mandanten-wechseln)
- [4. Dashboard & Konsistenzprüfung](#4-dashboard--konsistenzprüfung)
- [5. Stammdaten pflegen](#5-stammdaten-pflegen)
- [6. Die Verbindungskette](#6-die-verbindungskette)
- [7. Switch- & Portverwaltung](#7-switch--portverwaltung)
- [8. Rack-Editor](#8-rack-editor)
- [9. Globale Suche](#9-globale-suche)
- [10. QR-Etiketten](#10-qr-etiketten)
- [11. Patchplanung](#11-patchplanung)
- [12. Export & Dokumentation](#12-export--dokumentation)
- [13. Einstellungen](#13-einstellungen)
- [14. Tipps & häufige Fragen](#14-tipps--häufige-fragen)

---

## 1. Anmeldung & Oberfläche

Die Anwendung wird im Browser unter `http://localhost:5173` (bzw. der von der
IT bereitgestellten Adresse) geöffnet. Nach dem Login mit E-Mail und Passwort
erscheint die Hauptoberfläche:

- **Linke Navigationsleiste** – Zugriff auf alle Bereiche (Dashboard,
  Standorte, Switches, Racks, Patchfelder, VLANs, Datendosen, Geräte, Suche).
- **Kopfzeile** – globale Suche, Mandanten-Umschalter, Dark/Light-Mode,
  angemeldeter Benutzer und Abmelden.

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

| Rolle          | Lesen | Anlegen/Bearbeiten | Löschen | Benutzer-/Mandantenverwaltung |
| -------------- | :---: | :----------------: | :-----: | :---------------------------: |
| **READER**     |  ✅   |        –           |    –    |              –                |
| **TECHNICIAN** |  ✅   |        ✅          |    –    |              –                |
| **ADMIN**      |  ✅   |        ✅          |   ✅    |             ✅                |

Fehlt eine Schaltfläche (z. B. „Neu" oder „Löschen"), reicht die eigene Rolle
dafür nicht aus.

---

## 3. Mandanten wechseln

Die Anwendung ist **mandantenfähig**: Daten verschiedener Organisationen oder
Standorte bleiben strikt getrennt. Über den **Mandanten-Umschalter** in der
Kopfzeile wechselt man den aktiven Mandanten – alle Listen und Auswertungen
beziehen sich danach auf diesen Mandanten.

Ein **Standard-Mandant** kann pro Benutzer in den Einstellungen hinterlegt
werden; er ist nach dem Login automatisch aktiv.

---

## 4. Dashboard & Konsistenzprüfung

Das **Dashboard** (Startseite) zeigt Kennzahlen auf einen Blick: Anzahl
Switches, Ports, belegte/freie Ports, Geräte, VLANs usw.

Darunter steht die **Konsistenzprüfung**: Sie deckt typische
Dokumentationsfehler automatisch auf, z. B.

- Ports, die als „belegt" markiert sind, aber kein Kabel/Gerät führen,
- Datendosen ohne Patchverbindung,
- Geräte ohne Anschluss.

So lässt sich die Datenqualität laufend kontrollieren.

---

## 5. Stammdaten pflegen

Stammdaten werden in den jeweiligen Bereichen über die linke Navigation
verwaltet. Das Bedienmuster ist überall gleich:

1. Bereich öffnen (z. B. **Switches**).
2. **„Neu …"** anlegen oder bei einem Eintrag auf das **Stift-Symbol**
   (Bearbeiten) bzw. **Papierkorb-Symbol** (Löschen) klicken.
3. Im Dialog die Felder ausfüllen und speichern.

Empfohlene Reihenfolge beim Erstaufbau, weil die Objekte aufeinander aufbauen:

```
Standort → Gebäude → Etage → Raum
        → Rack → Switch (mit Ports)
        → Patchfeld → Datendose
        → VLAN → Gerät
```

| Bereich        | Inhalt                                                       |
| -------------- | ------------------------------------------------------------ |
| **Standorte**  | Standort-Hierarchie (Site → Gebäude → Etage → Raum)          |
| **Switches**   | Netzwerk-Switches inkl. Ports                                |
| **Racks**      | Server-/Netzwerkschränke mit Höheneinheiten                  |
| **Patchfelder**| Patchpanels mit ihren Ports                                  |
| **VLANs**      | VLAN-Definitionen (ID, Name, Zweck)                          |
| **Datendosen** | Anschlussdosen in Räumen                                     |
| **Geräte**     | Endgeräte (PC, Telefon, AP, Drucker …)                       |

---

## 6. Die Verbindungskette

Kernidee der Anwendung ist die durchgängige Dokumentation der physischen
Verkabelung:

```
Switch-Port → Patchfeld → Datendose → Endgerät
```

Diese Kette ist **in beide Richtungen anklickbar**: Vom Switch-Port aus
gelangt man bis zum Endgerät – und vom Gerät aus zurück bis zum Switch-Port.
So ist in wenigen Klicks nachvollziehbar, woran ein Gerät hängt und welcher
Port es versorgt.

Geräte können entweder **über die Patchkette** (Dose → Patchfeld → Port) oder
**direkt** an einem Switch-Port angeschlossen werden. Der **Port-Status**
(frei/belegt) wird daraus automatisch abgeleitet.

---

## 7. Switch- & Portverwaltung

Im Bereich **Switches** eine Karte anklicken, um die **grafische
Switchansicht** zu öffnen:

- Ports sind **farbcodiert** (z. B. belegt/frei) und zeigen beim Überfahren
  Details (VLAN, angeschlossenes Gerät, Verbindungskette).
- Ein Klick auf einen Port öffnet dessen Details und die zugehörige
  Verbindungskette.
- TECHNICIAN/ADMIN können **VLAN-Zuordnung und Status** eines Ports ändern;
  jede Änderung wird im **Auditlog** protokolliert.

> Beispiel zum Ausprobieren (Seed-Daten): **Switches → SW-OG2-01** öffnen,
> **Port 24** anklicken und die Kette bis zum „Telefon Empfang" verfolgen.

---

## 8. Rack-Editor

Im Bereich **Racks** ein Rack öffnen, um den **grafischen Rack-Editor** zu
nutzen:

- Geräte/Switches werden **per Drag & Drop** auf Höheneinheiten platziert.
- Die Belegung der Höheneinheiten (HE) wird maßstäblich dargestellt.

So entsteht eine realitätsnahe Schrankdokumentation.

---

## 9. Globale Suche

Das Suchfeld in der Kopfzeile (oder der Bereich **Suche**) findet
objektübergreifend:

- Switch-Hostnamen, Ports
- VLAN-IDs/-Namen
- Räume, Datendosen
- IP-Adressen, MAC-Adressen, Seriennummern

Beispiele: `D-214-02`, `10.10.120.42`, `VLAN 120`. Ein Treffer führt direkt
zur Detailseite des Objekts.

---

## 10. QR-Etiketten

Für **Switches, Datendosen, Geräte und Racks** lassen sich **QR-Etiketten**
erzeugen:

- In der jeweiligen Liste auf **„Etiketten drucken"** klicken (erzeugt
  Etiketten für alle angezeigten Objekte) oder beim einzelnen Objekt auf das
  **QR-Symbol** (einzelnes Etikett).
- Im Druckdialog erscheint die Etikettenvorschau zum Drucken.
- Jeder QR-Code enthält einen **Deep-Link**: Wird er mit dem Smartphone
  gescannt, öffnet sich direkt die Detailseite des Objekts – ideal für die
  Arbeit am Schrank oder an der Dose.

---

## 11. Patchplanung

> **Optionales Werkzeug** – nur sichtbar, wenn es für den aktiven Mandanten
> aktiviert ist (Einstellung pro Mandant).

Die **Patchplanung** dient dazu, Verkabelungsänderungen geordnet vorzubereiten,
statt sie sofort am Live-Bestand vorzunehmen. Ein Patchplan durchläuft drei
Status:

1. **Entwurf** – geplante Patchschritte werden gesammelt und bearbeitet
   (TECHNICIAN/ADMIN).
2. **Genehmigt** – ein ADMIN gibt den Plan frei (kann auch wieder geöffnet
   werden).
3. **Umgesetzt** – nach Ausführung wird der Plan als umgesetzt markiert; die
   Änderungen werden in den Bestand übernommen.

So bleibt jede geplante Änderung nachvollziehbar, bevor sie wirksam wird.

---

## 12. Export & Dokumentation

Listen lassen sich als Dokument exportieren – in den Formaten **CSV, Excel und
PDF**:

- **Portliste** – Übersicht aller Ports (auch je Switch).
- **Patchplan / Verbindungsliste** – die dokumentierten Verbindungsketten.

Damit entstehen weitergebbare Dokumentationen für Audits, Übergaben oder die
Ablage.

---

## 13. Einstellungen

Über **Einstellungen** (Benutzermenü) stehen je nach Rolle drei Bereiche
bereit:

- **Mein Konto** – Name, E-Mail und **Passwort ändern** sowie den eigenen
  **Standard-Mandanten** festlegen (für alle Rollen).
- **Benutzer** *(nur ADMIN)* – Benutzer anlegen/bearbeiten/löschen, Rolle
  vergeben und steuern, auf welche Mandanten ein Benutzer zugreifen darf.
  (Administratoren haben Zugriff auf alle Mandanten.)
- **Mandanten** *(nur ADMIN)* – Mandanten verwalten und u. a. die
  **Patchplanung pro Mandant** aktivieren/deaktivieren.
- **Updates** *(nur ADMIN, falls nv-updater eingerichtet ist)* – neue Releases
  prüfen und nach erneuter Passwortbestätigung installieren. Ein verfügbares
  Update wird zusätzlich in der Kopfzeile angezeigt.

Die Versionsnummer unten links ist anklickbar. Sie öffnet im Hauptfenster die
Änderungshistorie mit Neuerungen, Korrekturen und Sicherheitshinweisen aller
dokumentierten Versionen.

> Neue Passwörter müssen mindestens 12 Zeichen lang sein und dürfen kein
> gängiges oder triviales Passwort enthalten.

---

## 14. Tipps & häufige Fragen

**Ich sehe keine „Neu"-/„Löschen"-Schaltflächen.**
Deine Rolle reicht dafür nicht aus (siehe [Rollen](#2-rollen--berechtigungen)).
Ein ADMIN kann die Rolle anpassen.

**Eine Liste ist leer, obwohl Daten existieren.**
Vermutlich ist der falsche **Mandant** aktiv. Über den Umschalter in der
Kopfzeile wechseln.

**Der Menüpunkt „Patchplanung" fehlt.**
Er ist für den aktuellen Mandanten nicht aktiviert. Ein ADMIN kann das in den
Einstellungen unter „Mandanten" ändern.

**Ein Port wird als „belegt" angezeigt, obwohl nichts angeschlossen ist.**
Die Konsistenzprüfung auf dem Dashboard listet solche Fälle auf – dort
nachsehen und die Verkabelung/den Status korrigieren.

**Dark Mode aktivieren.**
Über das Theme-Symbol in der Kopfzeile umschalten; die Wahl bleibt erhalten.
