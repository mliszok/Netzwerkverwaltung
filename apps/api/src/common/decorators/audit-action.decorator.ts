import { SetMetadata } from '@nestjs/common';

export type AuditActionType = 'CREATE' | 'UPDATE' | 'DELETE';

export const AUDIT_ACTION_KEY = 'auditAction';

/**
 * Überschreibt die aus der HTTP-Methode abgeleitete Audit-Aktion. Nötig für
 * Endpoints, deren Methode nicht der Semantik entspricht – z.B. Aktions-POSTs,
 * die in Wirklichkeit ein Objekt ändern (UPDATE), oder ein DELETE auf eine
 * Unter-Ressource, das ein Eltern-Objekt zurückgibt (sonst „DELETE Plan" statt
 * „UPDATE Plan").
 */
export const AuditAction = (action: AuditActionType) => SetMetadata(AUDIT_ACTION_KEY, action);
