// Passwortregel der Oberfläche – an EINER Stelle definiert (Konto, Benutzerverwaltung).
// Die verbindliche Prüfung (inkl. Liste gängiger Passwörter) erfolgt serverseitig.

export const PASSWORD_MIN_LENGTH = 12;

/** Hilfetext unter Passwortfeldern. */
export const PASSWORD_RULE_TEXT = `Mindestens ${PASSWORD_MIN_LENGTH} Zeichen, kein gängiges Passwort.`;

/** Fehlermeldung oder null, wenn das Passwort der Regel genügt. */
export function passwordRuleError(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH)
    return `Das Passwort muss mindestens ${PASSWORD_MIN_LENGTH} Zeichen haben.`;
  return null;
}

/** Lädt beliebige Daten als formatierte JSON-Datei herunter (DSGVO-Auskunft/Backup). */
export function downloadJson(filename: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Heutiges Datum als yyyy-mm-dd (für Dateinamen). */
export const today = () => new Date().toISOString().slice(0, 10);
