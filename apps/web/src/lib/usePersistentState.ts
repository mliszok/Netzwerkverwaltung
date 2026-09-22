import { useCallback, useState } from 'react';

/**
 * Alle App-Schlüssel in localStorage beginnen mit `nv_`. Beim Login werden alle
 * Sitzungs-Zustände (Filter, Suchbegriffe, Klappzustände, Umschalter wie
 * `nv_connected_outlets`) zurückgesetzt – AUSSER den hier aufgeführten
 * dauerhaften Einstellungen.
 */
const APP_PREFIX = 'nv_';
const PERSISTENT_KEYS = new Set(['nv_tenant', 'nv_mode']);
const PERSISTENT_PREFIXES = ['nv_recent_'];

const isSessionKey = (key: string) =>
  key.startsWith(APP_PREFIX) && !PERSISTENT_KEYS.has(key) && !PERSISTENT_PREFIXES.some((p) => key.startsWith(p));

/**
 * Beim (erneuten) Login aufrufen: setzt alle gemerkten Filter und Klapp-Zustände
 * auf den Standard zurück („Alle Standorte", alles eingeklappt, leere Suche).
 * Innerhalb einer Login-Session bleiben sie dagegen erhalten – auch über Reload.
 * Mandanten-Auswahl, Farbmodus und „Zuletzt geöffnet" sind bewusst nicht betroffen.
 */
export function clearSessionFilters() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (isSessionKey(key)) localStorage.removeItem(key);
    }
  } catch {
    // Storage blockiert – dann gibt es auch nichts zu löschen.
  }
}

/** Wert aus localStorage lesen (JSON); bei Fehlern/Fehlen `fallback`. */
export function readPersistent<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw != null ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

/** Wert in localStorage schreiben (JSON); leere Werte ('' / null / undefined) löschen den Eintrag. */
export function writePersistent<T>(key: string, value: T) {
  try {
    if (value == null || (value as unknown) === '') localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage voll/blockiert – der Wert gilt dann nur für die Sitzung.
  }
}

/**
 * useState mit localStorage-Persistenz (JSON) – für gespeicherte Tabellen-Filter
 * und Suchbegriffe pro Seite. Leere Werte ('' / null) werden aus dem Storage
 * entfernt, damit kein Datenmüll liegen bleibt. Der Schlüssel MUSS mit `nv_`
 * beginnen, damit er beim Login zurückgesetzt wird.
 */
export function usePersistentState<T>(key: string, initial: T) {
  const [value, setValueState] = useState<T>(() => readPersistent(key, initial));
  const setValue = useCallback(
    (v: T) => {
      setValueState(v);
      writePersistent(key, v);
    },
    [key],
  );
  return [value, setValue] as const;
}
