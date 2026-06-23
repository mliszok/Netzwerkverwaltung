-- Medium des Patchfelds (Kupfer/Glasfaser) fuer eigene Darstellung und Filterung.
CREATE TYPE "PatchPanelMedium" AS ENUM ('COPPER', 'FIBER');
ALTER TABLE "PatchPanel" ADD COLUMN "medium" "PatchPanelMedium" NOT NULL DEFAULT 'COPPER';

-- Physische Strecke Patchfeld-Port <-> Patchfeld-Port (1:1 self-relation),
-- z.B. eine LWL-Verbindung zwischen zwei Patchfeldern. SetNull beim Loeschen.
ALTER TABLE "PatchPanelPort" ADD COLUMN "linkedPanelPortId" INTEGER;
ALTER TABLE "PatchPanelPort" ADD CONSTRAINT "PatchPanelPort_linkedPanelPortId_key" UNIQUE ("linkedPanelPortId");
ALTER TABLE "PatchPanelPort" ADD CONSTRAINT "PatchPanelPort_linkedPanelPortId_fkey"
  FOREIGN KEY ("linkedPanelPortId") REFERENCES "PatchPanelPort"("id") ON DELETE SET NULL ON UPDATE CASCADE;
