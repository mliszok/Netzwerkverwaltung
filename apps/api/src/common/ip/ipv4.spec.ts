import { intToIp, ipInCidr, ipToInt, isProbeableIpv4, parseCidr } from './ipv4';

describe('ipv4-Helfer', () => {
  describe('ipToInt / intToIp', () => {
    it('wandelt gültige Adressen verlustfrei hin und zurück', () => {
      expect(ipToInt('0.0.0.0')).toBe(0);
      expect(ipToInt('192.168.10.20')).toBe(3232238100);
      expect(ipToInt('255.255.255.255')).toBe(0xffffffff);
      expect(intToIp(3232238100)).toBe('192.168.10.20');
      expect(intToIp(0xffffffff)).toBe('255.255.255.255');
    });

    it('toleriert umgebende Leerzeichen', () => {
      expect(ipToInt('  10.0.0.1 ')).toBe(ipToInt('10.0.0.1'));
    });

    it('lehnt ungültige Eingaben ab', () => {
      for (const bad of ['', '1.2.3', '1.2.3.4.5', '256.0.0.1', '1.2.3.-1', 'a.b.c.d', '1.2.3.4/24', '01.2.3.4x']) {
        expect(ipToInt(bad)).toBeNull();
      }
    });
  });

  describe('parseCidr', () => {
    it('berechnet Netz, Broadcast und nutzbare Hosts für /24', () => {
      const r = parseCidr('192.168.1.77/24');
      expect(r).not.toBeNull();
      expect(intToIp(r!.network)).toBe('192.168.1.0');
      expect(intToIp(r!.broadcast)).toBe('192.168.1.255');
      expect(r!.prefix).toBe(24);
      expect(r!.usableHosts).toBe(254);
    });

    it('behandelt /31 und /32 als Sonderfall (alle Adressen nutzbar)', () => {
      expect(parseCidr('10.0.0.0/31')!.usableHosts).toBe(2);
      expect(parseCidr('10.0.0.5/32')!.usableHosts).toBe(1);
      expect(intToIp(parseCidr('10.0.0.5/32')!.network)).toBe('10.0.0.5');
    });

    it('unterstützt /0 ohne Überlauf', () => {
      const r = parseCidr('1.2.3.4/0')!;
      expect(r.network).toBe(0);
      expect(r.broadcast).toBe(0xffffffff);
      expect(r.usableHosts).toBe(2 ** 32 - 2);
    });

    it('lehnt ungültige CIDRs ab', () => {
      for (const bad of [
        '192.168.1.0',
        '192.168.1.0/33',
        '192.168.1.0/-1',
        '300.1.1.0/24',
        '192.168.1.0/ 24',
        'x/24',
      ]) {
        expect(parseCidr(bad)).toBeNull();
      }
    });
  });

  describe('ipInCidr', () => {
    const net = parseCidr('10.1.0.0/16')!;
    it('erkennt Adressen innerhalb und außerhalb', () => {
      expect(ipInCidr('10.1.0.0', net)).toBe(true);
      expect(ipInCidr('10.1.255.255', net)).toBe(true);
      expect(ipInCidr('10.2.0.0', net)).toBe(false);
      expect(ipInCidr('10.0.255.255', net)).toBe(false);
    });
    it('liefert false für ungültige IPs', () => {
      expect(ipInCidr('nicht-ip', net)).toBe(false);
    });
  });

  describe('isProbeableIpv4', () => {
    it('erlaubt private und öffentliche Unicast-Adressen', () => {
      for (const ok of ['10.0.0.1', '172.16.5.5', '192.168.178.1', '8.8.8.8', '1.1.1.1', '223.255.255.255']) {
        expect(isProbeableIpv4(ok)).toBe(true);
      }
    });
    it('sperrt 0/8, Loopback, Link-Local, Multicast und reservierte Bereiche', () => {
      for (const bad of [
        '0.0.0.0',
        '0.1.2.3',
        '127.0.0.1',
        '127.255.255.255',
        '169.254.1.1',
        '224.0.0.1',
        '239.255.255.250',
        '240.0.0.1',
        '255.255.255.255',
      ]) {
        expect(isProbeableIpv4(bad)).toBe(false);
      }
    });
    it('sperrt Hostnamen und Müll', () => {
      expect(isProbeableIpv4('switch01.local')).toBe(false);
      expect(isProbeableIpv4('')).toBe(false);
      expect(isProbeableIpv4('169.253.1.1')).toBe(true); // nur 169.254/16 ist Link-Local
    });
  });
});
