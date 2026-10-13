CREATE TABLE "FloorPlan" (
  "id" SERIAL NOT NULL, "tenantId" INTEGER NOT NULL, "floorId" INTEGER NOT NULL,
  "name" TEXT NOT NULL, "fileName" TEXT NOT NULL, "contentType" TEXT NOT NULL,
  "content" TEXT NOT NULL, "preview" TEXT NOT NULL, "page" INTEGER NOT NULL,
  "width" INTEGER NOT NULL, "height" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FloorPlan_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "FloorPlanArea" (
  "id" SERIAL NOT NULL, "planId" INTEGER NOT NULL, "roomId" INTEGER NOT NULL,
  "x" DOUBLE PRECISION NOT NULL, "y" DOUBLE PRECISION NOT NULL,
  "width" DOUBLE PRECISION NOT NULL, "height" DOUBLE PRECISION NOT NULL,
  CONSTRAINT "FloorPlanArea_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FloorPlanArea_bounds" CHECK ("x" >= 0 AND "y" >= 0 AND "width" > 0 AND "height" > 0 AND "x" + "width" <= 1.000001 AND "y" + "height" <= 1.000001)
);
CREATE INDEX "FloorPlan_tenantId_floorId_createdAt_idx" ON "FloorPlan"("tenantId", "floorId", "createdAt");
CREATE INDEX "FloorPlan_floorId_idx" ON "FloorPlan"("floorId");
CREATE UNIQUE INDEX "FloorPlanArea_planId_roomId_key" ON "FloorPlanArea"("planId", "roomId");
CREATE INDEX "FloorPlanArea_roomId_idx" ON "FloorPlanArea"("roomId");
ALTER TABLE "FloorPlan" ADD CONSTRAINT "FloorPlan_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FloorPlan" ADD CONSTRAINT "FloorPlan_floorId_fkey" FOREIGN KEY ("floorId") REFERENCES "Floor"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FloorPlanArea" ADD CONSTRAINT "FloorPlanArea_planId_fkey" FOREIGN KEY ("planId") REFERENCES "FloorPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FloorPlanArea" ADD CONSTRAINT "FloorPlanArea_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE CASCADE ON UPDATE CASCADE;
