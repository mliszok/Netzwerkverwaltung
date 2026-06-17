-- IP-Adressverwaltung (IPAM): Subnetze. Belegte/freie IPs werden zur Laufzeit
-- aus Switch.managementIp und Device.ipAddress berechnet (keine eigene Tabelle).
-- CreateTable
CREATE TABLE "Subnet" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "cidr" TEXT NOT NULL,
    "gateway" TEXT,
    "description" TEXT,
    "vlanId" INTEGER,
    "tenantId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Subnet_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Subnet_tenantId_idx" ON "Subnet"("tenantId");

-- AddForeignKey
ALTER TABLE "Subnet" ADD CONSTRAINT "Subnet_vlanId_fkey" FOREIGN KEY ("vlanId") REFERENCES "Vlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Subnet" ADD CONSTRAINT "Subnet_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
