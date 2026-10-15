import { assertSecureEnv } from './validate-env';

const baseDev: NodeJS.ProcessEnv = {
  NODE_ENV: 'development',
  JWT_ACCESS_SECRET: 'dev-access-secret-bitte-aendern',
  JWT_REFRESH_SECRET: 'dev-refresh-secret-bitte-aendern',
  NV_SECRET_KEY: 'dev-secret-key-bitte-aendern',
};

const baseProd: NodeJS.ProcessEnv = {
  NODE_ENV: 'production',
  JWT_ACCESS_SECRET: 'a'.repeat(32),
  JWT_REFRESH_SECRET: 'b'.repeat(32),
  NV_SECRET_KEY: 'c'.repeat(32),
  WEB_ORIGIN: '',
};

describe('assertSecureEnv', () => {
  it('akzeptiert die Dev-Platzhalter außerhalb von Produktion', () => {
    expect(() => assertSecureEnv(baseDev)).not.toThrow();
  });

  it('verlangt die Pflicht-Secrets in jeder Umgebung', () => {
    expect(() => assertSecureEnv({ ...baseDev, NV_SECRET_KEY: '' })).toThrow(/NV_SECRET_KEY ist nicht gesetzt/);
    expect(() => assertSecureEnv({ ...baseDev, JWT_ACCESS_SECRET: undefined })).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('lehnt in Produktion Platzhalter, kurze und identische JWT-Secrets ab', () => {
    expect(() => assertSecureEnv({ ...baseProd, NV_SECRET_KEY: 'dev-secret-key-bitte-aendern' })).toThrow(
      /Platzhalterwert/,
    );
    expect(() => assertSecureEnv({ ...baseProd, NV_SECRET_KEY: 'kurz' })).toThrow(/zu kurz/);
    expect(() => assertSecureEnv({ ...baseProd, JWT_REFRESH_SECRET: baseProd.JWT_ACCESS_SECRET })).toThrow(
      /unterschiedlich/,
    );
    expect(() => assertSecureEnv({ ...baseProd, WEB_ORIGIN: '*' })).toThrow(/WEB_ORIGIN/);
    expect(() => assertSecureEnv(baseProd)).not.toThrow();
  });

  describe('Typ-/Bereichsprüfungen (alle Umgebungen)', () => {
    it('begrenzt Sitzungsdauer, Sicherheitsaufbewahrung und vertrauenswürdige Proxy-Hops', () => {
      for (const name of ['AUTH_SESSION_MAX_DAYS', 'AUTH_SECURITY_RETENTION_DAYS']) {
        for (const bad of ['0', '-1', '1.5', '366', 'abc']) expect(() => assertSecureEnv({ ...baseDev, [name]: bad })).toThrow(name);
        expect(() => assertSecureEnv({ ...baseDev, [name]: '30' })).not.toThrow();
      }
      for (const bad of ['-1', '6', '1.5', 'true']) expect(() => assertSecureEnv({ ...baseDev, TRUST_PROXY_HOPS: bad })).toThrow('TRUST_PROXY_HOPS');
      expect(() => assertSecureEnv({ ...baseDev, TRUST_PROXY_HOPS: '0' })).not.toThrow();
    });
    it('akzeptiert JWT-TTLs mit Pflicht-Einheit', () => {
      for (const ttl of ['15m', '7d', '900s', '12h', '2w', '500ms', '15 m', '15M']) {
        expect(() => assertSecureEnv({ ...baseDev, JWT_ACCESS_TTL: ttl, JWT_REFRESH_TTL: ttl })).not.toThrow();
      }
    });
    it('lehnt TTLs ohne Einheit oder mit unbekannter Einheit ab', () => {
      for (const ttl of ['900', '15min', '1y', 'abc', '15m5']) {
        expect(() => assertSecureEnv({ ...baseDev, JWT_ACCESS_TTL: ttl })).toThrow(/JWT_ACCESS_TTL.*Format/);
        expect(() => assertSecureEnv({ ...baseDev, JWT_REFRESH_TTL: ttl })).toThrow(/JWT_REFRESH_TTL.*Format/);
      }
    });
    it('prüft API_PORT auf 1..65535', () => {
      expect(() => assertSecureEnv({ ...baseDev, API_PORT: '3000' })).not.toThrow();
      expect(() => assertSecureEnv({ ...baseDev, API_PORT: '' })).not.toThrow();
      for (const bad of ['0', '65536', '-1', '80.5', 'abc']) {
        expect(() => assertSecureEnv({ ...baseDev, API_PORT: bad })).toThrow(/API_PORT/);
      }
    });
    it('prüft AUDIT_RETENTION_DAYS auf ganze Zahl >= 0', () => {
      expect(() => assertSecureEnv({ ...baseDev, AUDIT_RETENTION_DAYS: '0' })).not.toThrow();
      expect(() => assertSecureEnv({ ...baseDev, AUDIT_RETENTION_DAYS: '365' })).not.toThrow();
      for (const bad of ['-1', '1.5', 'unbegrenzt']) {
        expect(() => assertSecureEnv({ ...baseDev, AUDIT_RETENTION_DAYS: bad })).toThrow(/AUDIT_RETENTION_DAYS/);
      }
    });
    it('sammelt alle Probleme in einer Fehlermeldung', () => {
      expect(() => assertSecureEnv({ ...baseDev, API_PORT: 'x', JWT_ACCESS_TTL: '900' })).toThrow(
        /API_PORT[\s\S]*JWT_ACCESS_TTL/,
      );
    });
  });
});
