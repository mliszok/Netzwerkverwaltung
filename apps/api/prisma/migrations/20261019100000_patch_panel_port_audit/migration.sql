-- Old single-port endpoints inherited PatchPanels but returned the port ID.
-- Retain that ID and label only records whose complete payload identifies one
-- of those endpoints. Empty/ambiguous payloads cannot safely be reassigned.
UPDATE "AuditLog"
SET "objectType" = 'PatchPanelPortsLegacy',
    "newValue" = "newValue" || '{"legacyObjectType":"PatchPanels"}'::jsonb
WHERE "objectType" = 'PatchPanels'
  AND "action" = 'UPDATE'
  AND jsonb_typeof("newValue") = 'object'
  AND "newValue" <> '{}'::jsonb
  AND ("newValue" - ARRAY['outletId','targetPortId','note','color','foreignUse']) = '{}'::jsonb;
