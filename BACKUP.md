# Datensicherung & Wiederherstellung

Zwei sich ergänzende Ebenen:

1. **Voll-Backup der Datenbank** (Ausfallsicherung, alle Mandanten + Benutzer + Audit) – `pg_dump`.
2. **Mandanten-Backup in der App** (Export/Import einzelner Mandanten als ZIP-Archiv) – Einstellungen → *Sicherung*.

Ein wiederholbarer, isolierter Restore-Test mit Tabellenprüfsummen steht in
[Betriebsprüfungen](docs/BETRIEBSPRUEFUNG.md). Er schreibt nie in die Quelldatenbank.

---

## 1. Voll-Backup der Datenbank (empfohlen, automatisiert)

Schützt vor dem Totalverlust, falls das PostgreSQL-Volume zerstört wird. `pg_dump`
steckt **bereits im Postgres-Container** – das API-Image muss dafür nicht geändert werden.

### Manuelles Backup (jederzeit)

```sh
sh scripts/deploy/backup.sh
```

Unter Windows entsprechend:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\deploy\Backup.ps1
```

Die Helfer lesen Benutzer und Datenbank aus dem laufenden Container und erzeugen
einen komprimierten PostgreSQL-Custom-Format-Dump unter `backups/`.

### Automatisiert (QNAP-Aufgabenplaner, nächtlich)

Control Panel → **Aufgabenplaner** → *Benutzerdefiniertes Script* anlegen, z. B. täglich 02:30:

```sh
#!/bin/sh
DIR=/share/backups
mkdir -p "$DIR"
cd /share/Container/netzwerkverwaltung
sh scripts/deploy/backup.sh "$DIR"
# Rotation: nur die letzten 14 Tage behalten
find "$DIR" -name 'netzwerkverwaltung-*.dump' -mtime +14 -delete
```

Den Installationspfad an das Zielsystem anpassen.

### Wiederherstellung (Restore)

> ⚠️ Überschreibt die aktuellen Daten. Vorher die App stoppen.

```sh
# Anwendung anhalten, Datenbank aber laufen lassen
docker compose --env-file .env -f docker-compose.prod.yml stop api web
docker compose --env-file .env -f docker-compose.prod.yml cp backups/DATEI.dump db:/tmp/restore.dump
docker compose --env-file .env -f docker-compose.prod.yml exec -T db sh -c \
  'pg_restore --clean --if-exists -U "$POSTGRES_USER" -d "$POSTGRES_DB" /tmp/restore.dump'
