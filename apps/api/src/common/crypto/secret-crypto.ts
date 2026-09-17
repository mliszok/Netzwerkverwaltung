import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'crypto';

// Symmetrische Verschluesselung fuer ruhende Secrets (z.B. SNMP-Passwoerter).
// Schluessel wird aus der ENV-Variable NV_SECRET_KEY abgeleitet. Format des
// gespeicherten Strings: "v1:<iv-hex>:<authTag-hex>:<ciphertext-hex>".
//
// Hinweis: Die Verschluesselung schuetzt Secrets in der Datenbank/im Backup.
// Der ENV-Schluessel selbst muss serverseitig sicher gehalten werden.

const PREFIX = 'v1';
const ALGO = 'aes-256-gcm';
// Statischer Salt: deterministische Schluesselableitung, damit bestehende Werte
// nach Neustart weiter entschluesselbar bleiben.
const KDF_SALT = 'nv-snmp-secret';

// Der abgeleitete Schluessel wird prozessweit gecacht (lazy Singleton): scrypt
// mit N=16384 kostet 50-100 ms synchron und wuerde sonst bei JEDEM Encrypt/
// Decrypt den Event-Loop blockieren (Topologie-Scan: bis zu 2 Secrets je Switch).
// Der Cache ist an den Klartext von NV_SECRET_KEY gebunden: aendert sich der
// Wert zur Laufzeit (z.B. in Tests), wird sauber neu abgeleitet.
let cachedKey: { secret: string; key: Buffer } | null = null;

function deriveKey(): Buffer {
  const secret = process.env.NV_SECRET_KEY;
  if (!secret || secret.length < 16) {
    throw new Error(
      'NV_SECRET_KEY ist nicht gesetzt oder zu kurz (min. 16 Zeichen). ' +
        'Bitte in der .env hinterlegen, bevor SNMP-Zugangsdaten gespeichert werden.',
    );
  }
  if (cachedKey && cachedKey.secret === secret) return cachedKey.key;
  const key = scryptSync(secret, KDF_SALT, 32);
  cachedKey = { secret, key };
  return key;
}

/** Klartext -> gespeicherter, verschluesselter String. */
export function encryptSecret(plain: string): string {
  const key = deriveKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGO, key, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [PREFIX, iv.toString('hex'), tag.toString('hex'), enc.toString('hex')].join(':');
}

/** Verschluesselter String -> Klartext. */
export function decryptSecret(stored: string): string {
  const parts = stored.split(':');
  if (parts.length !== 4 || parts[0] !== PREFIX) {
    throw new Error('Ungueltiges Secret-Format.');
  }
  const [, ivHex, tagHex, dataHex] = parts;
  const key = deriveKey();
  const decipher = createDecipheriv(ALGO, key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]).toString('utf8');
}

/** True, wenn ein Wert bereits im verschluesselten Format vorliegt. */
export function isEncrypted(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.startsWith(`${PREFIX}:`);
}
