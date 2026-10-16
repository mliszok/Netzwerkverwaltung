import type { SnmpTarget } from './snmp-client';
import { fetchLldpNeighbors, type LldpNeighbor } from './snmp-lldp';
import { fetchCdpNeighbors } from './snmp-cdp';
import { normDiscoveryPortName as normPortName } from './snmp-helpers';

export type DiscoverySource = 'LLDP' | 'CDP' | 'LLDP_CDP';
export type DiscoveredNeighbor = LldpNeighbor & { source: DiscoverySource };

/** Only merge a proven same endpoint; LLDP port numbers and CDP ifIndex are not interchangeable. */
export function mergeNeighbors(lldp: LldpNeighbor[], cdp: LldpNeighbor[]): DiscoveredNeighbor[] {
  const result: DiscoveredNeighbor[] = lldp.map(neighbor => ({ ...neighbor, source: 'LLDP' }));
  for (const neighbor of cdp) {
    const local = normPortName(neighbor.localPortName), remote = normPortName(neighbor.remotePortId);
    const same = result.filter(existing => {
      if (existing.source !== 'LLDP' || !local || !remote || normPortName(existing.localPortName) !== local || normPortName(existing.remotePortId) !== remote) return false;
      if (existing.remoteMgmtIp && neighbor.remoteMgmtIp) return existing.remoteMgmtIp === neighbor.remoteMgmtIp;
      const sameName = !!neighbor.remoteSysName && existing.remoteSysName?.toLowerCase() === neighbor.remoteSysName.toLowerCase();
      const sameChassis = !!neighbor.remoteChassisId && existing.remoteChassisId?.toLowerCase() === neighbor.remoteChassisId.toLowerCase();
      return sameName || sameChassis;
    });
    if (same.length !== 1) { result.push({ ...neighbor, source: 'CDP' }); continue; }
    const existing = same[0];
    existing.source = 'LLDP_CDP';
    existing.remoteMgmtIp ??= neighbor.remoteMgmtIp;
    existing.remoteSysName ||= neighbor.remoteSysName;
  }
  return result;
}

/** Partial results remain usable, but are not proof that an undocumented neighbor is absent. */
export async function discoverNeighbors(target: SnmpTarget) {
  const observations = await Promise.allSettled([fetchLldpNeighbors(target), fetchCdpNeighbors(target)]);
  const errors = observations.flatMap((result, index) => result.status === 'rejected'
    ? [`${index === 0 ? 'LLDP' : 'CDP'}: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`] : []);
  if (observations.every(result => result.status === 'rejected')) throw new Error(errors.join('; '));
  const [lldp, cdp] = observations;
  return {
    neighbors: mergeNeighbors(lldp.status === 'fulfilled' ? lldp.value : [], cdp.status === 'fulfilled' ? cdp.value : []),
    complete: !errors.length,
    errors,
  };
}
