-- Correct existing ports, including an outlet at the far end of a panel link.
UPDATE "Port" p SET status = CASE
  WHEN p.mode = 'TRUNK' OR p."linkedPortId" IS NOT NULL OR EXISTS (SELECT 1 FROM "Port" peer WHERE peer."linkedPortId" = p.id) THEN 'UPLINK'::"PortStatus"
  WHEN EXISTS (SELECT 1 FROM "Device" d WHERE d."portId" = p.id)
    OR EXISTS (
      SELECT 1 FROM "PatchPanelPort" pp LEFT JOIN "PatchPanelPort" peer ON peer.id = pp."linkedPanelPortId" OR peer."linkedPanelPortId" = pp.id
      JOIN "Device" d ON d."outletId" = pp."outletId" OR d."outletId" = peer."outletId" WHERE pp.id = p."patchPanelPortId"
    ) OR EXISTS (
      SELECT 1 FROM "EquipmentEndpoint" e JOIN "EquipmentConnection" c ON c."aId" = e.id OR c."bId" = e.id WHERE e."portId" = p.id
    ) THEN 'ACTIVE'::"PortStatus"
  WHEN p."patchPanelPortId" IS NOT NULL THEN 'PATCHED'::"PortStatus"
  ELSE 'FREE'::"PortStatus" END
WHERE p.status NOT IN ('ERROR', 'RESERVED');

-- Native connection cleanup runs before deleting equipment links. It must
-- distinguish an empty patch connection from a device-backed connection too.
CREATE OR REPLACE FUNCTION equipment_connection_deleted() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE aid integer; bid integer;
BEGIN
  SELECT "portId" INTO aid FROM "EquipmentEndpoint" WHERE id = OLD."aId";
  SELECT "portId" INTO bid FROM "EquipmentEndpoint" WHERE id = OLD."bId";
  UPDATE "Port" p SET
    "linkedPortId" = CASE WHEN p."linkedPortId" IN (aid, bid) THEN NULL ELSE p."linkedPortId" END,
    mode = CASE WHEN p."linkedPortId" IN (aid, bid) THEN 'ACCESS'::"PortMode" ELSE p.mode END,
    status = CASE
      WHEN EXISTS (SELECT 1 FROM "Device" d WHERE d."portId" = p.id)
        OR EXISTS (SELECT 1 FROM "PatchPanelPort" pp LEFT JOIN "PatchPanelPort" peer ON peer.id = pp."linkedPanelPortId" OR peer."linkedPanelPortId" = pp.id
          JOIN "Device" d ON d."outletId" = pp."outletId" OR d."outletId" = peer."outletId" WHERE pp.id = p."patchPanelPortId") THEN 'ACTIVE'::"PortStatus"
      WHEN p."linkedPortId" IS NOT NULL AND p."linkedPortId" NOT IN (aid, bid) THEN 'UPLINK'::"PortStatus"
      WHEN p."patchPanelPortId" IS NOT NULL THEN 'PATCHED'::"PortStatus"
      ELSE 'FREE'::"PortStatus" END,
    "updatedAt" = CURRENT_TIMESTAMP
  WHERE p.id IN (aid, bid);
  RETURN OLD;
END $$;
