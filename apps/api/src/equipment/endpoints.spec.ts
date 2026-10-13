import { connectionError, endpointErrors } from './endpoints';
describe('Equipment endpoint contracts', () => {
  const endpoint = (category = 'POWER', connector = 'C13', direction = 'OUTPUT') => ({
    name: 'A',
    category,
    connector,
    direction,
    role: 'Versorgung',
    attributes: {},
  });
  it('separates function, connector and direction', () => {
    expect(connectionError(endpoint(), endpoint('POWER', 'C14', 'INPUT'))).toBeNull();
    expect(connectionError(endpoint(), endpoint('CONSOLE', 'RJ45', 'INPUT'))).toBeTruthy();
    expect(connectionError(endpoint(), endpoint('POWER', 'C13', 'OUTPUT'))).toBeTruthy();
    expect(connectionError(endpoint(), endpoint('POWER', 'C20', 'INPUT'))).toBeTruthy();
    expect(
      connectionError(endpoint('NETWORK', 'SFP', 'BIDIRECTIONAL'), endpoint('NETWORK', 'LC', 'BIDIRECTIONAL')),
    ).toBeNull();
  });
  it('rejects attributes belonging to a different interface and invalid units', () => {
    expect(endpointErrors({ ...endpoint(), attributes: { maxCurrent: 16, voltage: '230', phase: 'L1' } })).toEqual([]);
    expect(endpointErrors({ ...endpoint(), attributes: { baudRate: 9600 } })).not.toEqual([]);
    expect(endpointErrors({ ...endpoint(), attributes: { maxCurrent: -1 } })).not.toEqual([]);
    expect(endpointErrors({ ...endpoint(), attributes: { voltage: true } })).not.toEqual([]);
    expect(endpointErrors({ ...endpoint(), name: '~network-sync~1' })).not.toEqual([]);
  });
});
