import { SetMetadata } from '@nestjs/common';

// EXPORT = protokollierter Lesezugriff auf Massendaten (z.B. Mandanten-Backup),
// DSGVO-relevant, obwohl nichts geändert wird.
export type AuditActionType = 'CREATE' | 'UPDATE' | 'DELETE' | 'EXPORT';

export const AUDIT_ACTION_KEY = 'auditAction';

/**
 * Überschreibt die aus der HTTP-Methode abgeleitete Audit-Aktion. Nötig für
 * Endpoints, deren Methode nicht der Semantik entspricht – z.B. Aktions-POSTs,
 * die in Wirklichkeit ein Objekt ändern (UPDATE), ein DELETE auf eine
 * Unter-Ressource, das ein Eltern-Objekt zurückgibt (sonst „DELETE Plan" statt
 * „UPDATE Plan"), oder ein GET, das als Massen-Export protokolliert werden soll
 * (EXPORT – GETs werden sonst nie auditiert).
 */
export const AuditAction = (action: AuditActionType) => SetMetadata(AUDIT_ACTION_KEY, action);
