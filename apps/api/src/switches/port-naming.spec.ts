import { NodeKind } from '@prisma/client';
import {
  DEFAULT_PORT_PATTERN,
  PORT_PATTERN_MAX_LENGTH,
  applyPortPattern,
  derivePortPattern,
  isValidPortPattern,
  isWanPortName,
  wanPortName,
} from './port-naming';

describe('port-naming', () => {
  describe('isValidPortPattern', () => {
    it('akzeptiert Muster mit {n} bis 40 Zeichen', () => {
      expect(isValidPortPattern('Gi1/0/{n}')).toBe(true);
      expect(isValidPortPattern('Port {n}')).toBe(true);
      expect(isValidPortPattern('{n}')).toBe(true);
      expect(isValidPortPattern('x'.repeat(PORT_PATTERN_MAX_LENGTH - 3) + '{n}')).toBe(true);
    });
    it('lehnt leere, zu lange oder Muster ohne Platzhalter ab', () => {
      expect(isValidPortPattern('')).toBe(false);
      expect(isValidPortPattern('   ')).toBe(false);
      expect(isValidPortPattern('Gi1/0/1')).toBe(false);
      expect(isValidPortPattern('x'.repeat(PORT_PATTERN_MAX_LENGTH - 2) + '{n}')).toBe(false);
      expect(isValidPortPattern(42)).toBe(false);
      expect(isValidPortPattern(null)).toBe(false);
      expect(isValidPortPattern(undefined)).toBe(false);
    });
    it('Standard-Muster je Knotenart sind gültig', () => {
      for (const kind of Object.values(NodeKind)) {
        expect(isValidPortPattern(DEFAULT_PORT_PATTERN[kind])).toBe(true);
      }
    });
  });

  describe('applyPortPattern', () => {
    it('setzt die Nummer ein', () => {
      expect(applyPortPattern('Gi1/0/{n}', 7)).toBe('Gi1/0/7');
      expect(applyPortPattern('LAN{n}', 1)).toBe('LAN1');
      expect(applyPortPattern('Port {n}', 24)).toBe('Port 24');
    });
    it('ersetzt alle Vorkommen von {n}', () => {
      expect(applyPortPattern('{n}-{n}', 3)).toBe('3-3');
    });
  });

  describe('derivePortPattern', () => {
    it('leitet Muster und Nummer aus vorhandenen Namen ab', () => {
      expect(derivePortPattern('1/1/24')).toEqual({ pattern: '1/1/{n}', number: 24 });
      expect(derivePortPattern('Gi1/0/3')).toEqual({ pattern: 'Gi1/0/{n}', number: 3 });
      expect(derivePortPattern('Port 7')).toEqual({ pattern: 'Port {n}', number: 7 });
      expect(derivePortPattern('LAN8')).toEqual({ pattern: 'LAN{n}', number: 8 });
      expect(derivePortPattern('12')).toEqual({ pattern: '{n}', number: 12 });
    });
    it('nimmt nur die Zahl am Ende (mittlere Zahlen bleiben Teil des Präfixes)', () => {
      expect(derivePortPattern('Te1/0/48')).toEqual({ pattern: 'Te1/0/{n}', number: 48 });
    });
    it('trimmt Leerzeichen', () => {
      expect(derivePortPattern('  Port 5 ')).toEqual({ pattern: 'Port {n}', number: 5 });
    });
    it('liefert null, wenn der Name nicht auf eine Zahl endet', () => {
      expect(derivePortPattern('WAN')).toBeNull();
      expect(derivePortPattern('Uplink-A')).toBeNull();
      expect(derivePortPattern('')).toBeNull();
    });
    it('ist mit applyPortPattern konsistent (Roundtrip)', () => {
      for (const name of ['Gi1/0/17', 'LAN3', 'Port 1', 'eth0']) {
        const d = derivePortPattern(name)!;
        expect(applyPortPattern(d.pattern, d.number)).toBe(name);
      }
    });
  });

  describe('WAN-Ports (SD-RED)', () => {
    it('benennt einen einzelnen WAN-Port ohne Index, mehrere mit Index', () => {
      expect(wanPortName(1, 1)).toBe('WAN');
      expect(wanPortName(1, 0)).toBe('WAN');
      expect(wanPortName(1, 2)).toBe('WAN1');
      expect(wanPortName(2, 2)).toBe('WAN2');
    });
    it('erkennt WAN-Ports nur bei SD_RED', () => {
      expect(isWanPortName(NodeKind.SD_RED, 'WAN')).toBe(true);
      expect(isWanPortName(NodeKind.SD_RED, 'WAN2')).toBe(true);
      expect(isWanPortName(NodeKind.SD_RED, 'LAN1')).toBe(false);
      expect(isWanPortName(NodeKind.SWITCH, 'WAN')).toBe(false);
    });
  });
});
