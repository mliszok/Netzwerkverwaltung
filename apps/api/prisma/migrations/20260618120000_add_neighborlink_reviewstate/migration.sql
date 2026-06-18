-- Review-Status eines erkannten LLDP-Nachbarn: PENDING (offen) | CONFIRMED (uebernommen)
ALTER TABLE "NeighborLink" ADD COLUMN "reviewState" TEXT NOT NULL DEFAULT 'PENDING';
