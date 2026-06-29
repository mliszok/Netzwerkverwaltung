-- Neue Standard-Rack-Kategorie „Rangierpanel" für alle bestehenden Mandanten
-- nachseeden (idempotent: nur, wenn noch nicht vorhanden).
INSERT INTO "RackDeviceCategory" ("name", "color", "isBuiltin", "tenantId", "createdAt", "updatedAt")
SELECT 'Rangierpanel', '#8d6e63', true, t."id", NOW(), NOW()
FROM "Tenant" t
WHERE NOT EXISTS (
  SELECT 1 FROM "RackDeviceCategory" c
  WHERE c."tenantId" = t."id" AND c."name" = 'Rangierpanel'
);
