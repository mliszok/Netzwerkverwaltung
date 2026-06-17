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
