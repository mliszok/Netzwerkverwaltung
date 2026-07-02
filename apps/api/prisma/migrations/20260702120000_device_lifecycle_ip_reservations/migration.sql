-- Geraete-Lifecycle: Status + Inventar-/Lifecycle-Metadaten am Endgeraet,
-- inkl. Selbst-Relation "ersetzt durch" (Nachfolgegeraet).
CREATE TYPE "DeviceStatus" AS ENUM ('PLANNED', 'ACTIVE', 'MAINTENANCE', 'DEFECTIVE', 'REPLACED', 'RETIRED');

ALTER TABLE "Device" ADD COLUMN "status" "DeviceStatus" NOT NULL DEFAULT 'ACTIVE';
ALTER TABLE "Device" ADD COLUMN "serialNumber" TEXT;
ALTER TABLE "Device" ADD COLUMN "commissionedAt" TIMESTAMP(3);
ALTER TABLE "Device" ADD COLUMN "decommissionedAt" TIMESTAMP(3);
ALTER TABLE "Device" ADD COLUMN "warrantyUntil" TIMESTAMP(3);
ALTER TABLE "Device" ADD COLUMN "replacedById" INTEGER;

ALTER TABLE "Device"
  ADD CONSTRAINT "Device_replacedById_fkey"
  FOREIGN KEY ("replacedById") REFERENCES "Device"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- IP-Reservierungen: fest vorgemerkte Adressen je Mandant.
CREATE TABLE "IpReservation" (
    "id" SERIAL NOT NULL,
    "ipAddress" TEXT NOT NULL,
    "hostname" TEXT,
    "description" TEXT,
    "tenantId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IpReservation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "IpReservation_tenantId_ipAddress_key" ON "IpReservation"("tenantId", "ipAddress");

ALTER TABLE "IpReservation"
  ADD CONSTRAINT "IpReservation_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
