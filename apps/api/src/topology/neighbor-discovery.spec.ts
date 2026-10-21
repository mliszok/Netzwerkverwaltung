import { vi } from 'vitest';
import { discoverNeighbors, mergeNeighbors } from './neighbor-discovery';
import { fetchLldpNeighbors, type LldpNeighbor } from './snmp-lldp';
import { fetchCdpNeighbors } from './snmp-cdp';

vi.mock('./snmp-lldp', () => ({ fetchLldpNeighbors: vi.fn() }));
vi.mock('./snmp-cdp', () => ({ fetchCdpNeighbors: vi.fn() }));
const neighbor: LldpNeighbor = { localPortNum: 1, localPortName: 'Gi1/0/1', remotePortId: 'Gi1/0/2', remoteSysName: 'peer', remoteMgmtIp: '192.0.2.2' };
const target = { host: '192.0.2.1', port: 161, version: 'v2c' as const };

describe('combined LLDP/CDP discovery', () => {
  it('merges a proven duplicate across long and short Cisco port names', () => {
    const result = mergeNeighbors([neighbor], [{ ...neighbor, localPortNum: 101, localPortName: 'GigabitEthernet1/0/1', remotePortId: 'GigabitEthernet1/0/2' }]);
    expect(result).toEqual([{ ...neighbor, source: 'LLDP_CDP' }]);
  });
  it.each([
    { remoteMgmtIp: '192.0.2.3' }, { remotePortId: 'Gi1/0/3' }, { localPortName: 'Gi1/0/3' },
    { localPortName: undefined }, { remotePortId: undefined },
  ])('does not collapse distinct or insufficiently identified endpoints: %j', overrides => {
    expect(mergeNeighbors([neighbor], [{ ...neighbor, ...overrides }])).toHaveLength(2);
  });
  it('keeps ambiguous observations separate', () => {
    expect(mergeNeighbors([neighbor, neighbor], [neighbor])).toHaveLength(3);
  });
  it('uses the common hostname when one protocol has no management address', () => {
    expect(mergeNeighbors([{ ...neighbor, remoteMgmtIp: undefined }], [neighbor])).toEqual([{ ...neighbor, source: 'LLDP_CDP' }]);
  });
  it('retains CDP-only data when LLDP fails and marks coverage incomplete', async () => {
    vi.mocked(fetchLldpNeighbors).mockRejectedValueOnce(new Error('not accessible'));
    vi.mocked(fetchCdpNeighbors).mockResolvedValueOnce([neighbor]);
    expect(await discoverNeighbors(target)).toEqual({ neighbors: [{ ...neighbor, source: 'CDP' }], complete: false, errors: ['LLDP: not accessible'] });
  });
  it('retains LLDP-only data when CDP fails', async () => {
    vi.mocked(fetchLldpNeighbors).mockResolvedValueOnce([neighbor]);
    vi.mocked(fetchCdpNeighbors).mockRejectedValueOnce(new Error('timeout'));
    expect(await discoverNeighbors(target)).toMatchObject({ neighbors: [{ ...neighbor, source: 'LLDP' }], complete: false, errors: ['CDP: timeout'] });
  });
  it('accepts unsupported MIBs returning empty results', async () => {
    vi.mocked(fetchLldpNeighbors).mockResolvedValueOnce([]);
    vi.mocked(fetchCdpNeighbors).mockResolvedValueOnce([]);
    expect(await discoverNeighbors(target)).toEqual({ neighbors: [], complete: true, errors: [] });
  });
  it('fails when neither protocol could be queried', async () => {
    vi.mocked(fetchLldpNeighbors).mockRejectedValueOnce(new Error('timeout'));
    vi.mocked(fetchCdpNeighbors).mockRejectedValueOnce(new Error('auth'));
    await expect(discoverNeighbors(target)).rejects.toThrow('LLDP: timeout; CDP: auth');
  });
});
