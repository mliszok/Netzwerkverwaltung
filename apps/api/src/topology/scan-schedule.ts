// Reine Terminlogik des zeitgesteuerten Topologie-Scans. Bewusst ohne Prisma,
// Nest und Uhr-Zugriff: so laesst sich „ist dieser Mandant faellig?" ohne
// Datenbank testen und der Planer im TopologyService bleibt schlank.

/** Kleinster zulaessiger Abstand zweier Laeufe in Stunden. */
export const SCAN_INTERVAL_MIN_HOURS = 1;
/** Groesster zulaessiger Abstand zweier Laeufe in Stunden (eine Woche). */
export const SCAN_INTERVAL_MAX_HOURS = 168;
/** Vorgabe, wenn in der Datenbank ein unbrauchbarer Wert steht (= Schema-Default). */
export const SCAN_INTERVAL_DEFAULT_HOURS = 24;

const HOUR_MS = 3_600_000;

/** Die fuer die Terminrechnung noetigen Felder eines Mandanten. */
export interface ScanScheduleInput {
  topologyScanEnabled: boolean;
  topologyScanInterval: number;
  topologyScanLastRun: Date | null;
}

/**
 * Begrenzt das Intervall auf den erlaubten Bereich. Die API validiert bereits,
 * doch Altbestand oder ein direkter Datenbankeingriff koennten 0 oder einen
 * negativen Wert liefern – daraus wuerde sonst eine Dauerschleife im Planer.
 */
export function clampScanInterval(hours: unknown): number {
  const n = typeof hours === 'number' && Number.isFinite(hours) ? Math.trunc(hours) : Number.NaN;
  if (!Number.isFinite(n)) return SCAN_INTERVAL_DEFAULT_HOURS;
  return Math.min(Math.max(n, SCAN_INTERVAL_MIN_HOURS), SCAN_INTERVAL_MAX_HOURS);
}

/**
 * Ist fuer diesen Mandanten ein automatischer Scan faellig?
 *
 * - Ohne aktivierten Schalter nie.
 * - Ohne bisherigen Lauf sofort (erster Lauf nach dem Einschalten).
 * - Sonst, sobald seit dem BEGINN des letzten Laufs mindestens das Intervall
 *   vergangen ist. Bezugspunkt ist der Beginn, weil `topologyScanLastRun`
 *   bereits vor dem Lauf gesetzt wird (haengende Laeufe duerfen nicht zu einer
 *   Dauerschleife fuehren).
 *
 * Ein in der Zukunft liegender Zeitstempel (Uhrzeitsprung) ergibt „nicht
 * faellig" – der Planer wartet dann, statt unkontrolliert zu scannen.
 */
export function isScanDue(tenant: ScanScheduleInput, now: Date): boolean {
  if (!tenant.topologyScanEnabled) return false;
  if (!tenant.topologyScanLastRun) return true;
  const elapsed = now.getTime() - tenant.topologyScanLastRun.getTime();
  return elapsed >= clampScanInterval(tenant.topologyScanInterval) * HOUR_MS;
}

/** Zeitpunkt des naechsten faelligen Laufs; null, wenn der Scan aus ist. */
export function nextScanDueAt(tenant: ScanScheduleInput, now: Date): Date | null {
  if (!tenant.topologyScanEnabled) return null;
  if (!tenant.topologyScanLastRun) return now;
  return new Date(tenant.topologyScanLastRun.getTime() + clampScanInterval(tenant.topologyScanInterval) * HOUR_MS);
}
