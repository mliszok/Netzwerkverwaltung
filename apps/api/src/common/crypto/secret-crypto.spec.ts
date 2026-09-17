import { decryptSecret, encryptSecret, isEncrypted } from './secret-crypto';

const KEY_A = 'unit-test-schluessel-A-0123456789';
const KEY_B = 'unit-test-schluessel-B-9876543210';

describe('secret-crypto', () => {
  const originalKey = process.env.NV_SECRET_KEY;

  beforeEach(() => {
    process.env.NV_SECRET_KEY = KEY_A;
  });

  afterAll(() => {
    if (originalKey === undefined) delete process.env.NV_SECRET_KEY;
    else process.env.NV_SECRET_KEY = originalKey;
  });

  it('verschlüsselt und entschlüsselt (Roundtrip) inkl. Unicode', () => {
    const plain = 'snmp-pässwörd 🔐 äöü';
    const stored = encryptSecret(plain);
    expect(stored).not.toContain(plain);
    expect(decryptSecret(stored)).toBe(plain);
  });

  it('erzeugt das Format v1:<iv>:<tag>:<daten> mit zufälligem IV', () => {
    const a = encryptSecret('gleich');
    const b = encryptSecret('gleich');
    expect(a.split(':')).toHaveLength(4);
    expect(a.startsWith('v1:')).toBe(true);
    expect(a.split(':')[1]).toMatch(/^[0-9a-f]{24}$/); // 12 Byte IV
    expect(a.split(':')[2]).toMatch(/^[0-9a-f]{32}$/); // 16 Byte Auth-Tag
    expect(a).not.toBe(b); // unterschiedlicher IV -> unterschiedlicher Ciphertext
  });

  it('kann einen leeren String ver- und entschlüsseln', () => {
    expect(decryptSecret(encryptSecret(''))).toBe('');
  });

  it('erkennt verschlüsselte Werte per isEncrypted', () => {
    expect(isEncrypted(encryptSecret('x'))).toBe(true);
    expect(isEncrypted('public')).toBe(false);
    expect(isEncrypted('')).toBe(false);
    expect(isEncrypted(null)).toBe(false);
    expect(isEncrypted(undefined)).toBe(false);
  });

  it('lehnt ungültige Formate ab', () => {
    expect(() => decryptSecret('public')).toThrow(/Ungueltiges Secret-Format/);
    expect(() => decryptSecret('v2:aa:bb:cc')).toThrow(/Ungueltiges Secret-Format/);
    expect(() => decryptSecret('v1:aa:bb')).toThrow(/Ungueltiges Secret-Format/);
  });

  it('erkennt Manipulation am Ciphertext (GCM-Auth-Tag)', () => {
    const stored = encryptSecret('geheim');
    const parts = stored.split(':');
    const data = parts[3];
    // Letztes Hex-Zeichen kippen
    const flipped = data.slice(0, -1) + (data.endsWith('0') ? '1' : '0');
    parts[3] = flipped;
    expect(() => decryptSecret(parts.join(':'))).toThrow();
  });

  it('bindet den Schlüssel-Cache an den Wert von NV_SECRET_KEY (Key-Wechsel wird erkannt)', () => {
    const stored = encryptSecret('mit-A');
    expect(decryptSecret(stored)).toBe('mit-A');

    // Anderer Schlüssel -> Entschlüsselung muss scheitern (kein veralteter Cache).
    process.env.NV_SECRET_KEY = KEY_B;
    expect(() => decryptSecret(stored)).toThrow();
    const storedB = encryptSecret('mit-B');
    expect(decryptSecret(storedB)).toBe('mit-B');

    // Zurück auf A -> alter Wert wieder lesbar, B-Wert nicht mehr.
    process.env.NV_SECRET_KEY = KEY_A;
    expect(decryptSecret(stored)).toBe('mit-A');
    expect(() => decryptSecret(storedB)).toThrow();
  });

  it('wirft eine sprechende Fehlermeldung ohne bzw. mit zu kurzem Schlüssel', () => {
    delete process.env.NV_SECRET_KEY;
    expect(() => encryptSecret('x')).toThrow(/NV_SECRET_KEY/);
    process.env.NV_SECRET_KEY = 'kurz';
    expect(() => encryptSecret('x')).toThrow(/min\. 16 Zeichen/);
  });
});
