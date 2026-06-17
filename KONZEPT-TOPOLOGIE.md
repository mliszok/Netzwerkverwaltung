# Konzept: Automatische Topologieerkennung (LLDP/CDP) + Topologieansicht

Status: **MVP umgesetzt (v1.3)** – SNMP/LLDP-Scan + Review-Liste + bestätigte
Uplinks. Topologie-Graph (React Flow) und weitere Quellen (CDP/SSH, MAC/ARP)
folgen in späteren Phasen. · Roadmap-Punkt aus dem README
Stand: 2026-06-17

## Umgesetzt (Phase 1 / MVP)

- **Backend** `apps/api/src/topology/` – SNMP/LLDP-Collector (`net-snmp`),
  Parser, Matching gegen Management-IP/Hostname, Endpunkte
  `POST /topology/scan`, `GET /topology/scan/:id`, `GET /topology/scans`,
  `GET /topology/links`, `POST /topology/links/confirm|dismiss`.
- **Datenmodell** – `TopologyScan`, `NeighborLink`, `Port.linkedPort` (Uplink),
  SNMP-Felder am `Switch` (Secrets AES-GCM-verschlüsselt via `NV_SECRET_KEY`).
  Migration `20260617170000_add_topology`.
- **SNMP-Zugangsdaten je Switch** – `GET/PATCH/DELETE /switches/:id/snmp`
  (Secrets nie an den Client). UI: Karte auf der Switch-Detailseite.
- **Frontend** – neue Seite „Topologie" (Nav): Scan starten, erkannte
  Nachbarschaften prüfen (Übernehmen/Verwerfen), bestätigte Uplinks als Tabelle.

**Noch zu tun vor Produktivnutzung:** `NV_SECRET_KEY` setzen, Migration ausrollen
(`prisma migrate deploy` läuft beim Container-Start automatisch), SNMP am Switch
einrichten (siehe unten), gegen einen echten Switch testen.

Dieses Dokument beschreibt, wie die Netzwerkverwaltung das Switch-Backbone
automatisch erkennen und als interaktiven Graphen darstellen kann. Es ist als
Planungsgrundlage gedacht – noch keine Implementierung.

---

## 1. Ziel und Abgrenzung

**Ziel:** Die physischen/logischen Verbindungen zwischen aktiven Netzgeräten
(v. a. Switche, optional APs, Server, IP-Telefone) automatisch ermitteln, statt
sie von Hand zu pflegen, und als Topologie-Graph visualisieren.

**Was die Auto-Erkennung liefert:**
- Switch ↔ Switch Uplinks/Trunks (welcher Switch hängt an welchem, an welchem Port)
- Erkennung benachbarter LLDP-/CDP-fähiger Geräte (APs, Telefone, manche Server)
- Plausibilisierung der bestehenden Doku (Soll/Ist-Abgleich)

**Was sie ausdrücklich NICHT liefert (bewusste Abgrenzung):**
- **Passive Komponenten** – Patchfelder und Datendosen senden kein LLDP/CDP und
  tauchen nie in Nachbarschaftstabellen auf. Die manuelle Patch-Dokumentation
  (Switch-Port → Patchfeld → Dose → Endgerät) bleibt bestehen und wird durch die
  Auto-Erkennung **ergänzt, nicht ersetzt**.