docker compose --env-file .env -f docker-compose.prod.yml start api web
```

Soll in eine **frische** DB zurückgespielt werden (z. B. nach Volume-Verlust):
zuerst den Datenbankdienst aus `docker-compose.prod.yml` starten, dann den Dump
einspielen. Die Prisma-Migrationen sind im Dump enthalten; ein erneutes
`migrate deploy` ist unschädlich.

---

## 2. Mandanten-Backup in der App (ZIP)

Ab Anwendung **1.66.0** verwendet der Mandantenexport Sicherungsformat **4**.
Es enthält Gerätetypen, Zusatzprofile, Anschlüsse, Beziehungen, Fotohistorie
und die Rackzuordnung von Endgeräten einschließlich Position und Bauhöhe.
Sicherungen der Formate 1 bis 3 bleiben importierbar. Format 4 muss mit
Anwendung 1.66.0 oder neuer wiederhergestellt werden; ältere Anwendungen
weisen es zurück. Verschachtelte Objektverweise und Verbindungen werden
auf die neuen IDs übertragen.

**Einstellungen → Sicherung** (nur Administrator).

**Format:** ZIP-Archiv `backup-<mandant>-<datum>.zip` mit

```
backup.json                 alle Datensätze des Mandanten (Schema-Version 4)
photos/rack-<rackId>-photo-<fotoId>.<ext>  Rack-Fotos einschließlich Fotohistorie
plans/plan-<id>-original.bin  Originaldatei eines Etagenplans (PDF/PNG/JPG)
plans/plan-<id>-preview.bin   PNG-Vorschau der gewählten Planseite
```

Das Format bleibt rückwärtskompatibel zu älteren JSON-Sicherungen. Version 1.56
ergänzt Prüfstände und Prüfereignisse, Raumbegehungszwischenstände, gespeicherte
Ansichten, Anhänge, Kabelmetadaten, Abgleichquellen, Hinweiszuständigkeiten und
Mandanteneinstellungen einschließlich Scanzeitplan und Patchplanung.

Version 1.58 ergänzt Gebäude-/Etagenpläne und ihre Raumflächen. Die Plandateien
stehen separat unter `plans/`; `backup.json` enthält ihre Metadaten und normalisierte
Raumflächen. Beim Import erhalten Pläne, Etagen und Räume neue IDs; die Zuordnungen
bleiben erhalten. Fehlt eine referenzierte Plandatei oder passt eine Raumfläche
nicht zur Etage, wird der gesamte Import abgelehnt. Alte Sicherungen ohne Pläne
bleiben lesbar. Browser-Sitzungen gehören zur Systemsicherung und werden im
Mandanten-Backup nicht übertragen.

Ab Version 1.59 darf derselbe Raum auf einem Plan mehrere Teilflächen besitzen.
Diese werden vollständig exportiert und wiederhergestellt. Ältere Sicherungen
mit einer einzelnen Fläche je Raum bleiben weiterhin lesbar; für Sicherungen
mit mehreren Teilflächen ist beim Import Version 1.59 oder neuer erforderlich.

- **Exportieren:** Mandant wählen → *Exportieren* → lädt das Archiv herunter.
  Enthält Standorte, Racks (inkl. Rack-Geräte/Kategorien und **Rack-Fotos**), VLANs, Subnetze,
  IP-Reservierungen, Switches/Ports (inkl. Uplinks), Patchfelder (inkl. LWL-Strecken),
  Datendosen, Geräte (inkl. Lifecycle-Feldern) und Patchpläne des Mandanten. Jeder Export wird
  im Änderungsprotokoll als Aktion `EXPORT` festgehalten (DSGVO-Nachvollziehbarkeit).
- **Importieren:** Datei wählen → es wird **immer ein neuer Mandant** angelegt
  (Name „… (Import)"). Angenommen werden das ZIP-Archiv **und** ältere Sicherungen im reinen
  JSON-Format. IDs werden neu vergeben, Verknüpfungen bleiben erhalten; die Fotos werden über
  die im Backup enthaltene Rack-ID der jeweils neu angelegten Rack-Zeile zugeordnet.
  Die Datei wird **vor** dem Schreiben vollständig geprüft (Pflichtfelder, Typen, Enum-Werte,
  Verweise zwischen den Listen, Eindeutigkeit); Fehler werden mit Pfad gemeldet
  (z. B. `outlets[3].roomId: Verweist auf unbekannten Eintrag 17 in „rooms"`) und es wird
  nichts importiert. Der Import selbst läuft in einer Transaktion (alles oder nichts).
  Ein Archiv **ohne** `photos/` ist gültig; Fotos zu unbekannten Racks und übersprungene
  Archiv-Einträge werden in der Vorschau bzw. im Ergebnis gemeldet, brechen den Import aber
  nicht ab.

Zusätzliche Regeln ab Version 1.56:

- Export von Datensätzen und Rack-Fotos liest einen gemeinsamen Datenbankstand.
- Prüfzeitpunkte, Bemerkungen und fachliche Fingerabdrücke bleiben erhalten.
  Neue technische IDs erzeugen allein keinen Änderungsbedarf. Prüfereignisse
  gelöschter Objekte bleiben als historische Einträge erhalten.
- Begehungspositionen und Ansichtsfilter erhalten die neuen Objekt-IDs.
  Gespeicherte Ansichten gehören anschließend dem importierenden Benutzer.
- Zuständigkeiten bleiben für vorhandene Administratoren erhalten. Andere
  Benutzer benötigen zunächst Zugriff auf den neuen Mandanten; ihre Zuordnung
  wird nicht automatisch übertragen. Hinweise auf nicht gesicherte Scans entfallen.
