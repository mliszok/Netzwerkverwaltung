# Entscheidungsvorlage 2026-09-21 (Stand v1.46.0)

Bewertung der zehn Punkte, die nach der Umsetzung der Vollanalyse
([`docs/ANALYSE-2026-09-17.md`](ANALYSE-2026-09-17.md)) im Backlog offen geblieben sind.
Read-only erstellt, es wurde nichts geändert. Aufwand: **S** < 1 Tag, **M** 1–3 Tage, **L** > 3 Tage.

## Empfehlung auf einen Blick

| # | Punkt | Aufwand | Backend | Migration | Breaking | Empfehlung |
|---|---|---|---|---|---|---|
| 1 | Sammelbearbeitung VLANs (Oberfläche) | S | nein | nein | nein | **umsetzen** |
| 2 | Tabellenmodus Portliste | M | ja | nein | nein | **umsetzen, mit neuem Endpunkt** |
| 3 | Patchplan-Häkchen serverseitig | M | ja | ja | nein | **nur wenn zu zweit gepatcht wird** |
| 4 | Deep-Link Patchfeld-Port | S | nein | nein | nein | **umsetzen** |
| 5 | Rack-Fotos im Mandanten-Backup | L | ja | nein | nein | **lassen wie es ist** |
| 6 | Eindeutige Etagen- und Raumnamen | S–M | ja | ja | nein | **umsetzen** |
| 7 | Cursor-Pagination | L | ja | nein | **ja** | **nicht umsetzen** |
| 8 | Volltextsuche mit Trigramm-Index | M | ja | ja | nein | **nicht umsetzen** |
| 9 | Zwischenspeicher im Mandanten-Guard | S | ja | nein | nein | **nicht umsetzen** |
| 10 | Nest-Standardlayout der Module | L | ja | nein | nein | **nur vier Module, nebenbei** |

Dazu kommen fünf Funde aus der Untersuchung, die **nicht** auf der Liste standen und mehr bringen
als die Punkte 7 bis 9 zusammen. Sie stehen am Ende unter „Zusätzliche Funde".

---

## 1. Sammelbearbeitung für VLANs in der Oberfläche

**Ist-Zustand.** Der Endpunkt ist fertig und wird von niemandem benutzt:
`PATCH /vlans/bulk` in [`vlans.module.ts:145-163`](../apps/api/src/vlans/vlans.module.ts) nimmt
`{ ids, data: { color?, description? } }`, prüft den Mandanten, schreibt in einer Transaktion und
legt je VLAN einen Audit-Eintrag an. Im Frontend gibt es keinen einzigen Aufruf; die VLAN-Liste
hat keine Auswahlspalte.

**Was gebraucht wird.** Nur eine Datei, [`pages/Vlans.tsx`](../apps/web/src/pages/Vlans.tsx),
optional ein kleiner Dialog daneben. Das Muster steht fertig in `Devices.tsx` (Auswahlspalte,
Auswahlleiste, Sammeldialog) und in `components/switch/BulkPortDialog.tsx` (Feld unverändert
lassen). Kein Backend, keine Migration.

**Sinnvolle Felder sind nur Farbe und Beschreibung.** Die VLAN-Nummer ist je Mandant eindeutig und
der Name ist die Identität; beides sammelweise zu setzen erzeugt zwangsläufig Dubletten. Der
Endpunkt ist damit genau richtig zugeschnitten.

**Was sich ändert.** Eine Auswahlspalte für Administratoren und Techniker, eine Auswahlleiste, ein
Dialog. Keine API-Änderung, keine neuen Fehlerfälle.

**Fallstrick.** Die VLAN-Farbe steckt eingebettet in anderen Antworten, etwa in den Port-Kacheln
eines Netzwerkknotens. Nach der Sammelaktion müssen neben den VLAN-Schlüsseln auch die
Switch-Detailschlüssel ungültig gemacht werden, sonst bleiben Port-Raster in der alten Farbe.

