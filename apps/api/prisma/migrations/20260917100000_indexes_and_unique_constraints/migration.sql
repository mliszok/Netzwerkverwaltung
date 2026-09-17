-- Paket 1 (Technische Haertung): Indizes auf tenantId- und Fremdschluessel-Spalten
-- sowie Unique-Constraints, die bisher nur applikativ (check-then-act) geprueft
-- wurden: Switch-Hostname je Mandant, Dosen-Bezeichnung je Raum, Subnetz-CIDR je
-- Mandant. Prisma legt unter PostgreSQL keine FK-Indizes an.
--
-- Alle CREATE INDEX laufen mit IF NOT EXISTS: Die Migrationen add_ipam_subnet und
-- add_rack_devices hatten bereits Indizes angelegt (Subnet_tenantId_idx,
-- RackDeviceCategory_tenantId_idx, RackDevice_tenantId_idx, RackDevice_rackId_idx),
-- die im Prisma-Schema nie deklariert waren (Drift). Subnet_tenantId_idx wird
-- durch den neuen Unique-Index (tenantId, cidr) ueberfluessig und entfernt.
--
-- Vorab-Bereinigung von Altbestaenden, damit die Unique-Indizes anlegbar sind:
--   * Doppelte Switch-Hostnamen je Mandant und doppelte Dosen-Labels je Raum
--     werden NICHT geloescht, sondern (ausser dem aeltesten Datensatz) um "-<id>"
--     ergaenzt und per NOTICE gemeldet. Bitte anschliessend fachlich pruefen.
--   * Doppelte Subnetz-CIDRs je Mandant koennen nicht automatisch zusammengefuehrt
--     werden (unterschiedliche Namen/Gateways/VLANs moeglich) -> die Migration
--     bricht mit einer Liste der Konflikte ab. Vorab pruefen mit:
--       SELECT "tenantId", cidr, count(*) FROM "Subnet" GROUP BY 1,2 HAVING count(*) > 1;

-- Switch: Hostname je Mandant eindeutig machen
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT s.id, s."tenantId", s.hostname
    FROM "Switch" s
    WHERE s.id <> (
      SELECT min(o.id) FROM "Switch" o WHERE o."tenantId" = s."tenantId" AND o.hostname = s.hostname
    )
  LOOP
    UPDATE "Switch" SET hostname = r.hostname || '-' || r.id WHERE id = r.id;
    RAISE NOTICE 'Switch % (Mandant %): doppelter Hostname "%" umbenannt in "%"',
      r.id, r."tenantId", r.hostname, r.hostname || '-' || r.id;
  END LOOP;
END $$;

-- Outlet: Bezeichnung je Raum eindeutig machen (Dosen ohne Raum bleiben unberuehrt)
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT o.id, o."roomId", o.label
    FROM "Outlet" o
    WHERE o."roomId" IS NOT NULL
      AND o.id <> (
        SELECT min(x.id) FROM "Outlet" x WHERE x."roomId" = o."roomId" AND x.label = o.label
      )
  LOOP
    UPDATE "Outlet" SET label = r.label || '-' || r.id WHERE id = r.id;
    RAISE NOTICE 'Datendose % (Raum %): doppelte Bezeichnung "%" umbenannt in "%"',
      r.id, r."roomId", r.label, r.label || '-' || r.id;
  END LOOP;
END $$;

-- Subnet: doppelte CIDRs je Mandant muessen manuell bereinigt werden
DO $$
DECLARE
  conflicts TEXT;
BEGIN
  SELECT string_agg(format('Mandant %s: %s (%s x)', "tenantId", cidr, cnt), ', ')
    INTO conflicts
  FROM (
    SELECT "tenantId", cidr, count(*) AS cnt
    FROM "Subnet"
    GROUP BY "tenantId", cidr
    HAVING count(*) > 1
  ) d;
  IF conflicts IS NOT NULL THEN
    RAISE EXCEPTION 'Migration abgebrochen: doppelte Subnetz-CIDRs je Mandant gefunden (%). Bitte Duplikate in der IP-Verwaltung zusammenfuehren oder loeschen und die Migration erneut ausfuehren.', conflicts;
  END IF;
END $$;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "User_defaultTenantId_idx" ON "User"("defaultTenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Site_tenantId_idx" ON "Site"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Building_tenantId_idx" ON "Building"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Building_siteId_idx" ON "Building"("siteId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Floor_tenantId_idx" ON "Floor"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Floor_buildingId_idx" ON "Floor"("buildingId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Room_tenantId_idx" ON "Room"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Room_floorId_idx" ON "Room"("floorId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Rack_tenantId_idx" ON "Rack"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Rack_roomId_idx" ON "Rack"("roomId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "RackDeviceCategory_tenantId_idx" ON "RackDeviceCategory"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "RackDevice_tenantId_idx" ON "RackDevice"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "RackDevice_rackId_idx" ON "RackDevice"("rackId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "RackDevice_categoryId_idx" ON "RackDevice"("categoryId");

-- DropIndex: durch Subnet_tenantId_cidr_key (fuehrende Spalte tenantId) abgedeckt
DROP INDEX IF EXISTS "Subnet_tenantId_idx";

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Subnet_vlanId_idx" ON "Subnet"("vlanId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Subnet_tenantId_cidr_key" ON "Subnet"("tenantId", "cidr");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Switch_rackId_idx" ON "Switch"("rackId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Switch_tenantId_hostname_key" ON "Switch"("tenantId", "hostname");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Port_vlanId_idx" ON "Port"("vlanId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PatchPanel_tenantId_idx" ON "PatchPanel"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PatchPanel_rackId_idx" ON "PatchPanel"("rackId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Outlet_tenantId_idx" ON "Outlet"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Outlet_roomId_label_key" ON "Outlet"("roomId", "label");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Device_tenantId_idx" ON "Device"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Device_roomId_idx" ON "Device"("roomId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Device_outletId_idx" ON "Device"("outletId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Device_replacedById_idx" ON "Device"("replacedById");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AuditLog_userId_idx" ON "AuditLog"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PatchPlan_tenantId_idx" ON "PatchPlan"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PatchPlan_createdById_idx" ON "PatchPlan"("createdById");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PatchPlanItem_planId_idx" ON "PatchPlanItem"("planId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PatchPlanItem_switchPortId_idx" ON "PatchPlanItem"("switchPortId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PatchPlanItem_patchPanelPortId_idx" ON "PatchPlanItem"("patchPanelPortId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "TopologyScan_tenantId_idx" ON "TopologyScan"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "NeighborLink_tenantId_idx" ON "NeighborLink"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "NeighborLink_localSwitchId_idx" ON "NeighborLink"("localSwitchId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "NeighborLink_matchedSwitchId_idx" ON "NeighborLink"("matchedSwitchId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "NeighborLink_localPortId_idx" ON "NeighborLink"("localPortId");
