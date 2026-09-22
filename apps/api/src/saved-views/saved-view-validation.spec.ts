import {
  SAVED_VIEW_SCOPES,
  VIEW_NAME_MAX,
  VIEW_STATE_MAX_BYTES,
  checkViewState,
  isSavedViewScope,
  normalizeViewName,
} from './saved-view-validation';

describe('saved-view-validation', () => {
  describe('isSavedViewScope', () => {
    it('akzeptiert nur die bekannten Listenseiten', () => {
      for (const scope of SAVED_VIEW_SCOPES) expect(isSavedViewScope(scope)).toBe(true);
      expect(isSavedViewScope('dashboard')).toBe(false);
      expect(isSavedViewScope('Devices')).toBe(false); // Groß-/Kleinschreibung zählt
      expect(isSavedViewScope('')).toBe(false);
      expect(isSavedViewScope(undefined)).toBe(false);
      expect(isSavedViewScope(42)).toBe(false);
      // kein Zugriff über geerbte Object-Eigenschaften
      expect(isSavedViewScope('toString')).toBe(false);
    });
  });

  describe('normalizeViewName', () => {
    it('trimmt und fasst inneren Leerraum zusammen', () => {
      expect(normalizeViewName('  Etage 1  ')).toBe('Etage 1');
      expect(normalizeViewName('Etage\t\t1')).toBe('Etage 1');
      expect(normalizeViewName('Etage\n1')).toBe('Etage 1');
    });
    it('lehnt leere Namen ab', () => {
      expect(normalizeViewName('')).toBeNull();
      expect(normalizeViewName('   ')).toBeNull();
      expect(normalizeViewName('\n\t')).toBeNull();
    });
    it('lehnt Nicht-Strings ab', () => {
      expect(normalizeViewName(null)).toBeNull();
      expect(normalizeViewName(undefined)).toBeNull();
      expect(normalizeViewName(7)).toBeNull();
      expect(normalizeViewName({ name: 'x' })).toBeNull();
    });
    it('begrenzt die Länge auf VIEW_NAME_MAX', () => {
      expect(normalizeViewName('a'.repeat(VIEW_NAME_MAX))).toHaveLength(VIEW_NAME_MAX);
      expect(normalizeViewName('a'.repeat(VIEW_NAME_MAX + 1))).toBeNull();
      // erst nach dem Trimmen messen
      expect(normalizeViewName(` ${'a'.repeat(VIEW_NAME_MAX)} `)).toHaveLength(VIEW_NAME_MAX);
    });
    it('entfernt Steuerzeichen', () => {
      expect(normalizeViewName('Etage\u00001')).toBe('Etage 1');
    });
  });

  describe('checkViewState', () => {
    it('akzeptiert einfache Objekte', () => {
      const res = checkViewState({ search: 'drucker', site: 3, defectiveOnly: true });
      expect(res.ok).toBe(true);
      expect(res.bytes).toBeGreaterThan(0);
    });
    it('akzeptiert das leere Objekt (= Filter zurückgesetzt)', () => {
      expect(checkViewState({}).ok).toBe(true);
    });
    it('lehnt Arrays und Einzelwerte ab', () => {
      expect(checkViewState([])).toEqual({ ok: false, reason: 'type', bytes: 0 });
      expect(checkViewState('search=x')).toEqual({ ok: false, reason: 'type', bytes: 0 });
      expect(checkViewState(null)).toEqual({ ok: false, reason: 'type', bytes: 0 });
      expect(checkViewState(undefined)).toEqual({ ok: false, reason: 'type', bytes: 0 });
      expect(checkViewState(5)).toEqual({ ok: false, reason: 'type', bytes: 0 });
    });
    it('lehnt zu große Zustände ab', () => {
      const big = { search: 'x'.repeat(VIEW_STATE_MAX_BYTES) };
      const res = checkViewState(big);
      expect(res.ok).toBe(false);
      expect(res).toMatchObject({ reason: 'size' });
      expect(res.bytes).toBeGreaterThan(VIEW_STATE_MAX_BYTES);
    });
    it('misst Bytes, nicht Zeichen (Umlaute zählen doppelt)', () => {
      expect(checkViewState({ a: 'ä' }).bytes).toBe(checkViewState({ a: 'aa' }).bytes);
    });
    it('verträgt zyklische Strukturen', () => {
      const cyclic: Record<string, unknown> = {};
      cyclic.self = cyclic;
      expect(checkViewState(cyclic)).toEqual({ ok: false, reason: 'type', bytes: 0 });
    });
  });
});
