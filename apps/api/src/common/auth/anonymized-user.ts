// Kennzeichnung anonymisierter Konten (DSGVO Art. 17, siehe UsersService.anonymize):
// Name/E-Mail werden durch neutrale Platzhalter ersetzt, das Konto bleibt fuer
// die Nachvollziehbarkeit des Auditlogs erhalten, darf sich aber nie wieder
// anmelden bzw. mit einem noch gueltigen Token weiterarbeiten.

export const ANONYMIZED_EMAIL_DOMAIN = 'geloescht.invalid';

export function anonymizedEmail(userId: number): string {
  return `anonymisiert-${userId}@${ANONYMIZED_EMAIL_DOMAIN}`;
}

export function anonymizedName(userId: number): string {
  return `Anonymisierter Benutzer #${userId}`;
}

export function isAnonymizedEmail(email: string | null | undefined): boolean {
  return typeof email === 'string' && email.toLowerCase().endsWith(`@${ANONYMIZED_EMAIL_DOMAIN}`);
}
