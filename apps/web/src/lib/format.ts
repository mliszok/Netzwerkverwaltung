import type { Room, Vlan } from '../types';

/** Extrahiert eine lesbare Fehlermeldung aus einem Axios-/API-Fehler. */
export function errorMessage(e: unknown): string {
  const err = e as {
    response?: { data?: { message?: string | string[] }; status?: number };
    code?: string;
    message?: string;
  };
  const msg = err?.response?.data?.message;
  if (Array.isArray(msg)) return msg.join(', ');
  if (msg) return msg;
  // Kein JSON-Body (Timeout, Netzwerk- oder Serverfehler): aussagekräftiger als „Unbekannt".
  if (err?.code === 'ECONNABORTED') return 'Zeitüberschreitung – der Server hat nicht rechtzeitig geantwortet.';
  const status = err?.response?.status;
  if (status) return `Serverfehler (HTTP ${status}).`;
  if (err?.message) return err.message;
  return 'Unbekannter Fehler';
}

/** HTTP-Status eines Axios-/API-Fehlers (undefined bei Netzwerkfehlern). */
export function errorStatus(e: unknown): number | undefined {
  return (e as { response?: { status?: number } } | undefined)?.response?.status;
}

/** True, wenn der Fehler ein „Nicht gefunden" (HTTP 404) ist. */
export function isNotFoundError(e: unknown): boolean {
  return errorStatus(e) === 404;
}

type DateInput = string | number | Date | null | undefined;

function toDate(v: DateInput): Date | null {
  if (v == null || v === '') return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Datum + Uhrzeit im deutschen Format („17.09.2026, 14:05"); leer → „–". */
export function formatDateTime(v: DateInput, empty = '–'): string {
  const d = toDate(v);
  return d ? d.toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : empty;
}

/** Nur das Datum im deutschen Format („17.09.2026"); leer → „–". */
export function formatDate(v: DateInput, empty = '–'): string {
  const d = toDate(v);
  return d ? d.toLocaleDateString('de-DE') : empty;
}

/** Zählangabe mit korrektem Singular/Plural, z. B. „1 Raum" / „3 Räume". */
export function countLabel(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/** Voller Pfad eines Raums: Standort / Gebäude / Etage / Raum (soweit geladen). */
export function roomLabel(r: Room): string {
  return [r.floor?.building?.site?.name, r.floor?.building?.name, r.floor?.name, r.name]
    .filter(Boolean)
    .join(' / ');
}

/** VLAN-Zeile eines Ports: untagged-VLAN plus getaggte VLANs (leer wenn keins). */
export function vlanText(p: { vlan?: Vlan | null; taggedVlans?: { vlan: Vlan }[] }): string {
  const parts: string[] = [];
  if (p.vlan) parts.push(`${p.vlan.vlanId} ${p.vlan.name}`);
  for (const t of p.taggedVlans ?? []) parts.push(`${t.vlan.vlanId} ${t.vlan.name} (tagged)`);
  return parts.join(', ');
}
