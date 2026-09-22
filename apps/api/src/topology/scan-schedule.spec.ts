import {
  SCAN_INTERVAL_DEFAULT_HOURS,
  SCAN_INTERVAL_MAX_HOURS,
  SCAN_INTERVAL_MIN_HOURS,
  clampScanInterval,
  isScanDue,
  nextScanDueAt,
  type ScanScheduleInput,
} from './scan-schedule';

const HOUR = 3_600_000;
const NOW = new Date('2026-09-22T12:00:00.000Z');

/** Mandant mit aktiviertem Scan; Abweichungen je Test ueberschreiben. */
const tenant = (over: Partial<ScanScheduleInput> = {}): ScanScheduleInput => ({
  topologyScanEnabled: true,
  topologyScanInterval: 24,
  topologyScanLastRun: null,
  ...over,
});

describe('scan-schedule', () => {
  describe('clampScanInterval', () => {
    it('laesst Werte im erlaubten Bereich unveraendert', () => {
      expect(clampScanInterval(1)).toBe(1);
      expect(clampScanInterval(24)).toBe(24);
      expect(clampScanInterval(168)).toBe(168);
    });
    it('begrenzt zu kleine und zu grosse Werte', () => {
      expect(clampScanInterval(0)).toBe(SCAN_INTERVAL_MIN_HOURS);
      expect(clampScanInterval(-5)).toBe(SCAN_INTERVAL_MIN_HOURS);
      expect(clampScanInterval(10_000)).toBe(SCAN_INTERVAL_MAX_HOURS);
    });
    it('schneidet Nachkommastellen ab', () => {
      expect(clampScanInterval(6.9)).toBe(6);
    });
    it('faellt bei unbrauchbaren Werten auf die Vorgabe zurueck', () => {
      expect(clampScanInterval(Number.NaN)).toBe(SCAN_INTERVAL_DEFAULT_HOURS);
      expect(clampScanInterval(Number.POSITIVE_INFINITY)).toBe(SCAN_INTERVAL_DEFAULT_HOURS);
      expect(clampScanInterval(null)).toBe(SCAN_INTERVAL_DEFAULT_HOURS);
      expect(clampScanInterval(undefined)).toBe(SCAN_INTERVAL_DEFAULT_HOURS);
      expect(clampScanInterval('24')).toBe(SCAN_INTERVAL_DEFAULT_HOURS);
    });
  });

  describe('isScanDue', () => {
    it('ist nie faellig, wenn der Scan deaktiviert ist', () => {
      expect(isScanDue(tenant({ topologyScanEnabled: false }), NOW)).toBe(false);
      expect(
        isScanDue(
          tenant({ topologyScanEnabled: false, topologyScanLastRun: new Date(NOW.getTime() - 500 * HOUR) }),
          NOW,
        ),
      ).toBe(false);
    });
    it('ist ohne bisherigen Lauf sofort faellig', () => {
      expect(isScanDue(tenant({ topologyScanLastRun: null }), NOW)).toBe(true);
    });
    it('ist erst nach Ablauf des Intervalls wieder faellig', () => {
      const lastRun = new Date(NOW.getTime() - 23 * HOUR);
      expect(isScanDue(tenant({ topologyScanInterval: 24, topologyScanLastRun: lastRun }), NOW)).toBe(false);
      expect(
        isScanDue(tenant({ topologyScanInterval: 24, topologyScanLastRun: lastRun }), new Date(NOW.getTime() + HOUR)),
      ).toBe(true);
    });
    it('ist genau auf die Sekunde des Intervalls faellig', () => {
      const lastRun = new Date(NOW.getTime() - 4 * HOUR);
      expect(isScanDue(tenant({ topologyScanInterval: 4, topologyScanLastRun: lastRun }), NOW)).toBe(true);
    });
    it('behandelt einen unbrauchbaren Intervallwert wie die Vorgabe', () => {
      const lastRun = new Date(NOW.getTime() - 12 * HOUR);
      // 0 Stunden wuerde sonst jede Planer-Runde einen Scan ausloesen.
      expect(isScanDue(tenant({ topologyScanInterval: 0, topologyScanLastRun: lastRun }), NOW)).toBe(true);
      expect(isScanDue(tenant({ topologyScanInterval: 0, topologyScanLastRun: new Date(NOW) }), NOW)).toBe(false);
    });
    it('ist bei einem Zeitstempel in der Zukunft nicht faellig', () => {
      const lastRun = new Date(NOW.getTime() + 10 * HOUR);
      expect(isScanDue(tenant({ topologyScanInterval: 1, topologyScanLastRun: lastRun }), NOW)).toBe(false);
    });
  });

  describe('nextScanDueAt', () => {
    it('liefert null, wenn der Scan aus ist', () => {
      expect(nextScanDueAt(tenant({ topologyScanEnabled: false }), NOW)).toBeNull();
    });
    it('liefert „jetzt", wenn noch nie gelaufen', () => {
      expect(nextScanDueAt(tenant(), NOW)).toEqual(NOW);
    });
    it('rechnet das Intervall auf den letzten Lauf auf', () => {
      const lastRun = new Date(NOW.getTime() - 2 * HOUR);
      expect(nextScanDueAt(tenant({ topologyScanInterval: 6, topologyScanLastRun: lastRun }), NOW)).toEqual(
        new Date(NOW.getTime() + 4 * HOUR),
      );
    });
  });
});
