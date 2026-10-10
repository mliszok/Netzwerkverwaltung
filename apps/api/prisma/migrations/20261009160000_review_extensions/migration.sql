ALTER TABLE "User" ADD COLUMN "mfaSecretEnc" TEXT, ADD COLUMN "mfaPendingEnc" TEXT,
ADD COLUMN "mfaRecoveryHashes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[], ADD COLUMN "mfaLastCounter" INTEGER,
ADD COLUMN "oidcIssuer" TEXT, ADD COLUMN "oidcSubject" TEXT;
CREATE UNIQUE INDEX "User_oidcIssuer_oidcSubject_key" ON "User"("oidcIssuer", "oidcSubject");
ALTER TABLE "PatchPlan" ADD COLUMN "completionNote" TEXT;
CREATE TABLE "ObjectResource" (
"id" SERIAL PRIMARY KEY, "tenantId" INTEGER NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
"kind" TEXT NOT NULL, "objectId" INTEGER NOT NULL, "category" TEXT NOT NULL, "name" TEXT NOT NULL,
"contentType" TEXT, "content" TEXT, "data" JSONB NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
"updatedAt" TIMESTAMP(3) NOT NULL);
CREATE INDEX "ObjectResource_tenantId_kind_objectId_category_idx" ON "ObjectResource"("tenantId","kind","objectId","category");
CREATE TABLE "IssueWorkflow" (
"id" SERIAL PRIMARY KEY, "tenantId" INTEGER NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
"key" TEXT NOT NULL, "assigneeEmail" TEXT, "reason" TEXT, "deferredUntil" TIMESTAMP(3), "updatedAt" TIMESTAMP(3) NOT NULL);
CREATE UNIQUE INDEX "IssueWorkflow_tenantId_key_key" ON "IssueWorkflow"("tenantId","key");
CREATE TABLE "SsoLoginState" ("stateHash" TEXT PRIMARY KEY, "verifierEnc" TEXT NOT NULL, "nonce" TEXT NOT NULL,
"browserHash" TEXT NOT NULL, "expiresAt" TIMESTAMP(3) NOT NULL);
