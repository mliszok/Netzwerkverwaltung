-- AlterTable: optionaler Direktanschluss eines Geraets an einen Switch-Port
ALTER TABLE "Device" ADD COLUMN "portId" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "Device_portId_key" ON "Device"("portId");

-- AddForeignKey
ALTER TABLE "Device" ADD CONSTRAINT "Device_portId_fkey" FOREIGN KEY ("portId") REFERENCES "Port"("id") ON DELETE SET NULL ON UPDATE CASCADE;
