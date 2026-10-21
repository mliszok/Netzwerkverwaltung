import { vi } from 'vitest';
import type { Session, Varbind } from 'net-snmp';
import * as client from './snmp-client';
import { fetchCdpNeighbors, parseCdpNeighbors } from './snmp-cdp';
import { fetchIfStatus, fetchLldpNeighbors } from './snmp-lldp';

vi.mock('./snmp-client', async () => ({
  ...(await vi.importActual<typeof import('./snmp-client')>('./snmp-client')),
  createSession: vi.fn(), walk: vi.fn(),
}));
const CACHE = '1.3.6.1.4.1.9.9.23.1.2.1.1';
const vb = (oid: string, value: Varbind['value']): Varbind => ({ oid, value, type: 4 });
const column = (n: number, value: Varbind['value'], row = '101.1') => vb(`${CACHE}.${n}.${row}`, value);
const target: client.SnmpTarget = { host: '192.0.2.1', port: 161, version: 'v2c' };

describe('CDP SNMP reader', () => {
  const close = vi.fn();
  beforeEach(() => {
    close.mockReset();
    vi.mocked(client.createSession).mockReturnValue({ close } as unknown as Session);
    vi.mocked(client.walk).mockReset();
  });
  it('joins by ifIndex and device index, prefers ifName/sysName and primary IPv4', () => {
    const rows = parseCdpNeighbors([
      column(6, Buffer.from('device-id')), column(7, Buffer.from('GigabitEthernet1/0/2')),
      column(17, Buffer.from('neighbor.example.test')), column(3, 1), column(4, Buffer.from([192, 0, 2, 2])),
      column(19, 1), column(20, Buffer.from([192, 0, 2, 3])),
      column(6, Buffer.from('second'), '101.2'), column(7, Buffer.from('Gi1/0/3'), '101.2'),
    ], [vb(client.IF_OID.ifName + '.101', Buffer.from('Gi1/0/1'))], [vb(client.IF_OID.ifDescr + '.101', Buffer.from('long name'))]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ localPortNum: 101, localPortName: 'Gi1/0/1', remoteSysName: 'neighbor.example.test', remoteMgmtIp: '192.0.2.3', remotePortId: 'GigabitEthernet1/0/2' });
    expect(rows[1].remoteSysName).toBe('second');
    expect(rows[1].remoteMgmtIp).toBeUndefined();
  });
  it('falls back to ifDescr, device ID and the address TLV when primary management is IPv6', () => {
    const [row] = parseCdpNeighbors([column(6, Buffer.from('neighbor')), column(19, 20), column(20, Buffer.alloc(16)), column(3, 1), column(4, Buffer.from([192, 0, 2, 9]))], [], [vb(client.IF_OID.ifDescr + '.101', Buffer.from('GigabitEthernet1/0/1'))]);
    expect(row).toMatchObject({ remoteSysName: 'neighbor', remoteMgmtIp: '192.0.2.9', localPortName: 'GigabitEthernet1/0/1' });
  });
  it.each([Buffer.alloc(3), Buffer.alloc(4), '192.0.2.9'])('does not invent IPv4 addresses from malformed or zero address values: %s', address => {
    const [row] = parseCdpNeighbors([column(6, 'neighbor'), column(3, 1), column(4, address)], [], []);
    expect(row.remoteMgmtIp).toBeUndefined();
  });
  it('ignores malformed row indexes and rows without a neighbor identity', () => {
    expect(parseCdpNeighbors([column(7, 'Gi1/0/2'), column(6, 'x', '101.2.extra'), column(6, 'x', '-1.1'), column(6, 'x', '0.1'), vb('1.2.3.6.101.1', 'x')], [], [])).toEqual([]);
  });
  it('skips interface walks for an unsupported CDP MIB and closes the session', async () => {
    vi.mocked(client.walk).mockResolvedValue([]);
    expect(await fetchCdpNeighbors(target)).toEqual([]);
    expect(client.walk).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
  });
  it('closes the session on a CDP walk failure', async () => {
    vi.mocked(client.walk).mockRejectedValue(new Error('timeout'));
    await expect(fetchCdpNeighbors(target)).rejects.toThrow('timeout');
    expect(close).toHaveBeenCalledTimes(1);
  });
  it('retains CDP neighbors when optional interface naming tables are inaccessible', async () => {
    vi.mocked(client.walk).mockImplementation(async (_session, oid) => {
      if (oid === CACHE) return [column(6, 'neighbor')];
      throw new Error('not permitted');
    });
    expect(await fetchCdpNeighbors(target)).toMatchObject([{ remoteSysName: 'neighbor' }]);
    expect(close).toHaveBeenCalledTimes(1);
  });
  it('keeps the existing LLDP reader working after the shared session helpers move', async () => {
    vi.mocked(client.walk).mockImplementation(async (_session, oid) => {
      const values: Record<string, Varbind[]> = {
        '1.0.8802.1.1.2.1.4.1.1.5': [vb(oid + '.0.1.1', Buffer.from('chassis'))],
        '1.0.8802.1.1.2.1.4.1.1.7': [vb(oid + '.0.1.1', Buffer.from('Gi1/0/2'))],
        '1.0.8802.1.1.2.1.3.7.1.3': [vb(oid + '.1', Buffer.from('Gi1/0/1'))],
      };
      return values[oid] ?? [];
    });
    expect(await fetchLldpNeighbors(target)).toMatchObject([{ localPortNum: 1, localPortName: 'Gi1/0/1', remoteChassisId: 'chassis', remotePortId: 'Gi1/0/2' }]);
    expect(close).toHaveBeenCalledTimes(1);
  });
  it('keeps IF-MIB link status and ifName priority unchanged', async () => {
    vi.mocked(client.walk).mockImplementation(async (_session, oid) => [vb(oid + '.101', oid === client.IF_OID.ifOperStatus ? 1 : Buffer.from(oid === client.IF_OID.ifName ? 'Gi1/0/1' : 'GigabitEthernet1/0/1'))]);
    expect(await fetchIfStatus(target)).toEqual([{ ifIndex: 101, name: 'Gi1/0/1', up: true }]);
    expect(close).toHaveBeenCalledTimes(1);
  });
  it('reads LLDP management addresses by full neighbor index, not just the local port', async () => {
    vi.mocked(client.walk).mockImplementation(async (_session, oid) => {
      if (oid.endsWith('.1.4.1.1.5')) return [vb(oid + '.0.1.1', 'first'), vb(oid + '.0.1.2', 'second')];
      if (oid.endsWith('.1.4.2.1')) return [vb(oid + '.3.0.1.1.1.4.192.0.2.10', 2), vb(oid + '.3.0.1.2.1.4.192.0.2.20', 2)];
      return [];
    });
    const rows = await fetchLldpNeighbors(target);
    expect(rows.map(row => [row.remoteChassisId, row.remoteMgmtIp])).toEqual([['first', '192.0.2.10'], ['second', '192.0.2.20']]);
  });
});
