-- Freie Notiz und optionale Markierungsfarbe je Patchfeld-Port
-- (z.B. zum Kennzeichnen von Ports, die in eine fremde Struktur gehen).
ALTER TABLE "PatchPanelPort" ADD COLUMN "note" TEXT;
ALTER TABLE "PatchPanelPort" ADD COLUMN "color" TEXT;
