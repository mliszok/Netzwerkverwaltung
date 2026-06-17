-- Manuelle Anzeigereihenfolge der Standorte.
-- AlterTable
ALTER TABLE "Site" ADD COLUMN "sortOrder" INTEGER NOT NULL DEFAULT 0;

-- Bestehende Standorte je Mandant initial nach Name durchnummerieren,
-- damit die bisherige (alphabetische) Reihenfolge erhalten bleibt.
WITH ranked AS (
  SELECT "id", ROW_NUMBER() OVER (PARTITION BY "tenantId" ORDER BY "name", "id") AS rn
  FROM "Site"
)
UPDATE "Site" s SET "sortOrder" = ranked.rn
FROM ranked
WHERE s."id" = ranked."id";
