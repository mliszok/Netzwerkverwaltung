import { sanitizeAuditPayload } from './audit.interceptor';

describe('sanitizeAuditPayload', () => {
  it('liefert undefined für Nicht-Objekte', () => {
    expect(sanitizeAuditPayload(undefined)).toBeUndefined();
    expect(sanitizeAuditPayload(null)).toBeUndefined();
    expect(sanitizeAuditPayload('text')).toBeUndefined();
    expect(sanitizeAuditPayload(42)).toBeUndefined();
  });

  it('maskiert geheime Felder rekursiv (deny-by-default über Namensmuster)', () => {
    const out = sanitizeAuditPayload({
      name: 'sw1',
      password: 'x',
      passwordHash: 'y',
      currentPassword: 'z',
      refreshToken: 't',
      apiKey: 'k',
      snmp: { community: 'public', authKey: 'a', privKey: 'p', version: 'v2c' },
      list: [{ credential: 'c', label: 'ok' }],
    }) as Record<string, unknown>;
    expect(out.name).toBe('sw1');
    for (const k of ['password', 'passwordHash', 'currentPassword', 'refreshToken', 'apiKey']) {
      expect(out[k]).toBe('***');
    }
    expect(out.snmp).toEqual({ community: '***', authKey: '***', privKey: '***', version: 'v2c' });
    expect(out.list).toEqual([{ credential: '***', label: 'ok' }]);
  });

  it('kürzt Strings über 2000 Zeichen mit Hinweis auf die Gesamtlänge', () => {
    const long = 'a'.repeat(2500);
    const out = sanitizeAuditPayload({ note: long, short: 'b'.repeat(2000) }) as Record<string, string>;
    expect(out.short).toHaveLength(2000);
    expect(out.note.startsWith('a'.repeat(2000))).toBe(true);
    expect(out.note).toContain('[gekürzt, 2500 Zeichen gesamt]');
    expect(out.note.length).toBeLessThan(2100);
  });

  it('legt Rohdaten-Felder (csv) nur als Zeichenzahl ab', () => {
    const out = sanitizeAuditPayload({ csv: 'a;b\n1;2', dryRun: true }) as Record<string, unknown>;
    expect(out).toEqual({ csv: '<7 Zeichen>', dryRun: true });
    // Groß-/Kleinschreibung des Schlüssels ist egal
    expect((sanitizeAuditPayload({ CSV: 'abc' }) as Record<string, unknown>).CSV).toBe('<3 Zeichen>');
  });

  it('reduziert zu große Gesamt-Payloads auf eine Zusammenfassung mit Schlüsselliste', () => {
    const big: Record<string, string> = {};
    for (let i = 0; i < 20; i++) big[`feld${i}`] = 'x'.repeat(1500); // 20 * 1500 > 16 000
    const out = sanitizeAuditPayload(big) as { _truncated: string; keys: unknown };
    expect(out._truncated).toMatch(/Payload für das Auditlog gekürzt \(\d+ Zeichen\)/);
    expect(out.keys).toEqual(Object.keys(big));
  });

  it('beschreibt bei zu großen Arrays die Länge statt der Schlüssel', () => {
    const big = Array.from({ length: 20 }, (_, i) => ({ id: i, text: 'x'.repeat(1500) }));
    const out = sanitizeAuditPayload(big) as { _truncated: string; keys: unknown };
    expect(out._truncated).toBeDefined();
    expect(out.keys).toBe('Array(20)');
  });

  it('lässt kleine, unkritische Payloads unverändert (tiefe Kopie)', () => {
    const input = { hostname: 'sw1', ports: [1, 2, 3], nested: { vlanId: 10, note: null } };
    const out = sanitizeAuditPayload(input);
    expect(out).toEqual(input);
    expect(out).not.toBe(input);
  });

  it('liefert undefined, wenn die Payload nicht JSON-serialisierbar ist (z.B. BigInt)', () => {
    expect(sanitizeAuditPayload({ big: BigInt(1) })).toBeUndefined();
  });
});
