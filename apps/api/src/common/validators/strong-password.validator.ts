import { registerDecorator, ValidationOptions, ValidationArguments } from 'class-validator';

// Mindestlaenge fuer neu gesetzte Passwoerter (Account-Policy, BACKLOG P1).
export const MIN_PASSWORD_LENGTH = 12;

// Kleine lokale Blockliste sehr haeufiger/offensichtlicher Passwoerter (lowercase,
// Teilstring-Vergleich). Bewusst klein gehalten – verhindert die „Klassiker",
// ohne ein grosses Woerterbuch mitzuschleppen. Greift zusaetzlich zur Laenge.
const COMMON_PASSWORDS = [
  'passwort',
  'password',
  'geheim',
  'qwertz',
  'qwerty',
  'asdfgh',
  '12345678',
  '123456789',
  '1234567890',
  '00000000',
  '11111111',
  'admin',
  'administrator',
  'letmein',
  'willkommen',
  'welcome',
  'netzwerk',
  'changeme',
  'change_me',
  'iloveyou',
  'superman',
];

/** Prueft die Passwort-Policy: Mindestlaenge + nicht trivial/haeufig. */
export function isStrongPassword(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  if (value.length < MIN_PASSWORD_LENGTH) return false;
  const lower = value.toLowerCase();
  if (COMMON_PASSWORDS.some((p) => lower.includes(p))) return false;
  // Nicht nur ein einziges, wiederholtes Zeichen (z.B. "aaaaaaaaaaaa").
  if (/^(.)\1+$/.test(value)) return false;
  return true;
}

/**
 * class-validator-Decorator fuer die Passwort-Policy. Anwenden auf alle Felder,
 * die ein NEUES Passwort setzen (Registrierung, Benutzer anlegen/aendern,
 * Selbst-Update). NICHT auf den Login (dort werden Bestandspasswoerter geprueft).
 */
export function IsStrongPassword(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isStrongPassword',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(value: unknown) {
          return isStrongPassword(value);
        },
        defaultMessage(_args: ValidationArguments) {
          return `Passwort zu schwach: mindestens ${MIN_PASSWORD_LENGTH} Zeichen und kein gaengiges/triviales Passwort.`;
        },
      },
    });
  };
}
