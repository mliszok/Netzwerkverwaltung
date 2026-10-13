-- AlterEnum
ALTER TYPE "NodeKind" ADD VALUE 'CUSTOM';

-- AlterTable
ALTER TABLE "RackDevice" ADD COLUMN     "firmware" TEXT,
ADD COLUMN     "hostname" TEXT,
ADD COLUMN     "model" TEXT,
ADD COLUMN     "vendor" TEXT;

-- AlterTable
ALTER TABLE "Switch" ADD COLUMN     "displayName" TEXT;

-- AlterTable
ALTER TABLE "Device" ADD COLUMN     "firmware" TEXT,
ADD COLUMN     "hostname" TEXT,
ADD COLUMN     "model" TEXT,
ADD COLUMN     "vendor" TEXT;

-- CreateTable
CREATE TABLE "EquipmentTypeDefinition" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "icon" TEXT NOT NULL DEFAULT 'equipment',
    "color" TEXT NOT NULL DEFAULT '#607d8b',
    "target" TEXT NOT NULL,
    "builtin" BOOLEAN NOT NULL DEFAULT false,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "fields" JSONB NOT NULL,
    "capabilities" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EquipmentTypeDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EquipmentProfile" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "typeId" INTEGER NOT NULL,
    "switchId" INTEGER,
    "rackDeviceId" INTEGER,
    "deviceId" INTEGER,
    "roomId" INTEGER,
    "values" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EquipmentProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EquipmentEndpoint" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "profileId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "connector" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "attributes" JSONB NOT NULL,
    "portId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EquipmentEndpoint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EquipmentConnection" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "aId" INTEGER NOT NULL,
    "bId" INTEGER NOT NULL,
    "cableId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EquipmentConnection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EquipmentTypeDefinition_tenantId_key_key" ON "EquipmentTypeDefinition"("tenantId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "EquipmentProfile_switchId_key" ON "EquipmentProfile"("switchId");

-- CreateIndex
CREATE UNIQUE INDEX "EquipmentProfile_rackDeviceId_key" ON "EquipmentProfile"("rackDeviceId");

-- CreateIndex
CREATE UNIQUE INDEX "EquipmentProfile_deviceId_key" ON "EquipmentProfile"("deviceId");

-- CreateIndex
CREATE INDEX "EquipmentProfile_tenantId_typeId_idx" ON "EquipmentProfile"("tenantId", "typeId");

-- CreateIndex
CREATE INDEX "EquipmentProfile_roomId_idx" ON "EquipmentProfile"("roomId");

-- CreateIndex
CREATE UNIQUE INDEX "EquipmentEndpoint_portId_key" ON "EquipmentEndpoint"("portId");

-- CreateIndex
CREATE INDEX "EquipmentEndpoint_tenantId_idx" ON "EquipmentEndpoint"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "EquipmentEndpoint_profileId_name_key" ON "EquipmentEndpoint"("profileId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "EquipmentConnection_aId_key" ON "EquipmentConnection"("aId");

-- CreateIndex
CREATE UNIQUE INDEX "EquipmentConnection_bId_key" ON "EquipmentConnection"("bId");

-- CreateIndex
CREATE INDEX "EquipmentConnection_tenantId_idx" ON "EquipmentConnection"("tenantId");

-- AddForeignKey
ALTER TABLE "EquipmentTypeDefinition" ADD CONSTRAINT "EquipmentTypeDefinition_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EquipmentProfile" ADD CONSTRAINT "EquipmentProfile_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EquipmentProfile" ADD CONSTRAINT "EquipmentProfile_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "EquipmentTypeDefinition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EquipmentProfile" ADD CONSTRAINT "EquipmentProfile_switchId_fkey" FOREIGN KEY ("switchId") REFERENCES "Switch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EquipmentProfile" ADD CONSTRAINT "EquipmentProfile_rackDeviceId_fkey" FOREIGN KEY ("rackDeviceId") REFERENCES "RackDevice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EquipmentProfile" ADD CONSTRAINT "EquipmentProfile_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EquipmentProfile" ADD CONSTRAINT "EquipmentProfile_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EquipmentEndpoint" ADD CONSTRAINT "EquipmentEndpoint_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EquipmentEndpoint" ADD CONSTRAINT "EquipmentEndpoint_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "EquipmentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EquipmentEndpoint" ADD CONSTRAINT "EquipmentEndpoint_portId_fkey" FOREIGN KEY ("portId") REFERENCES "Port"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EquipmentConnection" ADD CONSTRAINT "EquipmentConnection_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EquipmentConnection" ADD CONSTRAINT "EquipmentConnection_aId_fkey" FOREIGN KEY ("aId") REFERENCES "EquipmentEndpoint"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EquipmentConnection" ADD CONSTRAINT "EquipmentConnection_bId_fkey" FOREIGN KEY ("bId") REFERENCES "EquipmentEndpoint"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "EquipmentProfile" ADD CONSTRAINT "EquipmentProfile_one_object" CHECK (num_nonnulls("switchId", "rackDeviceId", "deviceId") = 1);
ALTER TABLE "EquipmentConnection" ADD CONSTRAINT "EquipmentConnection_not_self" CHECK ("aId" <> "bId");
