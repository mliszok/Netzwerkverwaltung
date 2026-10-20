import { parseConfig } from './config-parser';
import { configPortKey, portList, vlanList } from './config-types';

describe('offline configuration parsers', () => {
  it('requires explicit Ubiquiti membership and egress information rather than treating PVID as an untagged VLAN', () => {
    const result = parseConfig('interface 0/1\n description Desk\n vlan pvid 10\n vlan participation include 10,20\n no vlan tagging 10\n vlan tagging 20\nexit', 'UBIQUITI_SWITCH');
    expect(result.errors).toEqual([]);
    expect(result.ports[0]).toMatchObject({ name: '0/1', untagged: 10, tagged: [20], description: 'Desk' });
    expect(result.ports[0].mode).toBeUndefined();
    const incomplete = parseConfig('interface 0/1\n vlan pvid 10\n vlan participation include 10', 'UBIQUITI_SWITCH');
    expect(incomplete.ports[0].untagged).toBeUndefined();
    expect(incomplete.warnings.length).toBeGreaterThan(0);
  });
  it('reads Cisco access/voice and finite trunk lists in command order', () => {
    const result = parseConfig(
      `vlan 10\n name Data\n!\nvlan 20\n name Voice\n!\ninterface GigabitEthernet1/0/1\n description Workplace\n switchport mode access\n switchport access vlan 10\n switchport voice vlan 20\n!\ninterface Gi1/0/2\n switchport mode trunk\n switchport trunk native vlan 10\n switchport trunk allowed vlan 10,20-22\n switchport trunk allowed vlan add 30\n switchport trunk allowed vlan remove 21\n switchport nonegotiate\n!`,
      'CISCO_IOS',
    );
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.vlans.map((vlan) => [vlan.vlanId, vlan.name])).toEqual([
      [10, 'Data'],
      [20, 'Voice'],
    ]);
    expect(result.ports[0]).toMatchObject({
      name: 'GigabitEthernet1/0/1',
      description: 'Workplace',
      mode: 'ACCESS',
      untagged: 10,
      tagged: [20],
    });
    expect(result.ports[1]).toMatchObject({ mode: 'TRUNK', untagged: 10, tagged: [10, 20, 22, 30] });
  });
  it('expands bounded Cisco interface ranges', () => {
    const result = parseConfig(
      'interface range GigabitEthernet 1/0/1 - 3\n description Range\n switchport mode access\n switchport access vlan 10',
      'CISCO_IOS',
    );
    expect(result.ports.map((port) => port.name)).toEqual([
      'GigabitEthernet1/0/1',
      'GigabitEthernet1/0/2',
      'GigabitEthernet1/0/3',
    ]);
    expect(result.ports.every((port) => port.untagged === 10)).toBe(true);
  });
  it('reads Aruba/HP VLAN-centric tagged/untagged memberships without inferring uplinks', () => {
    const result = parseConfig(
      'interface 1\n name "Office"\n exit\nvlan 10\n name "Data"\n untagged 1-2\n exit\nvlan 20\n name "Voice"\n tagged 1,3\n exit',
      'ARUBA_AOS_S',
    );
    expect(result.errors).toEqual([]);
    expect(result.ports[0]).toMatchObject({ name: '1', description: 'Office', untagged: 10, tagged: [20] });
    expect(result.ports[0].mode).toBeUndefined();
  });
  it('reads Aruba AOS-CX access and trunk commands', () => {
    const result = parseConfig(
      'interface 1/1/1\n vlan access 10\n!\ninterface 1/1/2\n vlan trunk native 10\n vlan trunk allowed 10,20\n!\ninterface 1/1/3\n vlan trunk allowed 20',
      'ARUBA_AOS_CX',
    );
    expect(result.ports[0]).toMatchObject({ mode: 'ACCESS', untagged: 10 });
    expect(result.ports[1]).toMatchObject({ mode: 'TRUNK', untagged: 10, tagged: [10, 20] });
    expect(result.ports[2]).toMatchObject({ mode: 'TRUNK', tagged: [20] });
  });
  it('reads LANCOM LCOS SX access and explicitly representable hybrid egress', () => {
    const result = parseConfig(
      'vlan 10\n name Data\n!\ninterface GigabitEthernet 1/1\n switchport mode access\n switchport access vlan 10\n!\ninterface GigabitEthernet 1/2\n switchport mode hybrid\n switchport hybrid native vlan 10\n switchport hybrid allowed vlan 10,20\n switchport hybrid egress-tag all except-native\n switchport hybrid acceptable-frame-type all',
      'LANCOM_SX',
    );
    expect(result.warnings).toEqual([]);
    expect(result.ports[0]).toMatchObject({ name: 'GigabitEthernet1/1', mode: 'ACCESS', untagged: 10 });
    expect(result.ports[1]).toMatchObject({ mode: 'TRUNK', untagged: 10, tagged: [10, 20] });
  });
  it('keeps LANCOM hybrid modes with ambiguous egress unchanged', () => {
    const result = parseConfig(
      'interface GigabitEthernet 1/1\n description Keep me\n switchport mode hybrid\n switchport hybrid native vlan 10\n switchport hybrid allowed vlan 10,20\n switchport hybrid egress-tag none',
      'LANCOM_SX',
    );
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.ports[0]).toEqual({ name: 'GigabitEthernet1/1', line: 1, description: 'Keep me' });
  });
  it('reads Sophos CS membership and only imports matching PVID/untagged egress', () => {
    const result = parseConfig(
      'interface gigabitethernet 0/1\n description Office\n switchport pvid 10\n!\nvlan 10\n ports name Data\n ports add gigabitethernet 0/1 untagged all\n!\nvlan 20\n ports name Voice\n ports add gigabitethernet 0/1\n!',
      'SOPHOS_SWITCH',
    );
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.ports[0]).toMatchObject({
      name: 'gigabitethernet0/1',
      description: 'Office',
      untagged: 10,
      tagged: [20],
    });
    const partial = parseConfig('interface gigabitethernet 0/1\n switchport pvid 10', 'SOPHOS_SWITCH');
    expect(partial.ports[0].untagged).toBeUndefined();
    expect(partial.warnings.length).toBeGreaterThan(0);
  });
  it('imports only allowlisted VLAN metadata from Sophos SFOS Entities.xml', () => {
    const xml =
      '<?xml version="1.0"?><Configuration><VLAN><Name>Guests &amp; Office</Name><Hardware>Port1</Hardware><VLANID>20</VLANID><Password>DO_NOT_EXPOSE</Password><IPAddress>192.0.2.1</IPAddress></VLAN><Admin><Password>DO_NOT_EXPOSE</Password></Admin></Configuration>';
    const result = parseConfig(xml, 'SOPHOS_SFOS');
    expect(result.errors).toEqual([]);
    expect(result.vlans[0]).toMatchObject({ vlanId: 20, name: 'Guests & Office' });
    expect(result.ports[0]).toMatchObject({ name: 'Port1', tagged: [20] });
    expect(JSON.stringify(result)).not.toContain('DO_NOT_EXPOSE');
    expect(JSON.stringify(result)).not.toContain('192.0.2.1');
  });
  it('keeps Sophos logical/ambiguous parents out of physical port assignments', () => {
    const result = parseConfig(
      '<Configuration><VLAN><Name>Nested</Name><Hardware>Port1</Hardware><Interface>Port2</Interface><VLANID>20</VLANID></VLAN></Configuration>',
      'SOPHOS_SFOS',
    );
    expect(result.ports).toEqual([]);
    expect(result.vlans).toHaveLength(1);
    expect(result.warnings.length).toBeGreaterThan(0);
  });
  it.each([
    '<!DOCTYPE Configuration [<!ENTITY s SYSTEM "file:///private">]><Configuration><VLAN><Name>&s;</Name></VLAN></Configuration>',
    '<Configuration><VLAN><Name>SECRET</Name>',
    '<Configuration><VLAN><VLANID>10</VLANID><VLANID>20</VLANID></VLAN></Configuration>',
    '<Configuration>' + '<a>'.repeat(41) + '</a>'.repeat(41) + '</Configuration>',
  ])('rejects malformed, nested or entity-bearing XML without echoing input', (xml) => {
    const result = parseConfig(xml, 'SOPHOS_SFOS');
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.ports).toEqual([]);
    expect(result.vlans).toEqual([]);
    expect(JSON.stringify(result)).not.toContain('SECRET');
  });
  it('does not parse CLI-looking text inside banners', () => {
    const result = parseConfig(
      'banner motd ^C\ninterface Gi1/0/99\n description SECRET\nvlan 999\n^C\nvlan 10\n name Data\n!',
      'CISCO_IOS',
    );
    expect(result.ports).toEqual([]);
    expect(result.vlans.map((vlan) => vlan.vlanId)).toEqual([10]);
  });
  it.each(['all', 'except 20', 'add 20', 'remove 20'])(
    'does not fabricate a finite tagged list for %s',
    (expression) => {
      const result = parseConfig(
        `interface Gi1/0/1\n switchport mode trunk\n switchport trunk allowed vlan ${expression}`,
        'CISCO_IOS',
      );
      expect(result.ports[0].tagged).toBeUndefined();
      expect(result.warnings.length).toBeGreaterThan(0);
    },
  );
  it('does not map native tagging or routed interfaces into untagged VLANs', () => {
    const result = parseConfig(
      'interface Gi1/0/1\n switchport mode trunk\n switchport trunk native vlan 20 tag\n!\ninterface Gi1/0/2\n switchport mode access\n switchport access vlan 10\n no switchport',
      'CISCO_IOS',
    );
    expect(result.ports.every((port) => port.untagged === undefined && port.mode === undefined)).toBe(true);
  });
  it.each(['\0binary', 'é'.repeat(500001), 'unrecognized backup', ''])(
    'rejects unsupported or oversized input without source leakage',
    (source) => {
      expect(parseConfig(source, 'CISCO_IOS').errors.length).toBeGreaterThan(0);
    },
  );
  it('bounds lists, rejects invalid IDs and normalizes names without matching by number', () => {
    expect(vlanList('0,4095')).toBeUndefined();
    expect(vlanList('1-4094')).toBeUndefined();
    expect(vlanList('10-12,10')).toEqual([10, 11, 12]);
    expect(portList('1-99999999')).toBeUndefined();
    expect(portList('A1-A3')).toEqual(['A1', 'A2', 'A3']);
    expect(configPortKey('GigabitEthernet 1/1')).toBe('gi1/1');
    expect(configPortKey('Gi1/0/1')).not.toBe('gi1/1');
  });
});
