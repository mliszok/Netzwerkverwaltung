import { useState } from 'react';

/**
 * Klapp-Zustand für gruppierte Listen (Standort/Etage/Raum).
 *
 * Etagen und Räume starten innerhalb ihrer Eltern aufgeklappt. Ob die
 * Standorte offen oder geschlossen STARTEN, entscheidet die Seite über
 * `defaultOpen` – bei kleinen Beständen offen (die Daten sind sofort da), bei
 * großen geschlossen (Übersicht zuerst). Siehe `shouldStartExpanded`.
 *
 * Gespeichert werden je Seite nur Abweichungen vom jeweiligen Standard; sie
 * werden beim nächsten Login zurückgesetzt (s. clearSessionFilters in
 * usePersistentState.ts – der `storageKey` muss daher mit `nv_collapse_` beginnen).
 * Kippt der Standard, weil der Bestand wächst, verlieren gespeicherte
 * Abweichungen ihre Bedeutung; das ist gewollt: Ein bewusst zugeklappter
 * Standort bleibt bis zum nächsten Login zu, danach gilt wieder der Standard.
 *
 * Schlüsselformat aus groupBySiteThenFloor: Standorte `s<id>`/`none` (ohne '-'),
 * Etagen `<siteKey>-f<id>`/`<siteKey>-none` (mit '-').
 */
const isFloorKey = (key: string) => key.includes('-');

/** Schwellen, ab denen eine Liste eingeklappt startet. */
export const EXPAND_MAX_GROUPS = 3;
export const EXPAND_MAX_ROWS = 50;

/**
 * Sollen die Gruppen einer Liste offen starten? Bei wenigen Gruppen ODER
 * wenigen Zeilen ja – dann kostet das Einklappen nur einen Klick, ohne
 * Übersicht zu bringen.
 */
export function shouldStartExpanded(groupCount: number, rowCount: number): boolean {
  return groupCount <= EXPAND_MAX_GROUPS || rowCount <= EXPAND_MAX_ROWS;
}

export function useCollapse(storageKey: string, options: { defaultOpen?: boolean; allKeys?: readonly string[] } = {}) {
  const defaultOpen = options.defaultOpen ?? false;
  // Gespeichert werden nur Abweichungen vom Standard: enthaltene Standort-
  // Schlüssel = anders als der Standard, enthaltene Etagen-Schlüssel = eingeklappt.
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

  const isOpen = (key: string) => {
    if (isFloorKey(key)) return !toggled.has(key);
    return defaultOpen ? !toggled.has(key) : toggled.has(key);
  };
  const toggle = (key: string) => {
    const next = new Set(toggled);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    persist(next);
  };
  const toggledSites = [...toggled].filter((k) => !isFloorKey(k));
  /**
   * Mit allKeys berücksichtigt die Beschriftung auch geschlossene Untergruppen.
   * Ohne allKeys bleibt die bisherige Näherung für Standorte erhalten: Bei
   * offenem Standard gilt „alle offen“, solange nichts weggeklappt wurde; bei
   * geschlossenem Standard, sobald irgendetwas aufgeklappt wurde. toggleAll
   * rechnet mit den tatsächlichen Schlüsseln und trifft deshalb immer.
   */
  const allOpen = options.allKeys
    ? options.allKeys.every(isOpen)
    : defaultOpen
      ? toggledSites.length === 0
      : toggledSites.length > 0;
  /**
   * Umschalten zwischen „alle offen“ und „alle zu“. Welche Menge dafür gespeichert
   * werden muss, hängt vom Standard ab: Bei offenem Standard heißt „alle zu“ =
   * alle Standort-Schlüssel gespeichert, bei geschlossenem Standard = leer.
   */
  const toggleAll = (allKeys: string[]) => {
    const siteKeys = allKeys.filter((k) => !isFloorKey(k));
    const currentlyAllOpen = options.allKeys
      ? allKeys.every(isOpen)
      : defaultOpen
        ? toggledSites.length === 0
        : toggledSites.length >= siteKeys.length;
    const wantOpen = !currentlyAllOpen;
    const storeAll = defaultOpen ? !wantOpen : wantOpen;
    persist(new Set(storeAll ? siteKeys : []));
  };

  return { isOpen, toggle, allOpen, toggleAll };
}
