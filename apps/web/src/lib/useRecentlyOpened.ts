import { useEffect, useSyncExternalStore } from 'react';
import { useTenant } from '../store/tenant';
import { readPersistent, writePersistent } from './usePersistentState';

/**
 * „Zuletzt geöffnet" – Detailseiten melden sich beim Öffnen, das Dashboard zeigt
 * die letzten Einträge. Ablage in localStorage je Mandant (`nv_recent_<tenantId>`),
 * überlebt den Login-Reset (s. usePersistentState.ts).
 */
export interface RecentItem {
  /** Route der Detailseite, z. B. `/racks/12` (dient auch als eindeutiger Schlüssel). */
  path: string;
  /** Anzeigename, z. B. Hostname oder Rack-Name. */
  label: string;
  /** Objekttyp in lesbarer Form, z. B. „Rack", „Netzwerkknoten". */
  type: string;
  /** Optionale Zweitzeile (Raum, Standort …). */
  sub?: string;
  /** Zeitpunkt des letzten Öffnens (ms seit Epoche). */
  at: number;
}

export const RECENT_LIMIT = 5;
const storageKey = (tenantId: number | null) => `nv_recent_${tenantId ?? 'none'}`;

// Kleiner Event-Bus, damit das Dashboard auf Änderungen reagiert (auch aus anderen Tabs).
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key?.startsWith('nv_recent_')) notify();
  });
}

export function readRecentlyOpened(tenantId: number | null): RecentItem[] {
  const list = readPersistent<RecentItem[]>(storageKey(tenantId), []);
  return Array.isArray(list) ? list : [];
}

export function recordRecentlyOpened(tenantId: number | null, item: Omit<RecentItem, 'at'>) {
  const rest = readRecentlyOpened(tenantId).filter((r) => r.path !== item.path);
  writePersistent(storageKey(tenantId), [{ ...item, at: Date.now() }, ...rest].slice(0, RECENT_LIMIT));
  notify();
}

export function clearRecentlyOpened(tenantId: number | null) {
  writePersistent(storageKey(tenantId), null);
  notify();
}

/**
 * In Detailseiten aufrufen, sobald das Objekt geladen ist:
 *
 *   useRecentlyOpened(rack && { path: `/racks/${rack.id}`, label: rack.name, type: 'Rack', sub: roomLabel(rack.room) });
 *
 * `null`/`undefined` (noch nicht geladen) wird ignoriert; erneutes Öffnen schiebt
 * den Eintrag nach vorn.
 */
export function useRecentlyOpened(item: Omit<RecentItem, 'at'> | null | undefined | false) {
  const tenantId = useTenant((s) => s.currentId);
  const path = item ? item.path : null;
  const label = item ? item.label : null;
  const type = item ? item.type : null;
  const sub = item ? item.sub : undefined;
  useEffect(() => {
    if (!path || !label || !type) return;
    recordRecentlyOpened(tenantId, { path, label, type, sub });
  }, [tenantId, path, label, type, sub]);
}

// Snapshot-Cache, damit useSyncExternalStore eine stabile Referenz bekommt.
let cacheKey = '';
let cacheValue: RecentItem[] = [];
let cacheVersion = 0;
let version = 0;
const bump = () => {
  version += 1;
};
listeners.add(bump);

/** Liste der zuletzt geöffneten Objekte des aktuellen Mandanten (reaktiv). */
export function useRecentlyOpenedList(): RecentItem[] {
  const tenantId = useTenant((s) => s.currentId);
  const key = storageKey(tenantId);
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    () => {
      if (cacheKey !== key || cacheVersion !== version) {
        cacheKey = key;
        cacheVersion = version;
        cacheValue = readRecentlyOpened(tenantId);
      }
      return cacheValue;
    },
    () => [],
  );
}
