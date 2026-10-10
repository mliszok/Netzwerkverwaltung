CREATE TABLE "DocumentationEvent" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "kind" TEXT NOT NULL,
  "objectId" INTEGER NOT NULL,
  "objectName" TEXT NOT NULL,
  "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "checkedByName" TEXT,
  "fingerprint" TEXT NOT NULL,
  "note" TEXT
);
CREATE INDEX "DocumentationEvent_tenantId_kind_objectId_checkedAt_idx" ON "DocumentationEvent"("tenantId", "kind", "objectId", "checkedAt");
CREATE TABLE "WalkthroughDraft" (
  "id" SERIAL PRIMARY KEY,
  "tenantId" INTEGER NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "roomId" INTEGER NOT NULL REFERENCES "Room"("id") ON DELETE CASCADE,
  "fingerprint" TEXT NOT NULL,
  "state" JSONB NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "WalkthroughDraft_tenantId_roomId_key" ON "WalkthroughDraft"("tenantId", "roomId");
