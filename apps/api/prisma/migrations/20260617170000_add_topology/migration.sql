-- Automatische Topologieerkennung (LLDP via SNMP)

-- SNMP-Zugangsdaten je Switch (Secrets verschluesselt abgelegt)
ALTER TABLE "Switch" ADD COLUMN "snmpVersion" TEXT;
ALTER TABLE "Switch" ADD COLUMN "snmpPort" INTEGER NOT NULL DEFAULT 161;
ALTER TABLE "Switch" ADD COLUMN "snmpCommunityEnc" TEXT;
ALTER TABLE "Switch" ADD COLUMN "snmpV3SecurityName" TEXT;
ALTER TABLE "Switch" ADD COLUMN "snmpV3AuthProto" TEXT;
ALTER TABLE "Switch" ADD COLUMN "snmpV3AuthKeyEnc" TEXT;
ALTER TABLE "Switch" ADD COLUMN "snmpV3PrivProto" TEXT;
ALTER TABLE "Switch" ADD COLUMN "snmpV3PrivKeyEnc" TEXT;

-- Uplink-Gegenstelle (Switch<->Switch) am Port
ALTER TABLE "Port" ADD COLUMN "linkedPortId" INTEGER;
ALTER TABLE "Port" ADD COLUMN "linkDiscoverySource" TEXT;
ALTER TABLE "Port" ADD COLUMN "linkLastSeenAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "Port_linkedPortId_key" ON "Port"("linkedPortId");
ALTER TABLE "Port" ADD CONSTRAINT "Port_linkedPortId_fkey"
  FOREIGN KEY ("linkedPortId") REFERENCES "Port"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Scans
CREATE TABLE "TopologyScan" (
  "id" SERIAL NOT NULL,
  "tenantId" INTEGER NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  "status" TEXT NOT NULL DEFAULT 'RUNNING',
  "source" TEXT NOT NULL DEFAULT 'LLDP_SNMP',
  "summary" JSONB,
  CONSTRAINT "TopologyScan_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "TopologyScan" ADD CONSTRAINT "TopologyScan_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Erkannte Nachbarschaften (Rohdaten je Scan)
CREATE TABLE "NeighborLink" (
  "id" SERIAL NOT NULL,
  "scanId" INTEGER NOT NULL,
  "tenantId" INTEGER NOT NULL,
  "localSwitchId" INTEGER NOT NULL,
  "localPortId" INTEGER,
  "localPortName" TEXT,
  "remoteChassisId" TEXT,
  "remoteSysName" TEXT,
  "remotePortId" TEXT,
  "remoteMgmtIp" TEXT,
  "remoteCapabilities" TEXT,
  "matchedSwitchId" INTEGER,
  "matchState" TEXT NOT NULL DEFAULT 'UNKNOWN_DEVICE',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "NeighborLink_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "NeighborLink_scanId_idx" ON "NeighborLink"("scanId");
ALTER TABLE "NeighborLink" ADD CONSTRAINT "NeighborLink_scanId_fkey"
  FOREIGN KEY ("scanId") REFERENCES "TopologyScan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "NeighborLink" ADD CONSTRAINT "NeighborLink_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "NeighborLink" ADD CONSTRAINT "NeighborLink_localSwitchId_fkey"
  FOREIGN KEY ("localSwitchId") REFERENCES "Switch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "NeighborLink" ADD CONSTRAINT "NeighborLink_localPortId_fkey"
  FOREIGN KEY ("localPortId") REFERENCES "Port"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "NeighborLink" ADD CONSTRAINT "NeighborLink_matchedSwitchId_fkey"
  FOREIGN KEY ("matchedSwitchId") REFERENCES "Switch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
