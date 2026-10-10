import { base32, decodeBase32, totp, verifyTotp } from './totp';
describe('TOTP (RFC 6238)', () => {
  const secret = base32(Buffer.from('12345678901234567890'));
  it.each([[59, '94287082'], [1111111109, '07081804'], [1111111111, '14050471'], [1234567890, '89005924'], [2000000000, '69279037'], [20000000000, '65353130']])('matches the RFC vector at %i seconds', (seconds, expected) => {
    expect(totp(secret, Math.floor(Number(seconds) / 30), 8)).toBe(expected);
  });
  it('round-trips binary secrets and rejects invalid base32', () => { const input = Buffer.from([0,1,2,255,128,19]); expect(decodeBase32(base32(input))).toEqual(input); expect(() => decodeBase32('bad!')).toThrow(); });
  it('accepts only a six-digit code in the adjacent time windows', () => { const now = 120_000; expect(verifyTotp(secret, totp(secret, 4), now)).toBe(4); expect(verifyTotp(secret, totp(secret, 3), now)).toBe(3); expect(verifyTotp(secret, totp(secret, 6), now)).toBeNull(); expect(verifyTotp(secret, '12345', now)).toBeNull(); });
});
