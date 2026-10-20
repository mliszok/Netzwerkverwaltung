import { hashKey, QueryClient } from '@tanstack/react-query';
import { useApprovalProposal } from '../store/approvalProposal';
let userId: number | null = null;
let tenantId: number | null = null;
let epoch = 0;
let client: QueryClient | undefined;
export const queryScope = {
  get tenantId() { return tenantId; },
  get epoch() { return epoch; },
  get key() { return 'u' + (userId ?? 'guest') + '_t' + (tenantId ?? 'none'); },
  hash: (key: readonly unknown[]) => hashKey([userId, tenantId, key]),
  attach(value: QueryClient) { client = value; },
  changed(path: string) {
    if (/\/preview$/.test(path) || /^\/patchplans\/\d+\/check$/.test(path)) return;
    const area = path.split('/').filter(Boolean)[0];
    if (!area || ['auth', 'saved-views', 'system', 'audit'].includes(area)) return;
    const derived = new Set(['documentation', 'documentation-history', 'documentation-worklist', 'dashboard', 'consistency', 'audit', 'history', 'search', 'resources', 'workflows', 'notifications']);
    ['rack-photo-history', 'rack-photo-changes'].forEach(key => derived.add(key));
    const connected = new Set(['device', 'devices', 'outlet', 'outlets', 'ports', 'switch', 'switches', 'patchpanel', 'patchpanels', 'rack', 'racks', 'room', 'rooms', 'floor-plans', 'subnet', 'subnets', 'ip-reservations', 'ipam-lookup', 'vlan', 'vlans', 'patchplan', 'patchplans', 'topology-links', 'topology-drift']);
    const topology = new Set(['topology-scans', 'topology-scan', 'switch-snmp', 'snmp-default']);
    ['equipment', 'equipment-types', 'equipment-references', 'equipment-endpoints', 'rack-free-slots'].forEach(key => connected.add(key));
    // Eine Abhängigkeitsmatrix für alle Schreibwege, auch ohne useMutation.
    void client?.invalidateQueries({ predicate: (query) => {
      const key = String(query.queryKey[0]);
      return derived.has(key) || connected.has(key) || (area === 'topology' && topology.has(key)) || key === area;
    }});
  },
  set(user: number | null, tenant: number | null) {
    if (user === userId && tenant === tenantId) return;
    epoch++;
    useApprovalProposal.getState().set(undefined);
    void client?.cancelQueries();
    client?.clear();
    userId = user; tenantId = tenant;
  },
  user(id: number | null) { this.set(id, id == null ? null : tenantId); },
  tenant(id: number | null) { this.set(userId, id); },
};
