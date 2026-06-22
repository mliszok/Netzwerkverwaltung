-- Mandantenzuordnung fuer Auditeintraege (Mandantentrennung der Historie, DSGVO B1).
-- Bestandseintraege bleiben tenantId = NULL (backfill-sicher); sie erscheinen nur
-- ohne aktive Mandantenauswahl bzw. nicht in mandantengefilterten Ansichten.
ALTER TABLE "AuditLog" ADD COLUMN "tenantId" INTEGER;

ALTER TABLE "AuditLog"
  ADD CONSTRAINT "AuditLog_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "AuditLog_tenantId_idx" ON "AuditLog"("tenantId");
