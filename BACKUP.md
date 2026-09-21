# Datensicherung & Wiederherstellung

Zwei sich ergänzende Ebenen:

1. **Voll-Backup der Datenbank** (Ausfallsicherung, alle Mandanten + Benutzer + Audit) – `pg_dump`.
2. **Mandanten-Backup in der App** (Export/Import einzelner Mandanten als JSON) – Einstellungen → *Sicherung*.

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

## 2. Mandanten-Backup in der App (JSON)

**Einstellungen → Sicherung** (nur Administrator).

- **Exportieren:** Mandant wählen → *Exportieren* → lädt `backup-<mandant>-<datum>.json` herunter.
  Enthält Standorte, Racks (inkl. Rack-Geräte/Kategorien), VLANs, Subnetze, IP-Reservierungen,
  Switches/Ports (inkl. Uplinks), Patchfelder (inkl. LWL-Strecken), Datendosen, Geräte (inkl.
  Lifecycle-Feldern) und Patchpläne des Mandanten. Jeder Export wird im Änderungsprotokoll als
  Aktion `EXPORT` festgehalten (DSGVO-Nachvollziehbarkeit).
- **Importieren:** Backup-Datei wählen → es wird **immer ein neuer Mandant** angelegt
  (Name „… (Import)"). IDs werden neu vergeben, Verknüpfungen bleiben erhalten.
  Die Datei wird **vor** dem Schreiben vollständig geprüft (Pflichtfelder, Typen, Enum-Werte,
  Verweise zwischen den Listen, Eindeutigkeit); Fehler werden mit Pfad gemeldet
  (z. B. `outlets[3].roomId: Verweist auf unbekannten Eintrag 17 in „rooms"`) und es wird
  nichts importiert. Der Import selbst läuft in einer Transaktion (alles oder nichts).

**Bewusst nicht enthalten:** Benutzer/Passwörter und das Änderungsprotokoll (Benutzer sind
global, E-Mails eindeutig → würden beim Import kollidieren). Für eine vollständige Sicherung
inkl. Benutzer ist das Voll-Backup (Ebene 1) zuständig.

Anwendungsfälle: Mandant umziehen/klonen, Vorlage erstellen, gezielte Wiederherstellung nach
versehentlichem Löschen.

---

## 3. Datenschutz der Backups (DSGVO)

Backups enthalten **personenbezogene Daten** und sind entsprechend zu behandeln:

- **Voll-Backup (pg_dump):** enthält Benutzer (E-Mail, Name, `passwordHash`), das vollständige
  Auditlog (Akteur + Änderungs-Payloads) und ggf. Gerätenamen mit Personenbezug. SNMP-Secrets
  liegen darin **verschlüsselt** vor (AES-256-GCM, Schlüssel `NV_SECRET_KEY`) – ohne diesen
  Schlüssel sind sie nicht nutzbar, aber alle übrigen Felder liegen im Klartext.
- **Mandanten-Backup (JSON):** enthält **keine** Benutzer/Passwörter und kein Auditlog, aber je
  nach Pflege personenbezogene Gerätedaten (Name/IP/MAC).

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

## 4. Backup-Matrix (JSON-Mandanten-Backup)

Was das **JSON-Mandanten-Backup** (Ebene 2) je Modell abdeckt. Alles Übrige ist
ausschließlich im **Voll-Backup** (`pg_dump`, Ebene 1) enthalten.

| Modell | JSON-Backup | Hinweis |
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
| **Rack-Fotos** (RackPhoto, binär) | ❌ nur `pg_dump` | bewusst ausgenommen: Binärdaten (bis 5 MB je Foto) würden das 5-MB-Body-Limit des JSON-Imports sprengen |
| **SNMP-Zugangsdaten** (Switch-Secrets, SnmpDefault) | ❌ bewusst | Sicherheit – nach Import **neu konfigurieren** |
| **Live-Link-Status** (`Port.linkActive`/`linkStatusAt`), TopologyScan/NeighborLink | ❌ | transient, per SNMP-Poll/Scan neu erhoben |

> **Restore-Test:** Mandant exportieren → importieren (legt „… (Import)" an) →
> Stichprobe prüfen (Switch-`kind`, Patchfeld-`medium`, Port↔Dose-Verkabelung).
> Danach SNMP neu hinterlegen (Uplinks sind bereits enthalten; ein Topologie-Scan
> aktualisiert nur den Live-Status). Test-Mandant anschließend löschen.
