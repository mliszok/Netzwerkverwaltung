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
