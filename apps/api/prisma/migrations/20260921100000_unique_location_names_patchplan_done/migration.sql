-- Eindeutige Etagen- und Raumnamen sowie serverseitige "Erledigt"-Haekchen der
-- Patchplan-Positionen.
--
--   * Floor: Unique (buildingId, name), Room: Unique (floorId, name). Bisher wurde
--     die Eindeutigkeit nur applikativ in der Mehrfachanlage geprueft. Die bisherigen
--     Indizes Floor_buildingId_idx / Room_floorId_idx werden durch die neuen
--     Unique-Indizes (fuehrende Spalte identisch) ueberfluessig und entfernt.
--   * PatchPlanItem: doneAt / doneById (rein additiv, kein Datenumzug).
--
-- Vorab-Bereinigung von Altbestaenden, damit die Unique-Indizes anlegbar sind:
--   Gleichnamige Etagen je Gebaeude bzw. gleichnamige Raeume je Etage werden NICHT
--   geloescht, sondern (ausser dem aeltesten Datensatz) automatisch um "-<id>"
--   ergaenzt und per NOTICE gemeldet (erscheint im Containerlog der API). Ist auch
--   der neue Name schon vergeben, wird "-<id>-2", "-<id>-3", ... verwendet. Alle
--   Verweise haengen an der ID, es geht keine Information verloren. Bitte
--   anschliessend fachlich pruefen und sinnvoll umbenennen.
--   Bewusst KEIN Abbruch (RAISE EXCEPTION): Die Migration laeuft beim Containerstart,
--   ein Abbruch wuerde die API in eine Neustartschleife schicken.
--
-- Vorab pruefen, ob der Bestand betroffen ist (leeres Ergebnis = nichts wird umbenannt):
--   SELECT "buildingId", name, count(*) FROM "Floor" GROUP BY 1,2 HAVING count(*) > 1;
--   SELECT "floorId",    name, count(*) FROM "Room"  GROUP BY 1,2 HAVING count(*) > 1;

-- Floor: Name je Gebaeude eindeutig machen
DO $$
DECLARE
  r RECORD;
  new_name TEXT;
  n INT;
BEGIN
  FOR r IN
    SELECT f.id, f."buildingId", f.name
    FROM "Floor" f
    WHERE f.id <> (
      SELECT min(o.id) FROM "Floor" o WHERE o."buildingId" = f."buildingId" AND o.name = f.name
    )
    ORDER BY f.id
  LOOP
    new_name := r.name || '-' || r.id;
    n := 1;
    WHILE EXISTS (
      SELECT 1 FROM "Floor" x WHERE x."buildingId" = r."buildingId" AND x.name = new_name AND x.id <> r.id
    ) LOOP
      n := n + 1;
      new_name := r.name || '-' || r.id || '-' || n;
    END LOOP;
    UPDATE "Floor" SET name = new_name WHERE id = r.id;
    RAISE NOTICE 'Etage % (Gebaeude %): doppelter Name "%" umbenannt in "%"',
      r.id, r."buildingId", r.name, new_name;
  END LOOP;
END $$;

-- Room: Name je Etage eindeutig machen
DO $$
DECLARE
  r RECORD;
  new_name TEXT;
  n INT;
BEGIN
  FOR r IN
    SELECT m.id, m."floorId", m.name
    FROM "Room" m
    WHERE m.id <> (
      SELECT min(o.id) FROM "Room" o WHERE o."floorId" = m."floorId" AND o.name = m.name
    )
    ORDER BY m.id
  LOOP
    new_name := r.name || '-' || r.id;
    n := 1;
    WHILE EXISTS (
      SELECT 1 FROM "Room" x WHERE x."floorId" = r."floorId" AND x.name = new_name AND x.id <> r.id
    ) LOOP
      n := n + 1;
      new_name := r.name || '-' || r.id || '-' || n;
    END LOOP;
    UPDATE "Room" SET name = new_name WHERE id = r.id;
    RAISE NOTICE 'Raum % (Etage %): doppelter Name "%" umbenannt in "%"',
      r.id, r."floorId", r.name, new_name;
  END LOOP;
END $$;

-- DropIndex (durch die Unique-Indizes unten abgedeckt)
DROP INDEX IF EXISTS "Floor_buildingId_idx";

-- DropIndex
DROP INDEX IF EXISTS "Room_floorId_idx";

-- AlterTable
ALTER TABLE "PatchPlanItem" ADD COLUMN IF NOT EXISTS "doneAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "doneById" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Floor_buildingId_name_key" ON "Floor"("buildingId", "name");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Room_floorId_name_key" ON "Room"("floorId", "name");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PatchPlanItem_doneById_idx" ON "PatchPlanItem"("doneById");

-- AddForeignKey
ALTER TABLE "PatchPlanItem" ADD CONSTRAINT "PatchPlanItem_doneById_fkey" FOREIGN KEY ("doneById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
