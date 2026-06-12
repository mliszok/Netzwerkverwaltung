-- CreateTable
CREATE TABLE "Tenant" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Tenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserTenant" (
    "userId" INTEGER NOT NULL,
    "tenantId" INTEGER NOT NULL,

    CONSTRAINT "UserTenant_pkey" PRIMARY KEY ("userId","tenantId")
);

-- CreateIndex
CREATE UNIQUE INDEX "Tenant_name_key" ON "Tenant"("name");

-- Standard-Mandant fuer bestehende Daten anlegen
INSERT INTO "Tenant" ("name","updatedAt") VALUES ('Standard-Mandant', CURRENT_TIMESTAMP);

-- AlterTable: tenantId zunaechst nullable hinzufuegen (Backfill folgt)
ALTER TABLE "Site" ADD COLUMN "tenantId" INTEGER;
ALTER TABLE "Building" ADD COLUMN "tenantId" INTEGER;
ALTER TABLE "Floor" ADD COLUMN "tenantId" INTEGER;
ALTER TABLE "Room" ADD COLUMN "tenantId" INTEGER;
ALTER TABLE "Rack" ADD COLUMN "tenantId" INTEGER;
ALTER TABLE "Vlan" ADD COLUMN "tenantId" INTEGER;
ALTER TABLE "Switch" ADD COLUMN "tenantId" INTEGER;
ALTER TABLE "PatchPanel" ADD COLUMN "tenantId" INTEGER;
ALTER TABLE "Outlet" ADD COLUMN "tenantId" INTEGER;
ALTER TABLE "Device" ADD COLUMN "tenantId" INTEGER;

-- Bestehende Daten dem Standard-Mandanten zuordnen und alle Benutzer ihm zuweisen
DO $$
DECLARE t INTEGER;
BEGIN
  SELECT id INTO t FROM "Tenant" ORDER BY id LIMIT 1;
  UPDATE "Site" SET "tenantId" = t WHERE "tenantId" IS NULL;
  UPDATE "Building" SET "tenantId" = t WHERE "tenantId" IS NULL;
  UPDATE "Floor" SET "tenantId" = t WHERE "tenantId" IS NULL;
  UPDATE "Room" SET "tenantId" = t WHERE "tenantId" IS NULL;
  UPDATE "Rack" SET "tenantId" = t WHERE "tenantId" IS NULL;
  UPDATE "Vlan" SET "tenantId" = t WHERE "tenantId" IS NULL;
  UPDATE "Switch" SET "tenantId" = t WHERE "tenantId" IS NULL;
  UPDATE "PatchPanel" SET "tenantId" = t WHERE "tenantId" IS NULL;
  UPDATE "Outlet" SET "tenantId" = t WHERE "tenantId" IS NULL;
  UPDATE "Device" SET "tenantId" = t WHERE "tenantId" IS NULL;
  INSERT INTO "UserTenant" ("userId","tenantId") SELECT id, t FROM "User";
END $$;

-- NOT NULL erzwingen, nachdem alle Zeilen befuellt sind
ALTER TABLE "Site" ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "Building" ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "Floor" ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "Room" ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "Rack" ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "Vlan" ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "Switch" ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "PatchPanel" ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "Outlet" ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "Device" ALTER COLUMN "tenantId" SET NOT NULL;

-- Vlan: globale VLAN-ID-Eindeutigkeit durch mandantenweite ersetzen
DROP INDEX "Vlan_vlanId_key";
CREATE UNIQUE INDEX "Vlan_tenantId_vlanId_key" ON "Vlan"("tenantId", "vlanId");

-- AddForeignKey
ALTER TABLE "UserTenant" ADD CONSTRAINT "UserTenant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserTenant" ADD CONSTRAINT "UserTenant_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Site" ADD CONSTRAINT "Site_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Building" ADD CONSTRAINT "Building_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Floor" ADD CONSTRAINT "Floor_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Room" ADD CONSTRAINT "Room_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Rack" ADD CONSTRAINT "Rack_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Vlan" ADD CONSTRAINT "Vlan_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Switch" ADD CONSTRAINT "Switch_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PatchPanel" ADD CONSTRAINT "PatchPanel_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Outlet" ADD CONSTRAINT "Outlet_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Device" ADD CONSTRAINT "Device_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
