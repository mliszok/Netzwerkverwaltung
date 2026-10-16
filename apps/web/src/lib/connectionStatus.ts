import { useSyncExternalStore } from 'react';
import type { ConnectionState, ConnectionStatus, Port } from '../types';

export const connectionLabels: Record<ConnectionState, string> = {
  CONNECTED: 'Bis Endgerät dokumentiert',
  PATCHED: 'Ohne Endgerät',
  INCOMPLETE: 'Strecke unvollständig',
  ERROR: 'Defekt / Konflikt',
  FREE: 'Laut Dokumentation frei',
  UPLINK: 'Trunk / Uplink',
  NOT_REQUIRED: 'Kein Kabelanschluss vorgesehen',
  EXTERNAL: 'Fremdnutzung',
};
export const deviceConnectionLabels: Record<ConnectionState, string> = {
  ...connectionLabels,
  CONNECTED: 'Mit Switch verbunden',
  INCOMPLETE: 'Switch-Verbindung fehlt',
  FREE: 'Nicht zugeordnet',
  ERROR: 'Anschluss gestört',
};
export const connectionColors: Record<ConnectionState, string> = {
  CONNECTED: '#2e7d32',
  PATCHED: '#f9a825',
  INCOMPLETE: '#e87500',
  ERROR: '#c62828',
  FREE: '#616161',
  UPLINK: '#1976d2',
  NOT_REQUIRED: '#546e7a',
  EXTERNAL: '#6d4c81',
};
export const connectionSymbols: Record<ConnectionState, string> = {
  CONNECTED: '✓',
  PATCHED: '○',
  INCOMPLETE: '!',
  ERROR: '!',
  FREE: '–',
  UPLINK: '↔',
  NOT_REQUIRED: '–',
  EXTERNAL: '↗',
};
/** API liefert die Bewertung; Fallback nur für ältere Kurzreferenzen in Ketten. */
export function portConnection(port: Pick<Port, 'status' | 'connectionStatus'>): ConnectionStatus {
  const state = (
    {
      ACTIVE: 'CONNECTED',
      PATCHED: 'PATCHED',
      FREE: 'FREE',
      UPLINK: 'UPLINK',
      ERROR: 'ERROR',
      RESERVED: 'EXTERNAL',
    } as const
  )[port.status];
  return port.connectionStatus ?? { state, reason: 'Dokumentierte Portbelegung; keine Prüfung der Erreichbarkeit.' };
}

export const LINK_FRESH_MS = 15 * 60_000;
export function observedLink(port: { linkActive?: boolean | null; linkStatusAt?: string | null }, now: number) {
  const at = port.linkStatusAt ? Date.parse(port.linkStatusAt) : NaN;
  if (port.linkActive == null || !Number.isFinite(at) || at > now + 60_000)
    return { state: 'UNKNOWN', label: 'Link unbekannt', color: '#616161' } as const;
  if (now - at > LINK_FRESH_MS) return { state: 'STALE', label: 'Link-Abfrage veraltet', color: '#616161' } as const;
  return port.linkActive
    ? ({ state: 'UP', label: 'Link aktiv', color: '#2e7d32' } as const)
    : ({ state: 'DOWN', label: 'Kein Link', color: '#c62828' } as const);
}

// Ein gemeinsamer Takt statt eines Timers je Port. Aktualisiert auch offene Seiten.
let observationTime = Date.now();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  if (!timer) {
    observationTime = Date.now();
    timer = setInterval(() => {
      observationTime = Date.now();
      listeners.forEach((notify) => notify());
    }, 30_000);
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      clearInterval(timer);
      timer = undefined;
    }
  };
};
export const useObservationTime = () => useSyncExternalStore(subscribe, () => observationTime);