**Aufwand S.** Bestes Verhältnis der zehn Punkte, weil der teure Teil bereits gebaut ist.

---

## 2. Tabellenmodus „Portliste bearbeiten"

**Ist-Zustand.** Ports lassen sich heute einzeln im Seitenbereich bearbeiten oder sammelweise mit
**einem gemeinsamen Wert** für alle ausgewählten Ports. Was fehlt, ist die Pflege vieler Ports mit
**je eigenen Werten** in einem Durchgang.

**Was gebraucht wird.** Eine neue Tabellenkomponente und ein Umschalter Raster/Tabelle auf der
Detailseite. Dazu die Entscheidung, wie gespeichert wird:

- **Variante A, ohne Backend:** je Zeile ein einzelner Aufruf. Bei 48 Ports sind das 48 Aufrufe,
  Teilfehler hinterlassen einen halb gespeicherten Zustand. Das ist genau das Muster, das die
  Vollanalyse gerade abgeräumt hat.
- **Variante B, empfohlen:** ein neuer Endpunkt, der je Port eigene Werte entgegennimmt, mit
  Probelauf und Konfliktliste. Das Vorbild existiert bereits als Dosen-Zuordnung am Patchfeld.

**Der entscheidende Punkt für Variante B** ist der Namenstausch. Wer Port 1 und 2 vertauscht und
einmal speichert, verletzt die Eindeutigkeit von Portnamen je Knoten. Das lässt sich nur in einer
Transaktion mit Zwischennamen lösen, wie es die bestehende Umbenennen-Funktion bereits tut.

**Was sich ändert.** Ein Umschalter, ein Speichern-Knopf mit Änderungszähler, optional ein
Probelauf. Ein neuer Endpunkt, bestehende bleiben unverändert.

**Weitere Fallstricke.** Rund 300 Eingabefelder wollen sorgfältig gerendert werden, sonst ruckelt
jede Tastatureingabe. Der Entwurfsstand darf nicht von einem Hintergrund-Neuladen überschrieben
werden, und die Umbenennen-Funktion sollte im Tabellenmodus gesperrt sein.

**Aufwand M.** Von allen Punkten der größte Zeitgewinn bei der Erstbefüllung.

---

## 3. Serverseitige „erledigt"-Häkchen im Patchplan

**Ist-Zustand, schlimmer als gedacht.** Die Häkchen liegen im Browser-Speicher unter einem
Schlüssel mit dem Präfix `nv_`. Genau diese Schlüssel werden **bei jeder Anmeldung gelöscht**
(bestätigt in [`usePersistentState.ts`](../apps/web/src/lib/usePersistentState.ts)). Die Häkchen
überleben also nicht einmal ein Abmelden, geschweige denn einen Gerätewechsel. Außerdem darf heute
auch die Rolle „Leser" haken.

**Was gebraucht wird.** Zwei neue Felder an der Patchplan-Position (Zeitpunkt und Benutzer), ein
Endpunkt zum Setzen und Entfernen, dazu der Umbau der Detailseite. Die Migration ist rein additiv,
ohne Datenumzug.

**Zwei Entwurfsfragen, die Sie entscheiden sollten:**

- In welchem Status darf gehakt werden? Vorschlag: nur bei genehmigten Plänen, denn das ist die
  Arbeitsphase.
- Was passiert beim Zurücksetzen eines Plans in den Entwurf? Vorschlag: Häkchen zurücksetzen, weil
  die Positionen danach wieder änderbar sind.

**Was sich ändert.** Häkchen gelten teamweit, mit Name und Zeitpunkt, und überleben Anmeldung und
Gerätewechsel. Die Rolle „Leser" kann dann nicht mehr haken. Die heutigen lokalen Häkchen gehen
verloren, was folgenlos ist, weil sie ohnehin bei der nächsten Anmeldung verschwinden. Das
Mandanten-Backup muss die neuen Felder mitnehmen.

