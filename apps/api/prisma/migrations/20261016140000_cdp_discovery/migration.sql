-- Existing observations were exclusively collected through LLDP.
ALTER TABLE "NeighborLink" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'LLDP';
