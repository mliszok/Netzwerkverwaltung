-- Sonstige Rack-Geräte (Firewall, USV, ...) mit farbigen Kategorien je Mandant.

-- CreateTable
CREATE TABLE "RackDeviceCategory" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT '#607d8b',
    "isBuiltin" BOOLEAN NOT NULL DEFAULT false,
    "tenantId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RackDeviceCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RackDevice" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "categoryId" INTEGER NOT NULL,
    "rackId" INTEGER,
    "rackPosition" INTEGER,
    "rackUnits" INTEGER NOT NULL DEFAULT 1,
    "managementIp" TEXT,
    "serialNumber" TEXT,
    "description" TEXT,
    "tenantId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RackDevice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RackDeviceCategory_tenantId_idx" ON "RackDeviceCategory"("tenantId");
CREATE INDEX "RackDevice_tenantId_idx" ON "RackDevice"("tenantId");
CREATE INDEX "RackDevice_rackId_idx" ON "RackDevice"("rackId");

-- AddForeignKey
ALTER TABLE "RackDeviceCategory" ADD CONSTRAINT "RackDeviceCategory_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RackDevice" ADD CONSTRAINT "RackDevice_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "RackDeviceCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RackDevice" ADD CONSTRAINT "RackDevice_rackId_fkey" FOREIGN KEY ("rackId") REFERENCES "Rack"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "RackDevice" ADD CONSTRAINT "RackDevice_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Standard-Kategorien für jeden bestehenden Mandanten anlegen (isBuiltin = true).
INSERT INTO "RackDeviceCategory" ("name", "color", "isBuiltin", "tenantId", "createdAt", "updatedAt")
SELECT v.name, v.color, true, t.id, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Tenant" t
CROSS JOIN (VALUES
    ('Firewall', '#c62828'),
    ('Router', '#6a1b9a'),
    ('USV', '#2e7d32'),
    ('Server', '#00838f'),
    ('Storage/NAS', '#5d4037'),
    ('KVM/Konsole', '#455a64'),
    ('Fachboden', '#757575'),
    ('Blende', '#9e9e9e'),
    ('Kabelmanagement', '#546e7a'),
    ('Sonstiges', '#607d8b')
) AS v(name, color);