**Aufwand M.** Lohnt sich, wenn zwei Leute gleichzeitig am Rack stehen oder ein Plan über mehrere
Tage läuft. Wer allein mit der gedruckten Arbeitsliste arbeitet, braucht es nicht.

---

## 4. Deep-Link auf einen Patchfeld-Port

**Ist-Zustand.** Beim Netzwerkknoten steht der geöffnete Port in der Adresszeile, beim Patchfeld
nicht. Deshalb zeigen heute acht Stellen auf die Patchfeld-Übersicht statt auf den konkreten Port,
darunter der Patchfeld-Schritt in **allen** Verbindungsketten, die Patchplan-Positionen, das
Verkabelungs-Feld im Port-Bereich und die verlinkte Glasfaser-Strecke.

**Was gebraucht wird.** Die Detailseite auf den Adresszeilen-Parameter umstellen und die acht
Linkstellen nachziehen. Zwei davon liegen in der gemeinsamen Kettenlogik und reparieren damit
Switch-, Dosen-, Geräte- und Patchfeld-Kette auf einen Schlag. Kein Backend, keine Migration.

**Eine Festlegung ist nötig:** Beim Netzwerkknoten bezeichnet der Parameter die Port-Kennung, beim
Patchfeld sollte er die Portnummer bezeichnen, weil die auf dem Etikett steht. Das ist bewusst
uneinheitlich und gehört kommentiert.

**Was sich ändert.** Der Kettenschritt „Patchfeld" öffnet den richtigen Port statt einer Übersicht
mit 24 Kacheln. Browser-Zurück schließt den Bereich, Links sind teilbar. Bestehende Links bleiben
gültig.

**Aufwand S.** Kleinster Punkt der Liste, schließt die letzte Lücke aus Abschnitt 3.4 der Analyse.
Bündelt sich gut mit Punkt 1, weil beides reine Oberflächenarbeit ist.

---

## 5. Rack-Fotos im Mandanten-Backup

**Hier ist die Rechnung eindeutig.** Ein Foto darf 5 MiB groß sein, der JSON-Rumpf der
Schnittstelle nimmt 5 MiB an. In Base64 wächst ein Bild um ein Drittel:

| Größe | als Base64 | passt in das 5-MiB-Limit |
|---|---|---|
| Ein Foto in Maximalgröße | 6,67 MiB | **nein, nicht einmal allein** |
| Ein Foto mit 2 MiB | 2,67 MiB | eines, ohne die übrigen Daten |
| Fotos mit je 500 KiB | 667 KiB | etwa vier neben einem realen Backup |

Das heutige Limit ist also nicht knapp, sondern reicht für **null** Fotos in Maximalgröße.

**Die drei denkbaren Wege und warum keiner überzeugt:**

- **Limit anheben und Base64 ins JSON.** Das Limit gilt global für jede Anfrage, auch für die
  Anmeldung. Eine Anhebung schwächt einen bewusst gesetzten Schutz gegen Überlastung. Machbar nur
  mit einem eigenen Limit für die Backup-Route, und selbst dann bringt der Browser bei großen
  Dateien mehrere Kopien gleichzeitig in den Speicher.
- **Fotos einzeln nachladen.** Funktioniert nicht für den Hauptzweck. Bei einer Wiederherstellung
  existiert das Quellsystem nicht mehr, es gibt nichts zum Nachladen.
- **ZIP-Paket aus JSON und Bilddateien.** Technisch der saubere Weg, weil es am JSON-Limit
  vorbeiläuft und ohne den Base64-Aufschlag auskommt. Kostet aber eine neue Abhängigkeit, eine
  Absicherung gegen präparierte Archive und Aufwand L.

