-- Mandanten-weiter SNMP-Standard + Switch-Erben-Schalter

-- Switche erben standardmaessig die Mandanten-Zugangsdaten.
ALTER TABLE "Switch" ADD COLUMN "snmpInherit" BOOLEAN NOT NULL DEFAULT true;

-- Bestandsswitche mit eigener SNMP-Konfig sollen ihre Daten behalten (nicht erben).
UPDATE "Switch" SET "snmpInherit" = false WHERE "snmpVersion" IS NOT NULL;

CREATE TABLE "SnmpDefault" (
  "id" SERIAL NOT NULL,
  "tenantId" INTEGER NOT NULL,
  "snmpVersion" TEXT,
  "snmpPort" INTEGER NOT NULL DEFAULT 161,
  "snmpCommunityEnc" TEXT,
  "snmpV3SecurityName" TEXT,
  "snmpV3AuthProto" TEXT,
  "snmpV3AuthKeyEnc" TEXT,
  "snmpV3PrivProto" TEXT,
  "snmpV3PrivKeyEnc" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SnmpDefault_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SnmpDefault_tenantId_key" ON "SnmpDefault"("tenantId");
ALTER TABLE "SnmpDefault" ADD CONSTRAINT "SnmpDefault_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
