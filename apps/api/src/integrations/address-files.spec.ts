import { parseAddressFile, renderAddressFile } from './address-files';
describe('Address interchange', () => {
  it('normalizes Windows DHCP reservations and preserves quoted descriptions', () => {
    expect(parseAddressFile('IPAddress;Name;ClientId;Description\n192.168.2.3;printer;00-11-22-33-44-55;"Floor; 2"', 'CSV').rows).toEqual([{ ipAddress: '192.168.2.3', hostname: 'printer', macAddress: '00:11:22:33:44:55', description: 'Floor; 2' }]);
  });
  it('resolves DNS origins but never executes includes or silently guesses omitted owners', () => {
    expect(parseAddressFile('$ORIGIN example.test.\nserver 3600 IN A 192.0.2.4\n@ IN AAAA ::1', 'BIND_A')).toMatchObject({ rows: [{ hostname: 'server.example.test', ipAddress: '192.0.2.4' }], warnings: [expect.any(String)] });
    expect(() => parseAddressFile('$INCLUDE /etc/passwd', 'BIND_A')).toThrow();
    expect(() => parseAddressFile('  IN A 192.0.2.4', 'BIND_A')).toThrow();
  });
  it('imports only complete static DHCP reservations and rejects duplicate IPs/MACs', () => {
    expect(parseAddressFile('host pc { hardware ethernet 00:11:22:33:44:55; fixed-address 192.0.2.4; }', 'ISC_DHCP').rows[0].hostname).toBe('pc');
    expect(() => parseAddressFile('host pc { fixed-address 192.0.2.4; }', 'ISC_DHCP')).toThrow();
    expect(() => parseAddressFile('ipAddress\n192.0.2.4\n192.0.2.4', 'CSV')).toThrow();
    expect(() => parseAddressFile('ipAddress,macAddress\n192.0.2.4,00:11:22:33:44:55\n192.0.2.5,00-11-22-33-44-55', 'CSV')).toThrow();
  });
  it('exports safe snippets and reports entries missing required DHCP information', () => {
    const rows = [{ ipAddress: '192.0.2.4', hostname: 'pc.example.test', macAddress: null, description: '=WEBSERVICE("private")' }];
    expect(renderAddressFile(rows, 'CSV').text).toContain("'=WEBSERVICE");
    expect(renderAddressFile(rows, 'BIND_A').text).toBe('pc.example.test. IN A 192.0.2.4\n');
    expect(renderAddressFile(rows, 'ISC_DHCP')).toMatchObject({ exported: 0, skipped: 1 });
  });
});
