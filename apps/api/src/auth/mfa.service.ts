import { BadRequestException, ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { decryptSecret, encryptSecret } from '../common/crypto/secret-crypto';
import { base32, verifyTotp } from './totp';
import { createHash, randomBytes } from 'crypto';
import * as bcrypt from 'bcryptjs';
const digest = (value: string) => createHash('sha256').update(value.replace(/\s/g, '').toUpperCase()).digest('hex');
@Injectable()
export class MfaService {
  constructor(private prisma: PrismaService) {}
  private user(id: number) {
    return this.prisma.user.findUniqueOrThrow({ where: { id }, select: { id: true, email: true, passwordHash: true, authVersion: true, mfaSecretEnc: true, mfaPendingEnc: true, mfaLastCounter: true, mfaRecoveryHashes: true } });
  }
  async status(id: number) {
    const user = await this.user(id);
    return { enabled: !!user.mfaSecretEnc, recoveryCodesRemaining: user.mfaRecoveryHashes.length };
  }
  async setup(id: number, password: string) {
    const user = await this.user(id);
    if (!await bcrypt.compare(password, user.passwordHash)) throw new UnauthorizedException('Passwort nicht korrekt.');
    if (user.mfaSecretEnc) throw new ConflictException('MFA ist bereits aktiv.');
    const secret = base32(randomBytes(20));
    await this.prisma.user.update({ where: { id }, data: { mfaPendingEnc: encryptSecret(secret) } });
    return { secret, uri: `otpauth://totp/${encodeURIComponent('Netzwerkverwaltung:' + user.email)}?secret=${secret}&issuer=Netzwerkverwaltung&algorithm=SHA1&digits=6&period=30` };
  }
  async confirm(id: number, code: string) {
    const user = await this.user(id);
    if (!user.mfaPendingEnc || user.mfaSecretEnc) throw new BadRequestException('MFA-Einrichtung zuerst beginnen.');
    const counter = verifyTotp(decryptSecret(user.mfaPendingEnc), code);
    if (counter === null) throw new UnauthorizedException('Bestätigungscode ungültig.');
    const recoveryCodes = Array.from({ length: 10 }, () => randomBytes(12).toString('hex').toUpperCase());
    const changed = await this.prisma.user.updateMany({ where: { id, mfaPendingEnc: user.mfaPendingEnc, mfaSecretEnc: null }, data: { mfaSecretEnc: user.mfaPendingEnc, mfaPendingEnc: null, mfaLastCounter: counter, mfaRecoveryHashes: recoveryCodes.map(digest), refreshToken: null, authVersion: { increment: 1 } } });
    if (changed.count !== 1) throw new ConflictException('Die Einrichtung wurde parallel geändert.');
    return { recoveryCodes, authVersion: user.authVersion + 1 };
  }
  async verify(id: number, code?: string) {
    const user = await this.user(id);
    if (!user.mfaSecretEnc) return;
    if (!code) throw new UnauthorizedException({ message: 'Authenticator- oder Wiederherstellungscode erforderlich.', mfaRequired: true });
    const counter = verifyTotp(decryptSecret(user.mfaSecretEnc), code);
    if (counter !== null && (user.mfaLastCounter === null || counter > user.mfaLastCounter)) {
      const result = await this.prisma.user.updateMany({ where: { id, mfaSecretEnc: user.mfaSecretEnc, mfaLastCounter: user.mfaLastCounter }, data: { mfaLastCounter: counter } });
      if (result.count === 1) return;
    } else if (user.mfaRecoveryHashes.includes(digest(code))) {
      const result = await this.prisma.user.updateMany({ where: { id, mfaSecretEnc: user.mfaSecretEnc, mfaRecoveryHashes: { equals: user.mfaRecoveryHashes } }, data: { mfaRecoveryHashes: user.mfaRecoveryHashes.filter(hash => hash !== digest(code)) } });
      if (result.count === 1) return;
    }
    throw new UnauthorizedException('Code ungültig oder bereits verwendet.');
  }
  async disable(id: number, password: string, code: string) {
    const user = await this.user(id);
    if (!await bcrypt.compare(password, user.passwordHash)) throw new UnauthorizedException('Passwort nicht korrekt.');
    await this.verify(id, code);
    await this.prisma.user.update({ where: { id }, data: { mfaSecretEnc: null, mfaPendingEnc: null, mfaRecoveryHashes: [], mfaLastCounter: null, refreshToken: null, authVersion: { increment: 1 } } });
    return { enabled: false, authVersion: user.authVersion + 1 };
  }
}
