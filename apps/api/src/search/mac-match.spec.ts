import { looksLikeMac, macPrefilterVariants, normalizeMac } from './mac-match';

describe('normalizeMac', () => {
  it('entfernt Trenner und schreibt klein', () => {
    expect(normalizeMac('00:1A-2b.3c')).toBe('001a2b3c');
  });
});

describe('looksLikeMac', () => {
  it.each([
    ['00:11:22', 'Teil-MAC mit Doppelpunkt'],
    ['00-11-22-33-44-55', 'volle MAC mit Bindestrich'],
    ['00:1A:2B:3C:4D:5E', 'volle MAC mit Doppelpunkt'],
    ['00:11:22:', 'offenes Ende beim Tippen'],
    ['0011.2233.4455', 'Cisco-Format'],
    ['0011.22', 'Cisco-Format, unvollständig'],
    ['a1b2c3', 'Hex ohne Trenner'],
    ['A1B2C3D4E5F6', 'volle MAC ohne Trenner'],
    ['001122334455', 'volle MAC ohne Trenner, nur Ziffern'],
    ['  00:11:22  ', 'mit Leerraum außen'],
  ])('erkennt „%s" als MAC (%s)', (term) => {
    expect(looksLikeMac(term)).toBe(true);
  });

  it.each([
    ['10.20.30.41', 'IPv4-Adresse'],
    ['192.168.1.10', 'IPv4-Adresse'],
    ['10.20.30', 'IPv4-Teilstück'],
    ['2140', 'reine Ziffernfolge'],
    ['214002', 'reine Ziffernfolge mit 6 Stellen'],
    ['0011223344', 'reine Ziffernfolge unter voller Länge'],
    ['00:11', 'zu kurz'],
    ['a1b2', 'zu kurz'],
    ['D-214-02', 'Dosenbezeichnung'],
    ['00:11-22', 'gemischte Trenner'],
    ['00:11:22:33:44:55:66', 'zu lang'],
    ['0011.2233.4455.66', 'zu viele Cisco-Gruppen'],
    ['sw-etage1', 'Hostname'],
    ['ab cd ef', 'Leerzeichen als Trenner'],
    ['', 'leer'],
  ])('erkennt „%s" NICHT als MAC (%s)', (term) => {
    expect(looksLikeMac(term)).toBe(false);
  });
});

describe('macPrefilterVariants', () => {
  it('liefert die ersten beiden Zeichen direkt und mit je einem Trenner', () => {
    expect(macPrefilterVariants('a1b2c3')).toEqual(['a1', 'a:1', 'a-1', 'a.1']);
  });
});
