import type { Varbind } from 'net-snmp';
import { bufToStr, createSession, IF_OID, lastIndex, walk, type SnmpTarget } from './snmp-client';
import type { LldpNeighbor } from './snmp-lldp';

// CISCO-CDP-MIB: cache rows are indexed by local ifIndex + neighbor device index.
// https://github.com/cisco/cisco-mibs/blob/main/v2/CISCO-CDP-MIB.my
const CACHE = '1.3.6.1.4.1.9.9.23.1.2.1.1';

/** CiscoNetworkProtocol ip(1): the address is exactly four binary octets. */
function ipv4(type: unknown, address: unknown): string | undefined {
  if (Number(type) !== 1 || !Buffer.isBuffer(address) || address.length !== 4) return;
  const ip = [...address].join('.');
  return ip === '0.0.0.0' ? undefined : ip;
}

export function parseCdpNeighbors(cache: Varbind[], names: Varbind[], descriptions: Varbind[]): LldpNeighbor[] {
  const localNames = new Map<string, string>();
  for (const vb of [...descriptions, ...names]) {
    const name = bufToStr(vb.value);
    if (name) localNames.set(lastIndex(vb.oid), name);
  }
  const rows = new Map<string, { ifIndex: number; columns: Map<number, unknown> }>();
  for (const vb of cache) {
    if (!vb.oid.startsWith(CACHE + '.')) continue;
    const parts = vb.oid.slice(CACHE.length + 1).split('.');
    if (parts.length !== 3 || !parts.every(part => /^\d+$/.test(part))) continue;
    const [column, ifIndex, deviceIndex] = parts.map(Number);
    if (ifIndex <= 0 || ifIndex > 2147483647 || deviceIndex <= 0 || deviceIndex > 2147483647) continue;
    const key = `${ifIndex}.${deviceIndex}`;
    const row = rows.get(key) ?? { ifIndex, columns: new Map<number, unknown>() };
    row.columns.set(column, vb.value);
    rows.set(key, row);
  }
  return [...rows.values()].flatMap(({ ifIndex, columns }) => {
    const deviceId = bufToStr(columns.get(6));
    const sysName = bufToStr(columns.get(17)) || deviceId;
    if (!deviceId && !sysName) return [];
    return [{
      localPortNum: ifIndex,
      localPortName: localNames.get(String(ifIndex)),
      remoteChassisId: deviceId,
      remoteSysName: sysName,
      remotePortId: bufToStr(columns.get(7)),
      remoteMgmtIp: ipv4(columns.get(19), columns.get(20)) ?? ipv4(columns.get(3), columns.get(4)),
    }];
  });
}

/** Reads CDP without changing the device configuration. An unsupported MIB yields no rows. */
export async function fetchCdpNeighbors(target: SnmpTarget): Promise<LldpNeighbor[]> {
  const session = createSession(target);
  try {
    const cache = await walk(session, CACHE);
    if (!cache.length) return [];
    const [names, descriptions] = await Promise.all([
      walk(session, IF_OID.ifName).catch(() => [] as Varbind[]),
      walk(session, IF_OID.ifDescr).catch(() => [] as Varbind[]),
    ]);
    return parseCdpNeighbors(cache, names, descriptions);
  } finally {
    try { session.close(); } catch { /* A failed close must not hide the scan result. */ }
  }
}
