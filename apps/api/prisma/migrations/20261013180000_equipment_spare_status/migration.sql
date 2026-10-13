ALTER TYPE "DeviceStatus" ADD VALUE 'SPARE';
ALTER TABLE "EquipmentEndpoint" ADD CONSTRAINT "EquipmentEndpoint_source_group" CHECK (("sourceField" IS NULL AND "sourceIndex" IS NULL) OR ("sourceField" IS NOT NULL AND "sourceIndex" > 0));