**Empfehlung: so lassen.** Ein Rack-Foto ist Dokumentation, kein Stammdatum. Es hat keine
Verweise, trägt keine Logik und ist reproduzierbar. Die vollständige Datensicherung per
Datenbank-Abzug enthält die Fotos ohnehin. Die Lücke betrifft nur das Umziehen eines Mandanten und
ist an vier Stellen dokumentiert. Falls die Fotos betrieblich doch gefordert werden, dann das
ZIP-Paket und auf keinen Fall die Limit-Anhebung.

---

## 6. Eindeutige Etagen- und Raumnamen

**Die Lücke ist größer als gedacht.** Geprüft wird heute nur in der Mehrfachanlage. Ohne jede
Prüfung laufen: Einzelanlage einer Etage, Einzelanlage eines Raums, Umbenennen, Verschieben in ein
anderes Gebäude oder auf eine andere Etage, und der Backup-Import. Der Weg, den die Mehrfachanlage
absichert, ist also der einzige abgesicherte.

**Folgeschäden gibt es bereits.** Der CSV-Import verweigert die Arbeit bei gleichnamigen Räumen
und fordert den Benutzer auf, eindeutig zu benennen. Die Raum-Auswahlfelder zeigen zwei optisch
identische Einträge. Die Anwendung setzt eindeutige Namen längst voraus, nur die Datenbank erzwingt
sie nicht.

**Was gebraucht wird.** Zwei Eindeutigkeitsregeln im Schema, eine Migration, zwei sprechende
Fehlermeldungen und zwei Ergänzungen in der Backup-Prüfung. In der Oberfläche ist **nichts** zu
tun, weil alle vier betroffenen Dialoge Serverfehler bereits inline anzeigen.

**Der wichtigste Teil ist die Behandlung vorhandener Dubletten.** Hier gibt es zwei Muster aus der
letzten Migration, und die Wahl hat Betriebsfolgen:

- **Abbruch mit Fehlermeldung**, wie bei doppelten Subnetzen. Das wäre hier falsch: Die Migration
  läuft beim Start des Containers, ein Abbruch führt zu einer Neustartschleife mit nicht
  erreichbarer Anwendung, und die Migration bleibt als fehlgeschlagen vermerkt.
- **Automatisch umbenennen mit angehängter Kennung und Protokollzeile**, wie bei doppelten
  Hostnamen. Das ist hier richtig: Zwei gleichnamige Räume konkurrieren nicht um dieselbe
  Identität, sie sind zwei reale Räume mit unglücklicher Beschriftung. Alle Verweise hängen an der
  Kennung, nicht am Namen, es geht also keine Information verloren.

**Vorab prüfen, ob Sie überhaupt betroffen sind**, gegen die Produktionsdatenbank:

```sql
SELECT "buildingId", name, count(*) FROM "Floor" GROUP BY 1,2 HAVING count(*) > 1;
SELECT "floorId",    name, count(*) FROM "Room"  GROUP BY 1,2 HAVING count(*) > 1;
```

Leeres Ergebnis heißt: das Upgrade ist risikofrei.

**Was sich ändert.** Sechs Endpunkte können künftig einen Konflikt melden, wo sie bisher stillschweigend
Dubletten angelegt haben. Alte Backup-Dateien mit Dubletten lassen sich nicht mehr importieren, was
die Vorschau dann aber präzise mit Pfadangabe meldet statt mit einer pauschalen Fehlermeldung.

**Aufwand S–M.** Etwa 60 Zeilen Migration und vier kleine Codeänderungen.

---

## 7. bis 9. Die Wachstumspunkte, und warum sie nicht greifen

Für diese drei Punkte war die entscheidende Frage nicht „wie baut man das", sondern „ab wann
wirkt es". Zugrunde gelegt wurde eine kommunale Größenordnung mit Rathaus, Bauhof, Feuerwehr,
mehreren Schulen und Kitas:

