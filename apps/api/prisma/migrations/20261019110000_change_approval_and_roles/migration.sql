ALTER TYPE "Role" ADD VALUE 'SITE_ADMIN';
ALTER TYPE "Role" ADD VALUE 'AUDITOR';
ALTER TYPE "Role" ADD VALUE 'EXPORTER';
ALTER TABLE "User" ADD COLUMN "managedSiteIds" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];
ALTER TABLE "Tenant" ADD COLUMN "changeApprovalEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Tenant" ADD COLUMN "documentationRevision" INTEGER NOT NULL DEFAULT 0;
CREATE TABLE "ChangeRequest" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "createdById" INTEGER REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "creatorName" TEXT NOT NULL,
  "approvedById" INTEGER REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "approverName" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "method" TEXT NOT NULL,
  "path" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "decisionNote" TEXT,
  "summary" JSONB NOT NULL,
  "payloadEnc" TEXT NOT NULL,
  "requestHash" TEXT NOT NULL,
  "revision" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "decidedAt" TIMESTAMP(3),
  "executedAt" TIMESTAMP(3)
);
CREATE INDEX "ChangeRequest_tenantId_status_createdAt_idx" ON "ChangeRequest"("tenantId","status","createdAt");
CREATE INDEX "ChangeRequest_createdById_idx" ON "ChangeRequest"("createdById");
CREATE INDEX "ChangeRequest_approvedById_idx" ON "ChangeRequest"("approvedById");
