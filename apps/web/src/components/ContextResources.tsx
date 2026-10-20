import { useLocation } from 'react-router-dom';
import { ObjectResources } from './ObjectResources';
const kinds: Record<string, string> = { devices: 'device', outlets: 'outlet', patchpanels: 'patchpanel', rooms: 'room', racks: 'rack', switches: 'switch', patchplans: 'patchplan' };
export function ContextResources() {
  const location = useLocation();
  const match = /^\/(devices|outlets|patchpanels|rooms|racks|switches|patchplans)\/(\d+)$/.exec(location.pathname);
  return match ? <ObjectResources key={location.pathname} kind={kinds[match[1]]} objectId={Number(match[2])} /> : null;
}
