import 'reflect-metadata';
import { validateSync } from 'class-validator';
import { IsIpv4OrEmpty, IsMacOrEmpty, IsProbeableIpv4, isValidIpv4, isValidMac } from './network.validator';

class Dto {
  @IsIpv4OrEmpty() ip?: unknown;
  @IsMacOrEmpty() mac?: unknown;
}

class ProbeDto {
  @IsProbeableIpv4() host?: unknown;
}

function errorsFor(cls: new () => object, values: Record<string, unknown>): string[] {
  const dto = Object.assign(new cls(), values);
  return validateSync(dto).map((e) => e.property);
}

describe('network.validator', () => {
  describe('isValidIpv4 / isValidMac', () => {
    it('prüft IPv4-Adressen', () => {
      expect(isValidIpv4('192.168.10.20')).toBe(true);
      expect(isValidIpv4('256.1.1.1')).toBe(false);
      expect(isValidIpv4('1.2.3')).toBe(false);
      expect(isValidIpv4('host')).toBe(false);
    });
    it('prüft MAC-Adressen mit Doppelpunkt oder Bindestrich (Groß-/Kleinschreibung egal)', () => {
      expect(isValidMac('00:11:22:33:44:55')).toBe(true);
      expect(isValidMac('AA-BB-CC-DD-EE-FF')).toBe(true);
      expect(isValidMac('aa:BB:cc:DD:ee:FF')).toBe(true);
      expect(isValidMac(' 00:11:22:33:44:55 ')).toBe(true); // getrimmt
      expect(isValidMac('00:11:22:33:44')).toBe(false);
      expect(isValidMac('00:11:22:33:44:5G')).toBe(false);
      expect(isValidMac('001122334455')).toBe(false);
      expect(isValidMac('0011.2233.4455')).toBe(false);
    });
  });

  describe('@IsIpv4OrEmpty / @IsMacOrEmpty', () => {
    it('akzeptiert leere Werte (Angabe entfernen)', () => {
      expect(errorsFor(Dto, { ip: '', mac: '   ' })).toEqual([]);
      expect(errorsFor(Dto, { ip: null, mac: undefined })).toEqual([]);
    });
    it('akzeptiert gültige Werte', () => {
      expect(errorsFor(Dto, { ip: '10.0.0.1', mac: '00:11:22:33:44:55' })).toEqual([]);
    });
    it('lehnt ungültige Werte und falsche Typen ab', () => {
      expect(errorsFor(Dto, { ip: '10.0.0.999' })).toEqual(['ip']);
      expect(errorsFor(Dto, { mac: 'keine-mac' })).toEqual(['mac']);
      expect(errorsFor(Dto, { ip: 123, mac: {} })).toEqual(['ip', 'mac']);
    });
  });

  describe('@IsProbeableIpv4', () => {
    it('akzeptiert zulässige IPv4-Ziele (auch mit Leerzeichen)', () => {
      expect(errorsFor(ProbeDto, { host: '192.168.1.1' })).toEqual([]);
      expect(errorsFor(ProbeDto, { host: ' 10.0.0.1 ' })).toEqual([]);
    });
    it('ist Pflichtfeld: leer/fehlend ist ungültig', () => {
      expect(errorsFor(ProbeDto, { host: '' })).toEqual(['host']);
      expect(errorsFor(ProbeDto, {})).toEqual(['host']);
    });
    it('lehnt Hostnamen, Loopback, Link-Local und Multicast ab', () => {
      for (const bad of ['switch01', 'localhost', '127.0.0.1', '169.254.10.10', '224.0.0.5', '0.0.0.0']) {
        expect(errorsFor(ProbeDto, { host: bad })).toEqual(['host']);
      }
    });
  });
});
