import { useState } from 'react';

/**
 * Klapp-Zustand für gruppierte Listen (Standort/Etage).
 *
 * Standard: Standorte EINgeklappt; Etagen (innerhalb eines aufgeklappten
 * Standorts) offen. Abweichungen vom Standard werden je Seite in localStorage
 * gemerkt und beim nächsten Login zurückgesetzt (s. clearSessionFilters in
 * usePersistentState.ts – der `storageKey` muss daher mit `nv_collapse_` beginnen).
 *
 * Schlüsselformat aus groupBySiteThenFloor: Standorte `s<id>`/`none` (ohne '-'),
 * Etagen `<siteKey>-f<id>`/`<siteKey>-none` (mit '-').
 */
const isFloorKey = (key: string) => key.includes('-');

export function useCollapse(storageKey: string) {
  // Gespeichert werden nur Abweichungen vom Standard: enthaltene
  // Standort-Schlüssel = aufgeklappt, enthaltene Etagen-Schlüssel = eingeklappt.
  const [toggled, setToggled] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      return new Set(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      return new Set();
    }
  });
  const persist = (next: Set<string>) => {
    setToggled(next);
    try {
      if (next.size === 0) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, JSON.stringify([...next]));
    } catch {
      // Storage blockiert – der Zustand gilt dann nur bis zum Verlassen der Seite.
    }
  };

  const isOpen = (key: string) => (isFloorKey(key) ? !toggled.has(key) : toggled.has(key));
  const toggle = (key: string) => {
    const next = new Set(toggled);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    persist(next);
  };
  /** True, sobald mindestens ein Standort aufgeklappt ist (steuert die Button-Beschriftung). */
  const allOpen = [...toggled].some((k) => !isFloorKey(k));
  /** Umschalten: alle Standorte aufklappen bzw. zurück auf den Standard (alles eingeklappt). */
  const toggleAll = (allKeys: string[]) =>
    persist(allOpen ? new Set() : new Set(allKeys.filter((k) => !isFloorKey(k))));

  return { isOpen, toggle, allOpen, toggleAll };
}
