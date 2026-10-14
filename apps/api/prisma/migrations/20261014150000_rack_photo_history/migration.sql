ALTER TABLE "Rack" ADD COLUMN "photoRevision" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Rack" ADD COLUMN "activePhotoId" INTEGER;
DROP INDEX "RackPhoto_rackId_key";
ALTER TABLE "RackPhoto" ADD COLUMN "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "capturedAt" TIMESTAMP(3), ADD COLUMN "uploadedByName" TEXT, ADD COLUMN "comment" TEXT,
  ADD COLUMN "baselineRevision" INTEGER, ADD COLUMN "checkedRevision" INTEGER, ADD COLUMN "checkedAt" TIMESTAMP(3), ADD COLUMN "checkedByName" TEXT;
-- The old timestamp is the last upload, never evidence of the capture date.
UPDATE "RackPhoto" SET "uploadedAt" = "updatedAt", "baselineRevision" = 0;
UPDATE "Rack" SET "activePhotoId" = p.id FROM "RackPhoto" p WHERE p."rackId" = "Rack".id;
CREATE UNIQUE INDEX "Rack_activePhotoId_key" ON "Rack"("activePhotoId");
CREATE INDEX "RackPhoto_rackId_id_idx" ON "RackPhoto"("rackId", "id");
ALTER TABLE "Rack" ADD CONSTRAINT "Rack_activePhotoId_fkey" FOREIGN KEY ("activePhotoId") REFERENCES "RackPhoto"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE TABLE "RackPhotoCheck" (
  "id" SERIAL PRIMARY KEY, "photoId" INTEGER NOT NULL, "revision" INTEGER NOT NULL,
  "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "checkedByName" TEXT, "note" TEXT,
  CONSTRAINT "RackPhotoCheck_photoId_fkey" FOREIGN KEY ("photoId") REFERENCES "RackPhoto"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "RackPhotoCheck_photoId_id_idx" ON "RackPhotoCheck"("photoId", "id");
CREATE TABLE "RackPhotoChange" (
  "id" SERIAL PRIMARY KEY, "rackId" INTEGER NOT NULL, "revision" INTEGER NOT NULL,
  "objectType" TEXT NOT NULL, "objectId" INTEGER NOT NULL, "objectName" TEXT NOT NULL, "action" TEXT NOT NULL,
  "oldValue" JSONB, "newValue" JSONB, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RackPhotoChange_rackId_fkey" FOREIGN KEY ("rackId") REFERENCES "Rack"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "RackPhotoChange_rackId_revision_key" ON "RackPhotoChange"("rackId", "revision");
CREATE INDEX "RackPhotoChange_rackId_id_idx" ON "RackPhotoChange"("rackId", "id");

-- Capture physical changes in the same transaction, including bulk writes,
-- imports, patch plans and deletes. Configuration/status columns are excluded.
CREATE OR REPLACE FUNCTION nv_photo_reference_label(field text, ref integer) RETURNS text LANGUAGE plpgsql AS $$
DECLARE label text;
BEGIN
  IF field = 'rackId' THEN SELECT name INTO label FROM "Rack" WHERE id = ref;
  ELSIF field = 'roomId' THEN SELECT name INTO label FROM "Room" WHERE id = ref;
  ELSIF field IN ('patchPanelPortId', 'linkedPanelPortId') THEN SELECT p.name || ' / Port ' || pp.number INTO label FROM "PatchPanelPort" pp JOIN "PatchPanel" p ON p.id = pp."patchPanelId" WHERE pp.id = ref;
  ELSIF field IN ('linkedPortId', 'portId') THEN SELECT s.hostname || ' / ' || p.name INTO label FROM "Port" p JOIN "Switch" s ON s.id = p."switchId" WHERE p.id = ref;
  ELSIF field = 'outletId' THEN SELECT o.label || COALESCE(' / ' || r.name, '') INTO label FROM "Outlet" o LEFT JOIN "Room" r ON r.id = o."roomId" WHERE o.id = ref;
  ELSIF field = 'categoryId' THEN SELECT name INTO label FROM "RackDeviceCategory" WHERE id = ref;
  ELSIF field IN ('aId', 'bId') THEN SELECT COALESCE(s.hostname, d.name, g.name, 'Gerät') || ' / ' || e.name INTO label FROM "EquipmentEndpoint" e JOIN "EquipmentProfile" ep ON ep.id = e."profileId" LEFT JOIN "Switch" s ON s.id = ep."switchId" LEFT JOIN "RackDevice" d ON d.id = ep."rackDeviceId" LEFT JOIN "Device" g ON g.id = ep."deviceId" WHERE e.id = ref;
  END IF;
  RETURN label;
END;
$$;
CREATE OR REPLACE FUNCTION nv_rack_photo_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  before_row jsonb := CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE to_jsonb(OLD) END;
  after_row jsonb := CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE to_jsonb(NEW) END;
  before_value jsonb := NULL; after_value jsonb := NULL;
  row_value jsonb; source jsonb; field text; rid integer; rev integer; oid integer; label text;
  rack_ids integer[] := '{}';
BEGIN
  IF current_setting('nv.rack_photo_restore', true) = 'on' THEN RETURN NULL; END IF;
  FOREACH field IN ARRAY string_to_array(TG_ARGV[0], ',') LOOP
    IF before_row IS NOT NULL THEN before_value := COALESCE(before_value, '{}') || jsonb_build_object(field, before_row -> field); END IF;
    IF after_row IS NOT NULL THEN after_value := COALESCE(after_value, '{}') || jsonb_build_object(field, after_row -> field); END IF;
  END LOOP;
  IF TG_OP = 'UPDATE' AND before_value = after_value THEN RETURN NULL; END IF;
  -- An automatically discovered uplink must not request a new photo.
  IF TG_TABLE_NAME = 'Port' AND TG_OP = 'UPDATE'
     AND after_row ->> 'linkDiscoverySource' = 'LLDP'
     AND before_row -> 'patchPanelPortId' IS NOT DISTINCT FROM after_row -> 'patchPanelPortId'
     AND before_row -> 'medium' IS NOT DISTINCT FROM after_row -> 'medium' THEN RETURN NULL; END IF;
  row_value := COALESCE(after_row, before_row); oid := (row_value ->> 'id')::integer;
  FOREACH field IN ARRAY ARRAY['rackId', 'roomId', 'patchPanelPortId', 'linkedPanelPortId', 'linkedPortId', 'portId', 'outletId', 'categoryId', 'aId', 'bId'] LOOP
    IF before_value ? field AND before_value ->> field IS NOT NULL THEN before_value := before_value || jsonb_build_object(field || 'Label', nv_photo_reference_label(field, (before_value ->> field)::integer)); END IF;
    IF after_value ? field AND after_value ->> field IS NOT NULL THEN after_value := after_value || jsonb_build_object(field || 'Label', nv_photo_reference_label(field, (after_value ->> field)::integer)); END IF;
  END LOOP;
  label := COALESCE(row_value ->> 'hostname', row_value ->> 'name', row_value ->> 'number', oid::text);
  FOREACH source IN ARRAY ARRAY[before_row, after_row] LOOP
    IF source IS NULL THEN CONTINUE; END IF;
    IF TG_TABLE_NAME = 'Rack' THEN rack_ids := array_append(rack_ids, oid);
    ELSIF TG_TABLE_NAME IN ('Switch', 'PatchPanel', 'RackDevice') THEN
      rack_ids := array_append(rack_ids, (source ->> 'rackId')::integer);
    ELSIF TG_TABLE_NAME = 'Port' THEN
      SELECT "rackId", hostname || ' / ' || (source ->> 'name') INTO rid, label FROM "Switch" WHERE id = (source ->> 'switchId')::integer;
      rack_ids := array_append(rack_ids, rid);
      SELECT p."rackId" INTO rid FROM "PatchPanelPort" pp JOIN "PatchPanel" p ON p.id = pp."patchPanelId" WHERE pp.id = (source ->> 'patchPanelPortId')::integer;
      rack_ids := array_append(rack_ids, rid);
      SELECT s."rackId" INTO rid FROM "Port" p JOIN "Switch" s ON s.id = p."switchId" WHERE p.id = (source ->> 'linkedPortId')::integer;
      rack_ids := array_append(rack_ids, rid);
    ELSIF TG_TABLE_NAME = 'PatchPanelPort' THEN
      SELECT "rackId", name || ' / Port ' || (source ->> 'number') INTO rid, label FROM "PatchPanel" WHERE id = (source ->> 'patchPanelId')::integer;
      rack_ids := array_append(rack_ids, rid);
      SELECT p."rackId" INTO rid FROM "PatchPanelPort" pp JOIN "PatchPanel" p ON p.id = pp."patchPanelId" WHERE pp.id = (source ->> 'linkedPanelPortId')::integer;
      rack_ids := array_append(rack_ids, rid);
    ELSIF TG_TABLE_NAME = 'Device' THEN
      SELECT s."rackId" INTO rid FROM "Port" p JOIN "Switch" s ON s.id = p."switchId" WHERE p.id = (source ->> 'portId')::integer;
      rack_ids := array_append(rack_ids, rid);
    ELSIF TG_TABLE_NAME = 'EquipmentConnection' THEN
      FOREACH field IN ARRAY ARRAY['aId', 'bId'] LOOP
        SELECT COALESCE(s."rackId", d."rackId") INTO rid FROM "EquipmentEndpoint" e JOIN "EquipmentProfile" ep ON ep.id = e."profileId"
          LEFT JOIN "Switch" s ON s.id = ep."switchId" LEFT JOIN "RackDevice" d ON d.id = ep."rackDeviceId" WHERE e.id = (source ->> field)::integer;
        rack_ids := array_append(rack_ids, rid);
      END LOOP;
      label := 'Geräteverbindung #' || oid;
    END IF;
  END LOOP;
  -- Sorted locks keep moves between racks deterministic. Deleting a rack skips
  -- its cascaded children because the parent no longer exists.
  FOR rid IN SELECT DISTINCT x FROM unnest(rack_ids) x WHERE x IS NOT NULL ORDER BY x LOOP
    UPDATE "Rack" SET "photoRevision" = "photoRevision" + 1 WHERE id = rid RETURNING "photoRevision" INTO rev;
    IF FOUND THEN
      INSERT INTO "RackPhotoChange" ("rackId", revision, "objectType", "objectId", "objectName", action, "oldValue", "newValue")
        VALUES (rid, rev, TG_TABLE_NAME, oid, COALESCE(label, oid::text), TG_OP, before_value, after_value);
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$;
CREATE TRIGGER rack_photo_physical_change AFTER UPDATE ON "Rack" FOR EACH ROW EXECUTE FUNCTION nv_rack_photo_change('heightUnits,roomId');
CREATE TRIGGER switch_photo_physical_change AFTER INSERT OR UPDATE OR DELETE ON "Switch" FOR EACH ROW EXECUTE FUNCTION nv_rack_photo_change('rackId,rackPosition,rackUnits,vendor,model,serialNumber,portCount,kind');
CREATE TRIGGER panel_photo_physical_change AFTER INSERT OR UPDATE OR DELETE ON "PatchPanel" FOR EACH ROW EXECUTE FUNCTION nv_rack_photo_change('rackId,rackPosition,rackUnits,medium,portCount');
CREATE TRIGGER rackdevice_photo_physical_change AFTER INSERT OR UPDATE OR DELETE ON "RackDevice" FOR EACH ROW EXECUTE FUNCTION nv_rack_photo_change('rackId,rackPosition,rackUnits,vendor,model,serialNumber,categoryId');
CREATE TRIGGER port_photo_physical_change AFTER UPDATE ON "Port" FOR EACH ROW EXECUTE FUNCTION nv_rack_photo_change('patchPanelPortId,linkedPortId,medium');
CREATE TRIGGER panelport_photo_physical_change AFTER UPDATE ON "PatchPanelPort" FOR EACH ROW EXECUTE FUNCTION nv_rack_photo_change('outletId,linkedPanelPortId');
CREATE TRIGGER device_photo_physical_change AFTER INSERT OR UPDATE OR DELETE ON "Device" FOR EACH ROW EXECUTE FUNCTION nv_rack_photo_change('portId');
CREATE TRIGGER equipmentconnection_photo_physical_change AFTER INSERT OR UPDATE OR DELETE ON "EquipmentConnection" FOR EACH ROW EXECUTE FUNCTION nv_rack_photo_change('aId,bId');