- SNMP-Zugangsdaten, Benutzer, MFA-/SSO-Geheimnisse und allgemeine Auditdaten
  gehören zur vollständigen Systemsicherung. Der Mandantenimport richtet sie
  nicht ein; benötigte Zugangsdaten danach neu konfigurieren.
- Anhänge sind pro Datei auf 2 MB beschränkt. Der Browserimport verarbeitet
  Archive bis 64 MB. Für größere Bestände die oben beschriebenen Backupskripte
  und PostgreSQL-Wiederherstellung verwenden. Verschlüsselungsschlüssel und
  Konfiguration sowie Rack-Fotos zusätzlich sichern.

**Grenzen und Prüfungen beim Import** (Schutz vor präparierten Archiven):

| Grenze | Wert |
|--------|------|
| Hochgeladene Datei (Archiv oder JSON) | 64 MB |
| `backup.json` entpackt | 16 MB |
| Foto je Rack | 5 MB (wie beim Rack-Foto-Upload) |
| Anzahl Fotos je Archiv | 250 |
| Originaldatei je Plan | 20 MB |
| PNG-Vorschau je Plan | 8 MB |
| Plandateien je Archiv | 1000 (Original und Vorschau zählen separat) |
| Alle Einträge entpackt zusammen | 128 MB |

Zusätzlich: nur Einträge `backup.json`, `photos/rack-<zahl>.<ext>` und
`plans/plan-<zahl>-original.bin` / `plans/plan-<zahl>-preview.bin` werden gelesen (keine
absoluten Pfade, kein `..`, keine Unterverzeichnisse), der Bildtyp wird an der Datei-Signatur
geprüft (PNG, JPEG, GIF, WEBP, BMP – nicht an der Endung), und die Größenangaben im
Archiv-Kopf werden nach dem Entpacken erneut kontrolliert (Dekompressionsbombe).

**Bewusst nicht enthalten:** Benutzer/Passwörter und das Änderungsprotokoll (Benutzer sind
global, E-Mails eindeutig → würden beim Import kollidieren) sowie SNMP-Zugangsdaten. Für eine
vollständige Sicherung inkl. Benutzer ist das Voll-Backup (Ebene 1) zuständig.

Anwendungsfälle: Mandant umziehen/klonen, Vorlage erstellen, gezielte Wiederherstellung nach
versehentlichem Löschen.

---

## 3. Datenschutz der Backups (DSGVO)

Backups enthalten **personenbezogene Daten** und sind entsprechend zu behandeln:

- **Voll-Backup (pg_dump):** enthält Benutzer (E-Mail, Name, `passwordHash`), das vollständige
  Auditlog (Akteur + Änderungs-Payloads) und ggf. Gerätenamen mit Personenbezug. SNMP-Secrets
  liegen darin **verschlüsselt** vor (AES-256-GCM, Schlüssel `NV_SECRET_KEY`) – ohne diesen
  Schlüssel sind sie nicht nutzbar, aber alle übrigen Felder liegen im Klartext.
- **Mandanten-Backup (ZIP):** enthält **keine** Benutzer/Passwörter und kein Auditlog, aber je
  nach Pflege personenbezogene Gerätedaten (Name/IP/MAC) und die Rack-Fotos (auf denen ggf.
  Aufkleber/Beschriftungen zu erkennen sind).

**Technisch-organisatorische Maßnahmen (umsetzen):**

1. **Zugriffsschutz:** Backup-Ordner (`/share/backups`) auf einen administrativen Benutzer
   beschränken (QNAP-Freigabeberechtigungen), nicht in öffentlich erreichbare Freigaben legen.
2. **Verschlüsselte Ablage:** Dumps verschlüsselt speichern, z. B. nach dem Erstellen mit GPG:
   ```sh
   gpg --symmetric --cipher-algo AES256 backups/netzwerkverwaltung-DATUM.dump
   ```
   bzw. ein verschlüsseltes QNAP-Volume nutzen. Den `NV_SECRET_KEY` **getrennt** von den Backups
   aufbewahren.
