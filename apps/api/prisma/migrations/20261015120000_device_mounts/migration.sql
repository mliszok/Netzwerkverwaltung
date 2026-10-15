ALTER TABLE "EquipmentProfile" ADD COLUMN "rackId" INTEGER,
  ADD COLUMN "rackPosition" INTEGER, ADD COLUMN "rackUnits" INTEGER NOT NULL DEFAULT 1;
CREATE INDEX "EquipmentProfile_rackId_idx" ON "EquipmentProfile"("rackId");
ALTER TABLE "EquipmentProfile" ADD CONSTRAINT "EquipmentProfile_rackId_fkey"
  FOREIGN KEY ("rackId") REFERENCES "Rack"("id") ON DELETE SET NULL ON UPDATE CASCADE;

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
      SELECT ep."rackId" INTO rid FROM "EquipmentProfile" ep WHERE ep."deviceId" = oid;
      rack_ids := array_append(rack_ids, rid);
      SELECT s."rackId" INTO rid FROM "Port" p JOIN "Switch" s ON s.id = p."switchId" WHERE p.id = (source ->> 'portId')::integer;
      rack_ids := array_append(rack_ids, rid);
    ELSIF TG_TABLE_NAME = 'EquipmentConnection' THEN
      FOREACH field IN ARRAY ARRAY['aId', 'bId'] LOOP
        SELECT COALESCE(s."rackId", d."rackId", ep."rackId") INTO rid FROM "EquipmentEndpoint" e JOIN "EquipmentProfile" ep ON ep.id = e."profileId"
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

DROP TRIGGER device_photo_physical_change ON "Device";
CREATE TRIGGER device_photo_physical_change AFTER INSERT OR UPDATE OR DELETE ON "Device" FOR EACH ROW EXECUTE FUNCTION nv_rack_photo_change('portId,vendor,model,serialNumber');
CREATE OR REPLACE FUNCTION nv_endpoint_mount_photo_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE before_row jsonb := CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE to_jsonb(OLD) END;
  after_row jsonb := CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE to_jsonb(NEW) END;
  source jsonb := COALESCE(after_row,before_row); rid integer; rev integer; label text;
  before_value jsonb; after_value jsonb;
BEGIN
  IF current_setting('nv.rack_photo_restore', true) = 'on' OR source->>'deviceId' IS NULL THEN RETURN NULL; END IF;
  IF before_row IS NOT NULL THEN before_value := jsonb_build_object('rackId', before_row->'rackId', 'rackPosition',before_row->'rackPosition','rackUnits',before_row->'rackUnits'); END IF;
  IF after_row IS NOT NULL THEN after_value := jsonb_build_object('rackId', after_row->'rackId', 'rackPosition',after_row->'rackPosition','rackUnits',after_row->'rackUnits'); END IF;
  IF TG_OP = 'UPDATE' AND before_value = after_value THEN RETURN NULL; END IF;
  SELECT name INTO label FROM "Device" WHERE id = (source->>'deviceId')::integer;
  FOR rid IN SELECT DISTINCT x FROM unnest(ARRAY[(before_row->>'rackId')::integer,(after_row->>'rackId')::integer]) x WHERE x IS NOT NULL ORDER BY x LOOP
    UPDATE "Rack" SET "photoRevision"="photoRevision"+1 WHERE id=rid RETURNING "photoRevision" INTO rev;
    IF FOUND THEN INSERT INTO "RackPhotoChange" ("rackId",revision,"objectType","objectId","objectName",action,"oldValue","newValue") VALUES (rid,rev,'Device',(source->>'deviceId')::integer,COALESCE(label,source->'values'->>'name','Endgerät'),TG_OP,before_value,after_value); END IF;
  END LOOP;
  RETURN NULL;
END; $$;
CREATE TRIGGER endpoint_mount_photo_change AFTER INSERT OR UPDATE OR DELETE ON "EquipmentProfile" FOR EACH ROW EXECUTE FUNCTION nv_endpoint_mount_photo_change();
UPDATE "EquipmentTypeDefinition" SET archived = true WHERE builtin = true AND key IN ('rack-server','rack-storage');
UPDATE "EquipmentTypeDefinition" SET fields = fields || '[{"key":"sfpPortCount","label":"Davon SFP-Ports","kind":"number","section":"Anschlüsse","integer":true,"min":0,"max":512,"defaultValue":0,"binding":"sfpPortCount"}]'::jsonb WHERE builtin = true AND target = 'switch' AND NOT fields @> '[{"key":"sfpPortCount"}]'::jsonb;
UPDATE "EquipmentTypeDefinition" SET fields = fields || '[{"key":"wanPortCount","label":"WAN-Ports (SD-RED)","kind":"number","section":"Anschlüsse","integer":true,"min":0,"max":16,"defaultValue":1,"binding":"wanPortCount"}]'::jsonb WHERE builtin = true AND key = 'sd-red' AND NOT fields @> '[{"key":"wanPortCount"}]'::jsonb;
