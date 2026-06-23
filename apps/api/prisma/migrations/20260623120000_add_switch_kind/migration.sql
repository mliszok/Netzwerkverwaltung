-- Netzwerkknoten-Art: gemanagter Switch (Default) oder Sophos SD-RED Appliance.
CREATE TYPE "NodeKind" AS ENUM ('SWITCH', 'SD_RED');

ALTER TABLE "Switch" ADD COLUMN "kind" "NodeKind" NOT NULL DEFAULT 'SWITCH';