| Größe | realistisch | oberes Ende |
|---|---|---|
| Ports | 1.500 bis 5.000 | 10.000 |
| Datendosen | 1.000 bis 3.500 | 8.000 |
| Endgeräte | 1.000 bis 4.000 | 8.000 |
| Gleichzeitige Benutzer | 1 bis 3 | 8 |

**7. Cursor-Pagination.** Wirkt ab etwa 10.000 Zeilen je Liste, mit eingeschalteter Komprimierung
erst ab etwa 50.000. Das wird nicht erreicht. Der Umbau wäre dagegen die einzige **echte
Breaking Change** dieser Liste: Die Antwortform aller Listen ändert sich, und damit brechen alle
Listen-Hilfsfunktionen, der Trefferzähler, die Gruppierung nach Standort und Etage, „alle
auswählen" und der Etikettendruck über die gefilterte Menge. Der Benutzer sähe statt „alle 2.300
Dosen, gefiltert auf einen Standort" nur noch die ersten fünfzig. **Nicht umsetzen.** Neu bewerten,
falls eine Liste 8.000 Einträge überschreitet.

**Client-Virtualisierung** erübrigt sich ebenfalls: Die Standortgruppen sind standardmäßig
eingeklappt, es stehen nie mehr als ein paar hundert Zeilen im Dokument.

**8. Volltextsuche mit Trigramm-Index.** Die heutigen Abfragen brauchen bei 5.000 Zeilen je
Tabelle unter einer Millisekunde; spürbar würde es ab etwa 200.000 Zeilen, also Faktor vierzig über
dem oberen Ende. Der Umbau kostet fünfzehn zusätzliche Indizes, eine Datenbank-Erweiterung und den
Wechsel auf handgeschriebenes SQL. Genau dort, im handgeschriebenen SQL, sind die Mandanten-Lecks
entstanden, die gerade geschlossen wurden. Zudem würde die Trefferqualität **sinken**: Wer nach
einer exakten Bezeichnung sucht, bekäme Ähnlichkeitstreffer. **Nicht umsetzen.**

**9. Zwischenspeicher im Mandanten-Guard.** Die Abfrage ist ein Primärschlüssel-Zugriff auf eine
Tabelle mit wenigen Zeilen und kostet Bruchteile einer Millisekunde. Hochgerechnet auf den
erwarteten Betrieb:

Ersparnis etwa 0,2 Sekunden pro Stunde, unterhalb der Messbarkeit.

Erkauft würde das mit einer verzögert wirkenden Berechtigungsprüfung im sicherheitskritischsten
Wächter der Anwendung. Ein entzogener Mandantenzugriff griffe erst nach Ablauf der Speicherzeit.
**Nicht umsetzen**, unabhängig davon, dass es nur ein halber Tag wäre.

---

## 10. Nest-Standardlayout der Module

**Der Hauptgrund aus der Analyse ist entfallen.** Dort stand, die Services seien nicht exportiert
und deshalb nicht testbar. Das stimmt nicht mehr: 24 Service-Klassen sind exportiert, nur fünf
nicht (Backup, Dashboard, Health, Reachability, Tenants). Service-Tests sind also **heute schon
möglich**, ganz ohne Dateiumbau. Dass es keinen einzigen gibt, liegt nicht am Layout.

**Die tatsächlichen Größen.** Von 22 Modulen liegen 16 unter 300 Zeilen und sind unproblematisch.
Vier sind wirklich unhandlich:

| Modul | Zeilen |
|---|---|
| Patchfelder | 910 |
| Topologie | 728 |
| Import | 680 |
| Netzwerkknoten | 616 |

**Die gefährliche Stelle beim Umbau** ist der Audit-Objekttyp: Er wird aus dem Klassennamen des
Controllers abgeleitet. Eine Umbenennung würde die Historie bestehender Objekte unsichtbar machen
und im schlimmsten Fall die Anonymisierung nach Datenschutzrecht stillschweigend brechen. Das
Verschieben einer Klasse in eine andere Datei ist dagegen harmlos, solange der Klassenname bleibt.

