-- AlterTable: Bauhoehe (Hoeheneinheiten) je Switch und Patchfeld fuer den Rack-Editor
ALTER TABLE "Switch" ADD COLUMN "rackUnits" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "PatchPanel" ADD COLUMN "rackUnits" INTEGER NOT NULL DEFAULT 1;
