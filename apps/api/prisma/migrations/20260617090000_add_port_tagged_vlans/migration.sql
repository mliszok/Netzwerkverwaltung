-- Getaggte VLANs pro Switch-Port (zusaetzlich zum untagged Port.vlanId).
-- CreateTable
CREATE TABLE "PortTaggedVlan" (
    "portId" INTEGER NOT NULL,
    "vlanId" INTEGER NOT NULL,
    CONSTRAINT "PortTaggedVlan_pkey" PRIMARY KEY ("portId", "vlanId")
);

-- AddForeignKey
ALTER TABLE "PortTaggedVlan" ADD CONSTRAINT "PortTaggedVlan_portId_fkey" FOREIGN KEY ("portId") REFERENCES "Port"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PortTaggedVlan" ADD CONSTRAINT "PortTaggedVlan_vlanId_fkey" FOREIGN KEY ("vlanId") REFERENCES "Vlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
