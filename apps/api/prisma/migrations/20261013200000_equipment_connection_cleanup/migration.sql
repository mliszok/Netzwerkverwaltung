-- Native inventory deletions and legacy unlink operations must also release
-- the native network ports used by equipment connections.
CREATE FUNCTION equipment_connection_deleted() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE aid integer; bid integer;
BEGIN
  SELECT "portId" INTO aid FROM "EquipmentEndpoint" WHERE id = OLD."aId";
  SELECT "portId" INTO bid FROM "EquipmentEndpoint" WHERE id = OLD."bId";
  UPDATE "Port" p SET
    "linkedPortId" = CASE WHEN p."linkedPortId" IN (aid, bid) THEN NULL ELSE p."linkedPortId" END,
    mode = CASE WHEN p."linkedPortId" IN (aid, bid) THEN 'ACCESS'::"PortMode" ELSE p.mode END,
    status = CASE
      WHEN p."patchPanelPortId" IS NOT NULL OR EXISTS (SELECT 1 FROM "Device" d WHERE d."portId" = p.id) THEN 'ACTIVE'::"PortStatus"
      WHEN p."linkedPortId" IS NOT NULL AND p."linkedPortId" NOT IN (aid, bid) THEN 'UPLINK'::"PortStatus"
      ELSE 'FREE'::"PortStatus" END,
    "updatedAt" = CURRENT_TIMESTAMP
  WHERE p.id IN (aid, bid);
  RETURN OLD;
END $$;
CREATE TRIGGER equipment_connection_deleted BEFORE DELETE ON "EquipmentConnection"
  FOR EACH ROW EXECUTE FUNCTION equipment_connection_deleted();

CREATE FUNCTION equipment_endpoint_deleted() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM "EquipmentConnection" WHERE "aId" = OLD.id OR "bId" = OLD.id;
  RETURN OLD;
END $$;
CREATE TRIGGER equipment_endpoint_deleted BEFORE DELETE ON "EquipmentEndpoint"
  FOR EACH ROW EXECUTE FUNCTION equipment_endpoint_deleted();
