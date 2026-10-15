ALTER TABLE "AuthSession"
  ADD COLUMN "absoluteExpiresAt" TIMESTAMP(3) NOT NULL DEFAULT (now() + interval '30 days'),
  ADD COLUMN "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "ipAddress" TEXT,
  ADD COLUMN "userAgent" TEXT,
  ADD COLUMN "loginMethod" TEXT NOT NULL DEFAULT 'password',
  ADD COLUMN "reauthenticatedAt" TIMESTAMP(3);
-- Bestehende Sitzungen bekommen beim Upgrade mindestens sieben Tage Übergangszeit.
UPDATE "AuthSession" SET "absoluteExpiresAt" = GREATEST("createdAt" + interval '30 days', now() + interval '7 days'), "lastSeenAt" = "updatedAt";
ALTER TABLE "SsoLoginState" ADD COLUMN "reauthSessionId" TEXT, ADD COLUMN "returnTo" TEXT, ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
CREATE TABLE "LoginProtection" (
  "key" TEXT NOT NULL PRIMARY KEY,
  "failedCount" INTEGER NOT NULL DEFAULT 0,
  "windowStartedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "blockedUntil" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "LoginProtection_updatedAt_idx" ON "LoginProtection"("updatedAt");
CREATE TABLE "SecurityEvent" (
  "id" SERIAL NOT NULL PRIMARY KEY,
  "userId" INTEGER REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "actorUserId" INTEGER,
  "kind" TEXT NOT NULL,
  "ipAddress" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "SecurityEvent_userId_createdAt_idx" ON "SecurityEvent"("userId", "createdAt");
CREATE INDEX "SecurityEvent_createdAt_idx" ON "SecurityEvent"("createdAt");