**Empfehlung: nicht als Projekt, sondern nebenbei.** Die 16 kleinen Module in je vier Dateien zu
zerlegen macht den Code nicht besser, nur zahlreicher. Sinnvoll sind nur die vier großen, und zwar
jeweils dann, wenn ohnehin fachlich in dem Modul gearbeitet wird. Vorher sollten zwei kleine
Absicherungen laufen, die auch für sich genommen nützlich sind: der Audit-Typ explizit je
Controller festgeschrieben, und die fünf fehlenden Service-Exporte ergänzt.

---

## Zusätzliche Funde

Diese fünf Punkte standen nicht auf der Liste, wurden bei der Untersuchung aber gefunden. Sie
kosten zusammen etwa einen Tag und wirken mehr als die Punkte 7 bis 9 zusammen.

**Keine Komprimierung aktiv.** Der Webserver reicht die Schnittstelle ohne jede
Komprimierungsanweisung durch, und die Schnittstelle selbst komprimiert nicht. Antworten dieser
Bauart lassen sich um den Faktor acht bis fünfzehn verkleinern. Drei Zeilen Konfiguration, kein
Code, keine Vertragsänderung. Das ist der größte Einzelhebel überhaupt und macht die Diskussion
über Pagination endgültig gegenstandslos.

**Die Suche zieht bei jeder IP-Suche zwei unbegrenzte Abfragen.** Die Erkennung, ob ein Suchbegriff
wie eine MAC-Adresse aussieht, erlaubt Ziffern und Punkte. Eine Eingabe wie `10.20.30.41` gilt
damit als MAC-Kandidat und löst zwei Abfragen **ohne Obergrenze** über alle Ports und Geräte mit
Adresse aus, deren Ergebnis anschließend größtenteils verworfen wird. Das ist der einzige echte
Skalierungsfehler in der Suche, und er trifft den häufigsten Suchfall. Zwei Stunden Arbeit.

**Die beiden größten Listen liefern zu viel mit.** Geräte und Datendosen laden je Zeile die
vollständige Standortkette mit allen Feldern. Ein schlankeres Feldset verkleinert die Antworten um
den Faktor drei bis vier, ohne dass der Benutzer etwas davon merkt. Die Typprüfung findet dabei
jede betroffene Stelle.

**Das Verkabelungsfeld lädt vier Volllisten.** Beim Öffnen eines Ports werden alle Knoten,
Patchfelder, Dosen und Geräte geladen, nur um zwei Auswahlfelder zu füllen. Bei größeren Beständen
sind das mehrere Megabyte je Öffnung.

**Fünf Services sind nicht exportiert.** Backup, Dashboard, Health, Reachability und Tenants lassen
sich dadurch als einzige nicht testen.

---

## Vorschlag für die Reihenfolge

1. **Sofortpaket, etwa ein Tag:** Komprimierung einschalten, MAC-Erkennung in der Suche
   korrigieren und begrenzen, schlanke Felder für Geräte und Dosen, Verkabelungsfeld entkoppeln,
   Audit-Typ je Controller festschreiben, fünf Service-Exporte ergänzen.
2. **Oberflächenpaket, etwa ein Tag:** Punkt 1 und Punkt 4, beides reine Oberflächenarbeit, ein
   gemeinsames Release.
3. **Datenintegrität, etwa ein Tag:** Punkt 6, vorher die beiden Prüfabfragen gegen die
   Produktionsdatenbank laufen lassen.
4. **Danach, nach Bedarf:** Punkt 2, wenn die Erstbefüllung noch bevorsteht. Punkt 3, wenn zu
   zweit gepatcht wird. Punkt 10 nebenbei bei den vier großen Modulen.
5. **Nicht umsetzen:** Punkt 5, 7, 8, 9.
