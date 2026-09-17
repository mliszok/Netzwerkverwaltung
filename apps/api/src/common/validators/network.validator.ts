import { registerDecorator, ValidationOptions } from 'class-validator';
import { ipToInt, isProbeableIpv4 } from '../ip/ipv4';

// Validatoren fuer Netzwerk-Eingaben (IPv4, MAC). Ein leerer/whitespace-Wert gilt
// als gueltig, damit optionale Felder weiter geleert werden koennen (= Angabe
// entfernen). Nicht-leere Werte muessen dem jeweiligen Format entsprechen.

const MAC_RE = /^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$/;

function isBlank(value: unknown): boolean {
  return value == null || (typeof value === 'string' && value.trim() === '');
}

export function isValidIpv4(value: string): boolean {
  return ipToInt(value) != null;
}

export function isValidMac(value: string): boolean {
  return MAC_RE.test(value.trim());
}

/** IPv4-Adresse (oder leer). */
export function IsIpv4OrEmpty(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isIpv4OrEmpty',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(value: unknown) {
          if (isBlank(value)) return true;
          return typeof value === 'string' && isValidIpv4(value);
        },
        defaultMessage() {
          return 'Ungueltige IPv4-Adresse (erwartet z.B. 192.168.10.20).';
        },
      },
    });
  };
}

/** MAC-Adresse im Format XX:XX:XX:XX:XX:XX bzw. mit „-" (oder leer). */
export function IsMacOrEmpty(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isMacOrEmpty',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(value: unknown) {
          if (isBlank(value)) return true;
          return typeof value === 'string' && isValidMac(value);
        },
        defaultMessage() {
          return 'Ungueltige MAC-Adresse (erwartet z.B. 00:11:22:33:44:55).';
        },
      },
    });
  };
}

/**
 * Pflicht-IPv4-Adresse, die als Ziel eines Erreichbarkeits-Tests zulässig ist
 * (keine Loopback-, Link-Local-, Multicast- oder 0.0.0.0/8-Adresse, kein
 * Hostname). Verhindert, dass der API-Container als Portscanner auf sich selbst
 * oder das Docker-Netz missbraucht wird.
 */
export function IsProbeableIpv4(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isProbeableIpv4',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(value: unknown) {
          return typeof value === 'string' && isProbeableIpv4(value.trim());
        },
        defaultMessage() {
          return 'Ungueltiges Ziel: erwartet eine IPv4-Adresse (kein Hostname, keine Loopback-/Link-Local-/Multicast-Adresse).';
        },
      },
    });
  };
}