3. **Löschfrist:** Aufbewahrung begrenzen (Datenminimierung, Art. 5 (1) e DSGVO). Die
   Rotation oben löscht nach **14 Tagen** – an die betriebliche/rechtliche Vorgabe anpassen und
   dokumentieren. Das Auditlog in der DB wird zusätzlich über `AUDIT_RETENTION_DAYS` automatisch
   begrenzt (siehe Konfiguration).
4. **Restore-Tests** nur in einer geschützten Umgebung, Test-Dumps anschließend löschen.

---

## 4. Backup-Matrix (Mandanten-Backup)

Was das **Mandanten-Backup** (Ebene 2, ZIP) je Modell abdeckt. Alles Übrige ist
ausschließlich im **Voll-Backup** (`pg_dump`, Ebene 1) enthalten.

| Modell | Mandanten-Backup | Hinweis |
|--------|:-----------:|---------|
| Sites / Buildings / Floors / Rooms | ✅ enthalten + restauriert | Standorthierarchie |
| Racks, RackDeviceCategories, RackDevices | ✅ | |
| VLANs, Subnets | ✅ | |
| Switches | ✅ inkl. `kind` (SWITCH/SD-RED) | **ohne** SNMP-Zugangsdaten (s. u.) |
| Ports (inkl. VLAN-/Tagged-/Patch-Verknüpfung) | ✅ | |
| PatchPanels | ✅ inkl. `medium` (Kupfer/LWL) | |
| PatchPanelPorts | ✅ inkl. `note`/`color`/`foreignUse`, Dosen-Zuordnung | |
| Outlets (Datendosen) | ✅ inkl. `defective` | |
| Devices (Endgeräte) | ✅ inkl. Lifecycle (`status`, `serialNumber`, `commissionedAt`, `decommissionedAt`, `warrantyUntil`, `replacedBy`) | |
| PatchPlans / PatchPlanItems | ✅ inkl. „Erledigt"-Häkchen (`doneAt`) | `createdBy` und `doneBy` werden nicht gesetzt (Benutzer sind nicht im Backup); Dateien ohne `doneAt` bleiben importierbar |
| Eindeutige Namen (Etage je Gebäude, Raum je Etage) | ✅ geprüft | Dateien mit gleichnamigen Etagen/Räumen werden seit der Migration `20260921100000` in Vorschau/Import mit Pfadangabe abgelehnt |
| IpReservations (IP-Reservierungen) | ✅ | |
| Topologie-Uplinks (`Port.linkedPortId` inkl. `linkDiscoverySource`/`linkLastSeenAt`) | ✅ | 1:1-Verknüpfung wird beim Import in einem zweiten Durchgang wiederhergestellt |
| LWL-/Panel-Strecken (`PatchPanelPort.linkedPanelPortId`) | ✅ | zweiter Durchgang wie bei den Uplinks |
| **Benutzer / Passwörter** | ❌ nur `pg_dump` | global, E-Mail eindeutig → Importkollision |
| **Auditlog** | ❌ nur `pg_dump` | personenbezogen, mandantenspezifisch gefiltert |
| **Rack-Fotos** (RackPhoto, binär) | ✅ seit dem ZIP-Format | `photos/rack-<rackId>.<ext>`; bis 5 MB je Foto, max. 250 Fotos je Archiv |
| **SNMP-Zugangsdaten** (Switch-Secrets, SnmpDefault) | ❌ bewusst | Sicherheit – nach Import **neu konfigurieren** |
| **Live-Link-Status** (`Port.linkActive`/`linkStatusAt`), TopologyScan/NeighborLink | ❌ | transient, per SNMP-Poll/Scan neu erhoben |

> **Restore-Test:** Mandant exportieren → importieren (legt „… (Import)" an) →
> Stichprobe prüfen (Switch-`kind`, Patchfeld-`medium`, Port↔Dose-Verkabelung, Rack-Foto).
> Danach SNMP neu hinterlegen (Uplinks sind bereits enthalten; ein Topologie-Scan
> aktualisiert nur den Live-Status). Test-Mandant anschließend löschen.
