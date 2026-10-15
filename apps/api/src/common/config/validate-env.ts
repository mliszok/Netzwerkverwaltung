// Fail-Fast-Pruefung der sicherheitskritischen Umgebungsvariablen beim Start
// (DSGVO B4/B5). Verhindert, dass der Server mit fehlenden oder zu schwachen
// Secrets hochkommt – frueher gab es stille Code-Fallbacks ('dev-access-secret'
// usw.), mit denen Tokens ratebar gewesen waeren.
//
// Strenge: In Produktion (NODE_ENV=production) werden zusaetzlich Mindestlaenge,
// bekannte Platzhalter und die Unterscheidbarkeit der JWT-Secrets erzwungen. In
// Dev/Test reicht das blosse Vorhandensein, damit der lokale Start nicht an den
// Beispiel-Platzhaltern scheitert.

/** Pflicht-Secrets, die immer gesetzt sein muessen. */
const REQUIRED = ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'NV_SECRET_KEY'];

/** Mindestlaenge fuer Secrets in Produktion (Zeichen). */
const MIN_SECRET_LENGTH = 16;

// Dauer-Format der JWT-TTLs: Zahl + Einheit (ms|s|m|h|d|w), z.B. "15m", "7d".
// Bewusst mit Pflicht-Einheit: jsonwebtoken interpretiert "900" als 900 ms und
// der Refresh-Cookie (auth.controller durationMs) versteht nur diese Einheiten.
const TTL_FORMAT = /^\d+\s*(ms|s|m|h|d|w)$/i;

// Bekannte Platzhalter aus den Beispieldateien (docker-compose.*.yml, .env*.example)
// – duerfen produktiv nicht stehen bleiben. Vergleich case-insensitive (Teilstring),
// daher decken die Wortbestandteile auch zusammengesetzte Werte ab
// (z.B. CHANGE_ME_LANGER_ZUFALLSWERT_1, bitte-langes-zufallsgeheimnis-setzen).
const FORBIDDEN_PLACEHOLDERS = [
  'dev-access-secret',
  'dev-refresh-secret',
  'dev-secret-key',
  'change_me',
  'changeme',
  'bitte-aendern',
  // JWT/NV-Beispielwerte aus den Compose-/.env-Vorlagen:
  'zufallswert',
  'zufallsgeheimnis',
  'zufallsschluessel',
  'hier-setzen',
  'ein-sicheres-passwort',
  'beispiel',
  'platzhalter',
];

function isPlaceholder(value: string): boolean {
  const v = value.toLowerCase();
  return FORBIDDEN_PLACEHOLDERS.some((p) => v.includes(p));
}

/**
 * Prueft die Pflicht-Secrets und wirft mit einer sammelnden Fehlermeldung, wenn
 * etwas fehlt (immer) bzw. produktiv zu schwach ist. Wird beim Bootstrap
 * aufgerufen (nicht in der e2e-Testsuite, die ueber Test.createTestingModule
 * laeuft).
 */
export function assertSecureEnv(env: NodeJS.ProcessEnv = process.env): void {
  const isProd = env.NODE_ENV === 'production';
  const problems: string[] = [];

  for (const name of REQUIRED) {
    const value = env[name];
    if (!value || value.trim() === '') {
      problems.push(`${name} ist nicht gesetzt.`);
      continue;
    }
    if (isProd && value.length < MIN_SECRET_LENGTH) {
      problems.push(`${name} ist zu kurz (min. ${MIN_SECRET_LENGTH} Zeichen).`);
    }
    if (isProd && isPlaceholder(value)) {
      problems.push(`${name} verwendet einen unsicheren Platzhalterwert – bitte aendern.`);
    }
  }

  // Access- und Refresh-Secret muessen sich unterscheiden, sonst sind Tokens
  // gegenseitig verwertbar.
  if (isProd && env.JWT_ACCESS_SECRET && env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
    problems.push('JWT_ACCESS_SECRET und JWT_REFRESH_SECRET muessen unterschiedlich sein.');
  }
  if (isProd && env.WEB_ORIGIN?.trim() === '*') {
    problems.push('WEB_ORIGIN darf in Produktion nicht "*" sein.');
  }
  if (isProd && env.UPDATER_ENABLED?.toLowerCase() === 'true') {
    const updaterSecret = env.UPDATER_SHARED_SECRET ?? '';
    if (updaterSecret.length < 32 || isPlaceholder(updaterSecret)) {
      problems.push('UPDATER_SHARED_SECRET muss mindestens 32 Zeichen lang und zufällig sein.');
    }
    try {
      const updaterUrl = new URL(env.UPDATER_URL ?? '');
      if (!['http:', 'https:'].includes(updaterUrl.protocol) || updaterUrl.username || updaterUrl.password) {
        problems.push('UPDATER_URL ist ungültig.');
      }
    } catch {
      problems.push('UPDATER_URL ist ungültig oder fehlt.');
    }
  }

  // Typ-/Bereichspruefungen (in allen Umgebungen): Tippfehler hier fuehren sonst
  // zu schwer erklaerbaren Laufzeitfehlern (z.B. NaN-Port, 900-ms-Tokens).
  const apiPort = env.API_PORT?.trim();
  if (apiPort) {
    const port = Number(apiPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      problems.push('API_PORT muss eine ganze Zahl zwischen 1 und 65535 sein.');
    }
  }
  for (const name of ['JWT_ACCESS_TTL', 'JWT_REFRESH_TTL']) {
    const value = env[name]?.trim();
    if (value && !TTL_FORMAT.test(value)) {
      problems.push(`${name} hat ein ungueltiges Format (erwartet Zahl + Einheit, z.B. "15m" oder "7d").`);
    }
  }
  const retention = env.AUDIT_RETENTION_DAYS?.trim();
  for (const [name, min, max] of [['AUTH_SESSION_MAX_DAYS', 1, 365], ['AUTH_SECURITY_RETENTION_DAYS', 1, 365], ['TRUST_PROXY_HOPS', 0, 5]] as const) {
    const value = env[name]?.trim();
    if (value && (!Number.isInteger(Number(value)) || Number(value) < min || Number(value) > max))
      problems.push(`${name} muss eine ganze Zahl zwischen ${min} und ${max} sein.`);
  }
  if (retention) {
    const days = Number(retention);
    if (!Number.isInteger(days) || days < 0) {
      problems.push('AUDIT_RETENTION_DAYS muss eine ganze Zahl >= 0 sein (0 = unbegrenzt).');
    }
  }

  if (problems.length > 0) {
    throw new Error('Start abgebrochen – unsichere/fehlende Konfiguration:\n  - ' + problems.join('\n  - '));
  }
}
