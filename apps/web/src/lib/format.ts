import type { Room, Vlan } from '../types';

/** Extrahiert eine lesbare Fehlermeldung aus einem Axios-/API-Fehler. */
export function errorMessage(e: unknown): string {
  const resp = (e as { response?: { data?: { message?: string | string[] } } })?.response;
  const msg = resp?.data?.message;
  if (Array.isArray(msg)) return msg.join(', ');
  return msg ?? 'Unbekannter Fehler';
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
