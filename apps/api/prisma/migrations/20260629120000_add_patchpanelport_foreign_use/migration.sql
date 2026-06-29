-- Fremdnutzung je Patchfeld-Port: markiert Ports, die zu einer fremden Struktur
-- gehoeren. In der Ansicht zaehlt dann nur die Fremdfarbe + graue Schraffur.
ALTER TABLE "PatchPanelPort" ADD COLUMN "foreignUse" BOOLEAN NOT NULL DEFAULT false;
