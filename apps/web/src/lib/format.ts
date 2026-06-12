import type { Room } from '../types';

/** Extrahiert eine lesbare Fehlermeldung aus einem Axios-/API-Fehler. */
export function errorMessage(e: unknown): string {
  const resp = (e as { response?: { data?: { message?: string | string[] } } })?.response;
  const msg = resp?.data?.message;
  if (Array.isArray(msg)) return msg.join(', ');
  return msg ?? 'Unbekannter Fehler';
}

/** Voller Pfad eines Raums: Standort / Gebäude / Etage / Raum (soweit geladen). */
export function roomLabel(r: Room): string {
  return [r.floor?.building?.site?.name, r.floor?.building?.name, r.floor?.name, r.name]
    .filter(Boolean)
    .join(' / ');
}
