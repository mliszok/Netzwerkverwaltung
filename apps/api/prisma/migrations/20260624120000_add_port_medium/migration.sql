-- Anschlussart eines Switch-Ports: Kupfer-RJ45 (Default) oder SFP/SFP+-Slot.
CREATE TYPE "PortMedium" AS ENUM ('COPPER', 'SFP');

ALTER TABLE "Port" ADD COLUMN "medium" "PortMedium" NOT NULL DEFAULT 'COPPER';
