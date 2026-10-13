import type { SearchResult, SearchResultType } from '../types';

/** Anzeigename je Treffertyp der globalen Suche. */
export const searchResultTypeLabel: Record<SearchResultType, string> = {
  equipment: 'Infrastruktur',
  switch: 'Netzwerkknoten',
  port: 'Port',
  vlan: 'VLAN',
  room: 'Raum',
  outlet: 'Datendose',
  patchpanel: 'Patchfeld',
  device: 'Gerät',
  rack: 'Rack',
  subnet: 'Subnetz',
  reservation: 'IP-Reservierung',
  rackdevice: 'Rack-Gerät',
  building: 'Gebäude',
  floor: 'Etage',
};

/** Beschriftung auch für unbekannte (neue) Treffertypen. */
export const labelSearchResultType = (t: string): string => (searchResultTypeLabel as Record<string, string>)[t] ?? t;

/**
 * Ziel-Route eines Treffers. Bevorzugt den vom Backend gelieferten `path`;
 * der Fallback deckt ältere Antworten ohne `path` ab.
 */
export function searchResultPath(result: SearchResult): string {
  if (result.path) return result.path;
  switch (result.type) {
    case 'switch':
      return `/switches/${result.id}`;
    case 'port':
      return result.parentId != null
        ? `/switches/${result.parentId}?port=${result.id}`
        : `/search?q=${encodeURIComponent(result.title)}`;
    case 'vlan':
      return `/vlans/${result.id}`;
    case 'room':
      return `/rooms/${result.id}`;
    case 'outlet':
      return `/outlets/${result.id}`;
    case 'patchpanel':
      return `/patchpanels/${result.id}`;
    case 'device':
      return `/devices/${result.id}`;
    case 'rack':
      return `/racks/${result.id}`;
    case 'rackdevice':
      return result.parentId != null ? `/racks/${result.parentId}` : '/racks';
    case 'subnet':
    case 'reservation':
      return '/ipam';
    case 'building':
    case 'floor':
      return '/sites';
    default:
      return `/search?q=${encodeURIComponent(result.title)}`;
  }
}
