-- Vorhandene Raumflächen bleiben erhalten; ein Raum darf mehrere Teilflächen haben.
DROP INDEX "FloorPlanArea_planId_roomId_key";
CREATE INDEX "FloorPlanArea_planId_roomId_idx" ON "FloorPlanArea"("planId", "roomId");