- Geräte ohne LLDP/CDP (einfache PCs, „dumme" Geräte) – die werden bestenfalls
  indirekt über MAC-/ARP-Tabellen sichtbar (siehe optionale Quellen).

**Leitprinzip:** Read-only. Die Erkennung **liest** nur und schlägt Änderungen
vor; sie schreibt nie blind in die gepflegten Stammdaten. Der Anwender bestätigt.

---

## 2. Datenquellen

Reihenfolge nach Aufwand/Nutzen für ein MVP:

| Quelle | Protokoll | Liefert | Priorität |
|--------|-----------|---------|-----------|
| **LLDP-Nachbarn** | SNMP (LLDP-MIB `lldpRemTable`) | Switch↔Switch/AP-Links inkl. Remote-Port | **MVP** |
| CDP-Nachbarn | SNMP (`ciscoCdpMIB`) oder SSH `show cdp neighbors detail` | wie LLDP, Cisco-Welt | Phase 2 |
| LLDP/CDP via SSH | SSH + CLI-Parsing | Fallback ohne SNMP | Phase 2 |
| MAC-Adresstabelle | SNMP (`dot1dTpFdbTable` / `BRIDGE-MIB`) | welche MACs an welchem Port → Endgeräte-Zuordnung | Phase 3 |
| ARP-Tabelle (Router/L3) | SNMP (`ipNetToMediaTable`) | MAC ↔ IP-Mapping | Phase 3 |

**Empfehlung MVP:** **SNMP + LLDP**. Standardisiert, herstellerübergreifend,
read-only, kein CLI-Parsing-Zoo. SNMP v3 (auth+priv) bevorzugen, v2c als Fallback.

Hinweis: `Port.macAddresses` existiert bereits im Schema – die MAC-Tabellen-Quelle
(Phase 3) kann darauf aufsetzen und Endgeräte automatisch ihren Switch-Ports
zuordnen.

---

## 3. Datenmodell-Erweiterungen

Aktuell gibt es **kein** Modell für Switch-zu-Switch-Verbindungen (Uplinks sind
nur `PortStatus.UPLINK` ohne Gegenstelle). Das ist die zentrale Lücke.

### 3.1 Neues Modell: `NeighborLink` (erkannte Nachbarschaft)

Rohergebnis eines Scans, bevor es bestätigt wird. Bewusst getrennt von den
gepflegten Stammdaten, damit ein Scan nichts überschreibt.

```prisma
model TopologyScan {
  id          Int       @id @default(autoincrement())
  tenant      Tenant    @relation(fields: [tenantId], references: [id])
  tenantId    Int
  startedAt   DateTime  @default(now())
  finishedAt  DateTime?
  status      String    // RUNNING | DONE | FAILED
  source      String    // LLDP_SNMP | CDP_SSH | ...
  summary     Json?     // Anzahl Geräte/Links/Fehler
  links       NeighborLink[]
}

model NeighborLink {
  id              Int          @id @default(autoincrement())
  scan            TopologyScan @relation(fields: [scanId], references: [id], onDelete: Cascade)
  scanId          Int
  tenant          Tenant       @relation(fields: [tenantId], references: [id])
  tenantId        Int

  // Lokale Seite (das abgefragte Gerät) – wenn matchbar, verknüpft
  localSwitch     Switch?      @relation("LocalSwitch", fields: [localSwitchId], references: [id], onDelete: SetNull)
  localSwitchId   Int?
  localPort       Port?        @relation(fields: [localPortId], references: [id], onDelete: SetNull)
  localPortId     Int?

  // Remote-Seite, wie vom Protokoll gemeldet (roh)
  remoteChassisId String?      // i. d. R. MAC oder Hostname
  remoteSysName   String?      // gemeldeter Hostname des Nachbarn
  remotePortId    String?      // gemeldeter Port des Nachbarn
  remoteMgmtIp    String?
  remoteCapabilities String?   // Bridge/Router/WLAN/Phone ...

  // Auflösung gegen vorhandene Stammdaten
  matchedSwitch   Switch?      @relation("MatchedSwitch", fields: [matchedSwitchId], references: [id], onDelete: SetNull)
  matchedSwitchId Int?
  matchState      String       // MATCHED | UNKNOWN_DEVICE | AMBIGUOUS | CONFLICT
}
```

### 3.2 Bestätigte Verbindung: Erweiterung von `Port`

Sobald der Anwender einen Link bestätigt, wird die Switch-zu-Switch-Beziehung
fest gespeichert. Variante A (minimal-invasiv): selbstreferenzielle 1:1-Relation
auf `Port`.

```prisma
// Ergänzung im bestehenden Port-Modell
model Port {
  // ... bestehende Felder ...
  // Gegenstelle eines Uplinks: der Port des Nachbar-Switches
  linkedPort     Port?  @relation("PortLink", fields: [linkedPortId], references: [id], onDelete: SetNull)
  linkedPortId   Int?   @unique
  linkedBy       Port?  @relation("PortLink")
  discoverySource String? // null = manuell, "LLDP" = automatisch erkannt
  lastSeenAt     DateTime? // letzter Scan, der den Link bestätigt hat
}
```

Damit bleibt die bestehende Kette (Port → PatchPanelPort) unangetastet; der
Uplink ist eine **zusätzliche** Beziehung. `PortStatus.UPLINK` markiert weiterhin
die Darstellung.

---

## 4. Backend-Architektur

Neues Modul `apps/api/src/topology/` mit klarer Pipeline:

```
[Collector] → [Parser] → [Reconciliation/Matching] → [Persistenz NeighborLink]
                                                            ↓
                                          [Review-API: bestätigen/verwerfen]
                                                            ↓
                                            [Port.linkedPort schreiben]
```

1. **Collector** – pro Switch (mit gepflegter `managementIp`) per SNMP die
   LLDP-MIB abfragen. Bibliothek: `net-snmp` (Node). Timeout/Retry, parallel mit
   Begrenzung (z. B. p-limit), nie blockierend für die übrige API → als Job.
2. **Parser** – `lldpRemTable`-Zeilen in normalisierte `NeighborLink`-Rohsätze
   übersetzen (Chassis-ID, SysName, Remote-Port, Mgmt-IP, Capabilities).
3. **Reconciliation/Matching** – Remote-Seite gegen vorhandene `Switch` auflösen.
   Heuristik (in dieser Reihenfolge):
   - Remote-Mgmt-IP == `Switch.managementIp` → sicher
   - Remote-ChassisId (MAC) == bekannte Switch-MAC → sicher
   - Remote-SysName == `Switch.hostname` (case-insensitive) → wahrscheinlich
   - sonst `UNKNOWN_DEVICE` (Vorschlag: neuen Switch anlegen) bzw. `AMBIGUOUS`
   - **Dedup:** A→B und B→A sind dieselbe Kante – zusammenführen.
4. **Persistenz** – Scan-Ergebnis als `TopologyScan` + `NeighborLink[]` speichern.
   Nichts an Stammdaten ändern.
5. **Review-API** – Endpunkte zum Sichten und Übernehmen.

### API-Endpunkte (Vorschlag)

| Methode | Pfad | Zweck |
|---------|------|-------|
| `POST` | `/topology/scan` | Scan anstoßen (asynchron, gibt Scan-ID zurück) |
| `GET` | `/topology/scan/:id` | Status + Ergebnis eines Scans |
| `GET` | `/topology/links` | aktuell bestätigte Switch-Links (für Graph) |
| `POST` | `/topology/links/confirm` | NeighborLink → `Port.linkedPort` übernehmen |
| `POST` | `/topology/links/dismiss` | Vorschlag verwerfen |

Alles unter `TenantGuard` (Scan nur über Geräte des aktiven Mandanten), Schreiben
nur ADMIN/TECHNICIAN.

---

## 5. Frontend: Topologieansicht

- Neue Seite `apps/web/src/pages/Topology.tsx` + Nav-Eintrag.
- Bibliothek **React Flow** (im Roadmap-Punkt schon genannt).
- **Knoten** = Switche (Label: hostname, Badge: Modell/Standort-Etage), optional
  erkannte APs/Server. Farbe/Status aus vorhandenem Schema ableitbar.
- **Kanten** = bestätigte `linkedPort`-Beziehungen; Tooltip zeigt die beiden
  Port-Namen + Geschwindigkeit. Gestrichelt = nur erkannt/unbestätigt.
- **Scan-Dialog**: „Topologie scannen" → Fortschritt → Review-Liste der erkannten
  Nachbarschaften mit Match-Status; Anwender bestätigt/verwirft je Link.
- Layout: automatisches Hierarchie-Layout (z. B. dagre) als Startanordnung,
  Knoten frei verschiebbar.

---

## 6. Sicherheit & Betrieb

- **Credentials**: SNMP-Community / SNMPv3-User dürfen NICHT im Klartext im
  Repo/DB stehen. Pro Mandant verschlüsselt ablegen (Secret-Feld, Server-seitig
  ent-/verschlüsselt) oder aus ENV/Secret-Store. Mindestens v2c, empfohlen v3.
- **Read-only**: ausschließlich SNMP-GET/WALK, keine SET-Operationen.
- **Netzzugang**: Der API-Container braucht SNMP-Erreichbarkeit (UDP 161) zu den
  Switchen – Firewall-Freigabe dokumentieren.
- **Tenant-Isolation**: Ein Scan iteriert nur über Switche mit `tenantId` des
  aktiven Mandanten; erkannte Fremdgeräte landen als `UNKNOWN_DEVICE`, nicht
  automatisch im Bestand.
- **Audit**: Scan-Start und jede Link-Bestätigung ins bestehende `AuditLog`.
- **Last**: Scans als Hintergrund-Job, rate-limitiert; optional zeitgesteuert
  (passt zum vorhandenen Scheduling-Gedanken), aber Ergebnis immer Review-pflichtig.

---

## 7. Phasenplan (vertikaler Schnitt)

1. **MVP** – SNMP/LLDP-Collector für einen Switch, `TopologyScan`/`NeighborLink`,
   Matching gegen `Switch.managementIp`, Review-Liste (noch ohne Graph). Liefert
   sofort Nutzen: „diese Uplinks wurden erkannt".
2. **Graph** – React-Flow-Seite, bestätigte Links als Kanten, manuelles Layout.
3. **Mehr Quellen** – CDP, SSH-Fallback, MAC-/ARP-Tabellen → Endgeräte-Zuordnung
   über `Port.macAddresses`.
4. **Komfort** – geplante Scans, Soll/Ist-Abweichungsreport (erkannt vs. gepflegt),
   Auto-Anlage unbekannter Switche per Klick.

---

## 8. Offene Fragen (vor Umsetzung zu klären)

- Sollen SNMP-Credentials **pro Switch** oder **pro Mandant** hinterlegt werden?
- SNMP v3 als Pflicht oder v2c zulassen?
- Sollen erkannte, aber unbekannte Geräte automatisch als Switch angelegt werden
  dürfen (nach Bestätigung) oder nur gemeldet werden?
- Topologieansicht: nur Switch-Backbone oder auch erkannte Endgeräte (APs/Telefone)?
- Ist SNMP-Erreichbarkeit vom Server (QNAP Container Station) zu allen Switchen
  gegeben, oder braucht es einen Collector im Management-Netz?
```
