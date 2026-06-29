import { SetMetadata } from '@nestjs/common';

export const NO_AUDIT_KEY = 'noAudit';

/**
 * Markiert einen Endpoint, der NICHT ins Auditlog geschrieben werden soll –
 * z.B. reine Status-/Refresh-Aktionen ohne Dokumentationswert. Vermeidet
 * unnötige, personenbezogene Verhaltensprotokolle (Datenminimierung, Art. 5(1)c).
 */
export const NoAudit = () => SetMetadata(NO_AUDIT_KEY, true);
