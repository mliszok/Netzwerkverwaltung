# Datensicherung & Wiederherstellung

Zwei sich ergänzende Ebenen:

1. **Voll-Backup der Datenbank** (Ausfallsicherung, alle Mandanten + Benutzer + Audit) – `pg_dump`.
2. **Mandanten-Backup in der App** (Export/Import einzelner Mandanten als JSON) – Einstellungen → *Sicherung*.

---

## 1. Voll-Backup der Datenbank (empfohlen, automatisiert)

Schützt vor dem Totalverlust, falls das Volume `nv-pgdata` zerstört wird. `pg_dump`
steckt **bereits im Postgres-Container** – das API-Image muss dafür nicht geändert werden.

### Manuelles Backup (jederzeit)

```sh
docker exec nv-db pg_dump -U netadmin netzwerkverwaltung | gzip > /share/backups/nv_$(date +%F_%H%M).sql.gz
```

> `netadmin` / `netzwerkverwaltung` ggf. an `POSTGRES_USER` / `POSTGRES_DB` aus der
> Compose-Datei anpassen. Zielordner `/share/backups` vorher anlegen.

### Automatisiert (QNAP-Aufgabenplaner, nächtlich)

Control Panel → **Aufgabenplaner** → *Benutzerdefiniertes Script* anlegen, z. B. täglich 02:30:

```sh
#!/bin/sh
DIR=/share/backups
mkdir -p "$DIR"
# Backup
docker exec nv-db pg_dump -U netadmin netzwerkverwaltung | gzip > "$DIR/nv_$(date +%F).sql.gz"
# Rotation: nur die letzten 14 Tage behalten
find "$DIR" -name 'nv_*.sql.gz' -mtime +14 -delete
```

Alternativ als Cron-Zeile auf dem NAS:

```
30 2 * * * docker exec nv-db pg_dump -U netadmin netzwerkverwaltung | gzip > /share/backups/nv_$(date +\%F).sql.gz
```

### Wiederherstellung (Restore)

> ⚠️ Überschreibt die aktuellen Daten. Vorher die App stoppen.

```sh
# Dump entpacken und in die (leere) Datenbank einspielen
gunzip -c /share/backups/nv_2026-06-17.sql.gz | docker exec -i nv-db psql -U netadmin -d netzwerkverwaltung
```

Soll in eine **frische** DB zurückgespielt werden (z. B. nach Volume-Verlust): zuerst den
Stack neu erstellen (siehe Container-Station-Hinweise), dann den Dump einspielen. Die
Prisma-Migrationen sind im Dump enthalten; ein erneutes `migrate deploy` ist unschädlich.

---

## 2. Mandanten-Backup in der App (JSON)

**Einstellungen → Sicherung** (nur Administrator).

- **Exportieren:** Mandant wählen → *Exportieren* → lädt `backup-<mandant>-<datum>.json` herunter.
  Enthält Standorte, Racks, VLANs, Subnetze, Switches/Ports, Patchfelder, Datendosen,
  Geräte und Patchpläne des Mandanten.
- **Importieren:** Backup-Datei wählen → es wird **immer ein neuer Mandant** angelegt
  (Name „… (Import)"). IDs werden neu vergeben, Verknüpfungen bleiben erhalten.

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
2. **Verschlüsselte Ablage:** Dumps verschlüsselt speichern, z. B. beim Erstellen mit GPG:
   ```sh
   docker exec nv-db pg_dump -U netadmin netzwerkverwaltung \
     | gzip | gpg --symmetric --cipher-algo AES256 -o "/share/backups/nv_$(date +%F).sql.gz.gpg"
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
| Devices (Endgeräte) | ✅ | |
| PatchPlans / PatchPlanItems | ✅ | `createdBy` wird nicht gesetzt |
| **Benutzer / Passwörter** | ❌ nur `pg_dump` | global, E-Mail eindeutig → Importkollision |
| **Auditlog** | ❌ nur `pg_dump` | personenbezogen, mandantenspezifisch gefiltert |
| **Rack-Fotos** (RackPhoto, binär) | ❌ nur `pg_dump` | Bilddaten nicht im JSON |
| **SNMP-Zugangsdaten** (Switch-Secrets, SnmpDefault) | ❌ bewusst | Sicherheit – nach Import **neu konfigurieren** |
| **Topologie-Uplinks** (`Port.linkedPortId`, `PatchPanelPort.linkedPanelPortId`) | ❌ | nach Import per Topologie-Scan / manuell neu erfassen |
| **Live-Link-Status** (`Port.linkActive`/`linkStatusAt`), TopologyScan/NeighborLink | ❌ | transient, per SNMP-Poll/Scan neu erhoben |

> **Restore-Test:** Mandant exportieren → importieren (legt „… (Import)" an) →
> Stichprobe prüfen (Switch-`kind`, Patchfeld-`medium`, Port↔Dose-Verkabelung).
> Danach SNMP neu hinterlegen und einen Topologie-Scan starten, um die Uplinks
> wiederherzustellen. Test-Mandant anschließend löschen.
