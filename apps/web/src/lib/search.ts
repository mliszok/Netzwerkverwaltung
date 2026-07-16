import type { SearchResult } from '../types';

export const searchResultTypeLabel: Record<SearchResult['type'], string> = {
  switch: 'Netzwerkknoten',
  port: 'Port',
  vlan: 'VLAN',
  room: 'Raum',
  outlet: 'Datendose',
  patchpanel: 'Patchfeld',
  device: 'Gerät',
};

export function searchResultPath(result: SearchResult): string {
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
  }
}
