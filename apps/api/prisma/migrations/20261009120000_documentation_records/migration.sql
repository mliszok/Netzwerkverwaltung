CREATE TABLE "DocumentationRecord" (
 "id" SERIAL NOT NULL, "tenantId" INTEGER NOT NULL, "kind" TEXT NOT NULL, "objectId" INTEGER NOT NULL,
 "checkedAt" TIMESTAMP(3), "checkedById" INTEGER, "checkedFingerprint" TEXT,
 "exportedAt" TIMESTAMP(3), "exportedFingerprint" TEXT, "note" TEXT,
 CONSTRAINT "DocumentationRecord_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DocumentationRecord_tenantId_kind_objectId_key" ON "DocumentationRecord"("tenantId", "kind", "objectId");
CREATE INDEX "DocumentationRecord_checkedById_idx" ON "DocumentationRecord"("checkedById");
ALTER TABLE "DocumentationRecord" ADD CONSTRAINT "DocumentationRecord_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DocumentationRecord" ADD CONSTRAINT "DocumentationRecord_checkedById_fkey" FOREIGN KEY ("checkedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE TABLE "MaintenanceRecord" ("key" TEXT NOT NULL, "value" JSONB NOT NULL, "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "MaintenanceRecord_pkey" PRIMARY KEY ("key"));
