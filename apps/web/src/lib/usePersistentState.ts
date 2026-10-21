import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { queryScope } from '../api/queryScope';

/**
 * Alle App-Schlüssel in localStorage beginnen mit `nv_`. Beim Login werden alle
 * Sitzungs-Zustände (Filter, Suchbegriffe, Klappzustände, Umschalter wie
 * `nv_connected_outlets`) zurückgesetzt – AUSSER den hier aufgeführten
 * dauerhaften Einstellungen.
 */
const APP_PREFIX = 'nv_';
const PERSISTENT_KEYS = new Set(['nv_tenant', 'nv_mode']);
const PERSISTENT_PREFIXES = ['nv_recent_', 'nv_walkthrough_', 'nv_offline_', 'nv_notifications_', 'nv_plan_zoom_', 'nv_navigation_'];
const memory = new Map<string, string | null>();
const readRaw = (key: string) => {
  if (memory.has(key)) return memory.get(key) ?? null;
  try { return localStorage.getItem(key); } catch { return null; }
};
window.addEventListener('storage', (event) => {
  if (event.key) memory.delete(event.key);
  else memory.clear();
});

const isSessionKey = (key: string) =>
  key.startsWith(APP_PREFIX) && !PERSISTENT_KEYS.has(key) && !PERSISTENT_PREFIXES.some((p) => key.startsWith(p));

/**
 * Beim (erneuten) Login aufrufen: setzt alle gemerkten Filter und Klapp-Zustände
 * auf den Standard zurück („Alle Standorte", alles eingeklappt, leere Suche).
 * Innerhalb einer Login-Session bleiben sie dagegen erhalten – auch über Reload.
 * Mandanten-Auswahl, Farbmodus und „Zuletzt geöffnet" sind bewusst nicht betroffen.
 */
export function clearSessionFilters() {
  for (const key of memory.keys()) if (isSessionKey(key)) memory.delete(key);
  try {
    for (const key of Object.keys(localStorage)) {
      if (isSessionKey(key)) localStorage.removeItem(key);
    }
  } catch {
    // Storage blockiert – dann gibt es auch nichts zu löschen.
  }
  window.dispatchEvent(new Event('nv-preferences'));
}

/** Wert aus localStorage lesen (JSON); bei Fehlern/Fehlen `fallback`. */
export function readPersistent<T>(key: string, fallback: T): T {
  try {
    const raw = readRaw(key);
    return raw != null ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

/** Wert in localStorage schreiben (JSON); leere Werte ('' / null / undefined) löschen den Eintrag. */
export function writePersistent<T>(key: string, value: T) {
  const raw = value == null || (value as unknown) === '' ? null : JSON.stringify(value);
  memory.set(key, raw);
  try {
    if (raw == null) localStorage.removeItem(key);
    else localStorage.setItem(key, raw);
  } catch {
    // Storage voll/blockiert – der Wert gilt dann nur für die Sitzung.
  }
  window.dispatchEvent(new Event('nv-preferences'));
}

/**
 * useState mit localStorage-Persistenz (JSON) – für gespeicherte Tabellen-Filter
 * und Suchbegriffe pro Seite. Leere Werte ('' / null) werden aus dem Storage
 * entfernt, damit kein Datenmüll liegen bleibt. Der Schlüssel MUSS mit `nv_`
 * beginnen, damit er beim Login zurückgesetzt wird.
 */
const subscribePreferences = (fn: () => void) => { window.addEventListener('storage', fn); window.addEventListener('nv-preferences', fn); return () => { window.removeEventListener('storage', fn); window.removeEventListener('nv-preferences', fn); }; };
export function usePersistentState<T>(key: string, initial: T) {
  const scopedKey = key + '_' + queryScope.key;
  const raw = useSyncExternalStore(subscribePreferences, () => readRaw(scopedKey));
  const value = useMemo(() => { try { return raw == null ? initial : JSON.parse(raw) as T; } catch { return initial; } }, [raw, initial]);
  const setValue = useCallback((v: T) => writePersistent(scopedKey, v), [scopedKey]);
  return [value, setValue] as const;
}
