-- AlterTable: bevorzugter Mandant pro Benutzer (wird beim Anmelden geladen)
ALTER TABLE "User" ADD COLUMN "defaultTenantId" INTEGER;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_defaultTenantId_fkey" FOREIGN KEY ("defaultTenantId") REFERENCES "Tenant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
