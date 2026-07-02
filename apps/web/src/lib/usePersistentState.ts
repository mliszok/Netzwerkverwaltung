import { useState } from 'react';

/** Präfixe aller gemerkten Listen-Zustände (Standort-, Such-, Status-Filter, Klappzustand). */
const SESSION_KEY_PREFIXES = ['nv_filter_', 'nv_search_', 'nv_status_', 'nv_defective_', 'nv_collapse_'];

/**
 * Beim (erneuten) Login aufrufen: setzt alle gemerkten Filter und Klapp-Zustände
 * auf den Standard zurück („Alle Standorte", alles eingeklappt, leere Suche).
 * Innerhalb einer Login-Session bleiben sie dagegen erhalten – auch über Reload.
 * Die Mandanten-Auswahl ist bewusst nicht betroffen.
 */
export function clearSessionFilters() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (SESSION_KEY_PREFIXES.some((p) => key.startsWith(p))) localStorage.removeItem(key);
    }
  } catch {
    // Storage blockiert – dann gibt es auch nichts zu löschen.
  }
}

/**
 * useState mit localStorage-Persistenz (JSON) – für gespeicherte Tabellen-Filter
 * und Suchbegriffe pro Seite (analog zu useSiteFilter). Leere Werte ('' / null)
 * werden aus dem Storage entfernt, damit kein Datenmüll liegen bleibt.
 */
export function usePersistentState<T>(key: string, initial: T) {
  const [value, setValueState] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw != null ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  });
  const setValue = (v: T) => {
    setValueState(v);
    try {
      if (v == null || v === '') localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(v));
    } catch {
      // Storage voll/blockiert – der Filter gilt dann nur für die Sitzung.
    }
  };
  return [value, setValue] as const;
}
