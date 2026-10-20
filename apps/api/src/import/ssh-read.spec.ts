import { sshFingerprintMatches } from './ssh-read';
describe('SSH host verification', () => {
  it('accepts the independently known SHA256 vector and rejects other keys and malformed fingerprints', () => {
    const known = 'SHA256:ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0';
    expect(sshFingerprintMatches(Buffer.from('abc'), known)).toBe(true);
    expect(sshFingerprintMatches(Buffer.from('abcd'), known)).toBe(false);
    expect(sshFingerprintMatches(Buffer.from('abc'), known + '=')).toBe(false);
    expect(sshFingerprintMatches(Buffer.from('abc'), '')).toBe(false);
  });
});
