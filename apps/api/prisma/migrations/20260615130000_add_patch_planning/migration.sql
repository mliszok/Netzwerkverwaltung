-- Optionales Tool "Patchplanung" pro Mandant
ALTER TABLE "Tenant" ADD COLUMN "patchPlanningEnabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateEnum
CREATE TYPE "PatchPlanStatus" AS ENUM ('DRAFT', 'APPROVED', 'IMPLEMENTED');
CREATE TYPE "PatchPlanAction" AS ENUM ('CONNECT', 'DISCONNECT');

-- CreateTable
CREATE TABLE "PatchPlan" (
    "id" SERIAL NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" "PatchPlanStatus" NOT NULL DEFAULT 'DRAFT',
    "tenantId" INTEGER NOT NULL,
    "createdById" INTEGER,
    "approvedAt" TIMESTAMP(3),
    "implementedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PatchPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PatchPlanItem" (
    "id" SERIAL NOT NULL,
    "planId" INTEGER NOT NULL,
    "action" "PatchPlanAction" NOT NULL DEFAULT 'CONNECT',
    "switchPortId" INTEGER NOT NULL,
    "patchPanelPortId" INTEGER,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PatchPlanItem_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "PatchPlan" ADD CONSTRAINT "PatchPlan_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PatchPlan" ADD CONSTRAINT "PatchPlan_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PatchPlanItem" ADD CONSTRAINT "PatchPlanItem_planId_fkey" FOREIGN KEY ("planId") REFERENCES "PatchPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PatchPlanItem" ADD CONSTRAINT "PatchPlanItem_switchPortId_fkey" FOREIGN KEY ("switchPortId") REFERENCES "Port"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PatchPlanItem" ADD CONSTRAINT "PatchPlanItem_patchPanelPortId_fkey" FOREIGN KEY ("patchPanelPortId") REFERENCES "PatchPanelPort"("id") ON DELETE SET NULL ON UPDATE CASCADE;
