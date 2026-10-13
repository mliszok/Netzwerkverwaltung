ALTER TABLE "EquipmentEndpoint" ADD COLUMN "sourceField" TEXT, ADD COLUMN "sourceIndex" INTEGER;
CREATE UNIQUE INDEX "EquipmentEndpoint_profileId_sourceField_sourceIndex_key" ON "EquipmentEndpoint"("profileId", "sourceField", "sourceIndex");

-- Gelöschte Objekte hinterlassen keine verwaisten Zuordnungen in Zusatzfeldern.
CREATE FUNCTION equipment_remove_reference(data jsonb, object_kind text, object_id integer) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE result jsonb; item record;
BEGIN
  IF jsonb_typeof(data) = 'object' THEN
    IF data->>'kind' = object_kind AND data->>'id' = object_id::text THEN RETURN 'null'::jsonb; END IF;
    result := '{}'::jsonb;
    FOR item IN SELECT key, value FROM jsonb_each(data) LOOP
      result := result || jsonb_build_object(item.key, equipment_remove_reference(item.value, object_kind, object_id));
    END LOOP;
    RETURN result;
  ELSIF jsonb_typeof(data) = 'array' THEN
    SELECT coalesce(jsonb_agg(equipment_remove_reference(value, object_kind, object_id)), '[]'::jsonb) INTO result FROM jsonb_array_elements(data);
    RETURN result;
  END IF;
  RETURN data;
END $$;
CREATE FUNCTION equipment_reference_deleted() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "EquipmentProfile" SET "values" = equipment_remove_reference("values", TG_ARGV[0], OLD.id), "updatedAt" = clock_timestamp()
  WHERE "tenantId" = OLD."tenantId" AND "values" IS DISTINCT FROM equipment_remove_reference("values", TG_ARGV[0], OLD.id);
  RETURN OLD;
END $$;
CREATE TRIGGER equipment_switch_deleted AFTER DELETE ON "Switch" FOR EACH ROW EXECUTE FUNCTION equipment_reference_deleted('switch');
CREATE TRIGGER equipment_rackdevice_deleted AFTER DELETE ON "RackDevice" FOR EACH ROW EXECUTE FUNCTION equipment_reference_deleted('rackdevice');
CREATE TRIGGER equipment_device_deleted AFTER DELETE ON "Device" FOR EACH ROW EXECUTE FUNCTION equipment_reference_deleted('device');
CREATE TRIGGER equipment_room_deleted AFTER DELETE ON "Room" FOR EACH ROW EXECUTE FUNCTION equipment_reference_deleted('room');
CREATE TRIGGER equipment_rack_deleted AFTER DELETE ON "Rack" FOR EACH ROW EXECUTE FUNCTION equipment_reference_deleted('rack');
