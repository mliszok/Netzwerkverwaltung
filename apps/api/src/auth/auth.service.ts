import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { JwtService, type JwtSignOptions } from '@nestjs/jwt';
import { Role, User, AuthSession } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { createHash, randomUUID, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { MetricsService } from '../common/metrics/metrics.service';
import { LoginDto, RegisterDto } from './dto/auth.dto';
import { MfaService } from './mfa.service';
import { decryptSecret, encryptSecret } from '../common/crypto/secret-crypto';

// Dummy-Hash fuer einen zeitkonstanten Login: Wird verglichen, wenn zur E-Mail
// kein Konto existiert, damit die Antwortzeit (bcrypt ~100 ms vs. sofort) nicht
// verraet, welche Adressen registriert sind. Einmal beim Start berechnet.
const DUMMY_PASSWORD_HASH = bcrypt.hashSync(randomUUID(), 10);

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
    private config: ConfigService,
    private metrics: MetricsService,
    private mfa: MfaService,
  ) {}

  @Cron('0 4 * * *')
  async purgeExpiredSessions() {
    await this.prisma.authSession.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  }

  async register(dto: RegisterDto) {
    // Öffentliche Selbstregistrierung ist standardmäßig deaktiviert (DSGVO B2).
    // Nur wenn ALLOW_SELF_REGISTRATION="true" gesetzt ist, dürfen sich Benutzer
    // selbst anlegen; sonst vergibt Konten ausschließlich ein Admin (POST /users).
    if (this.config.get<string>('ALLOW_SELF_REGISTRATION') !== 'true') {
      throw new ForbiddenException('Selbstregistrierung ist deaktiviert');
    }
    const existing = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (existing) {
      throw new ForbiddenException('E-Mail bereits vergeben');
    }
    // Öffentliche Selbstregistrierung legt immer nur READER an; Rollen vergibt
    // ausschließlich ein Admin über die Benutzerverwaltung (POST /users).
    const user = await this.prisma.user.create({
      data: {
        email: dto.email,
        name: dto.name,
        passwordHash: await bcrypt.hash(dto.password, 10),
        role: Role.READER,
      },
    });
    return this.issueTokens(user);
  }

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });
    // Immer einen bcrypt-Vergleich ausfuehren (auch ohne Treffer) – s. DUMMY_PASSWORD_HASH.
    const passwordOk = await bcrypt.compare(dto.password, user?.passwordHash ?? DUMMY_PASSWORD_HASH);
    if (!user || !passwordOk) {
      this.metrics.inc('login_failure');
      throw new UnauthorizedException('Ungültige Anmeldedaten');
    }
    await this.mfa.verify(user.id, dto.otpCode);
    this.metrics.inc('login_success');
    return this.issueTokens(user, true);
  }

  /** True, solange sich noch kein Benutzer jemals erfolgreich angemeldet hat. */
  async isFirstLogin() {
    const count = await this.prisma.user.count({ where: { lastLoginAt: { not: null } } });
    return { firstLogin: count === 0 };
  }

  async refresh(refreshToken: string) {
    let payload: { sub: number; sid?: string };
    try {
      payload = await this.jwt.verifyAsync(refreshToken, {
        secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Refresh-Token ungültig');
    }
    if (!payload.sid) {
      // Ein bestehendes Cookie beim Upgrade einmalig in eine eigene Sitzung
      // übernehmen. Passwort-/Rollen-/MFA-Änderungen löschen auch diesen Hash.
      const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
      if (user?.refreshToken && this.matchesRefreshToken(refreshToken, user.refreshToken)) {
        try {
          return await this.issueTokens(user, false, user.refreshToken);
        } catch (e) {
          if (!(e instanceof UnauthorizedException)) throw e;
        }
      }
      const migrated = await this.prisma.authSession.findFirst({
        where: {
          userId: payload.sub,
          previousHash: this.refreshTokenHash(refreshToken),
          previousValidUntil: { gt: new Date() },
        },
        include: { user: true },
      });
      this.assertSession(migrated, payload.sub);
      return this.tokens(migrated.user, migrated.id, decryptSecret(migrated.refreshTokenEnc));
    }
    const session = await this.prisma.authSession.findUnique({ where: { id: payload.sid }, include: { user: true } });
    this.assertSession(session, payload.sub);
    const now = Date.now();
    if (
      session.previousValidUntil &&
      session.previousValidUntil.getTime() > now &&
      (this.matchesRefreshToken(refreshToken, session.refreshHash) ||
        (session.previousHash && this.matchesRefreshToken(refreshToken, session.previousHash)))
    ) {
      return this.tokens(session.user, session.id, decryptSecret(session.refreshTokenEnc));
    }
    if (!this.matchesRefreshToken(refreshToken, session.refreshHash))
      throw new UnauthorizedException('Refresh-Token ungültig');
    const next = await this.tokens(session.user, session.id);
    const rotated = await this.prisma.authSession.updateMany({
      where: { id: session.id, refreshHash: session.refreshHash },
      data: {
        refreshHash: this.refreshTokenHash(next.refreshToken),
        refreshTokenEnc: encryptSecret(next.refreshToken),
        previousHash: session.refreshHash,
        previousValidUntil: new Date(now + 30000),
        expiresAt: this.tokenExpiry(next.refreshToken),
      },
    });
    if (rotated.count) return next;
    // Ein paralleler Tab hat bereits rotiert: denselben Nachfolger ausgeben.
    const current = await this.prisma.authSession.findUnique({ where: { id: session.id }, include: { user: true } });
    this.assertSession(current, payload.sub);
    if (
      current.previousHash &&
      this.matchesRefreshToken(refreshToken, current.previousHash) &&
      current.previousValidUntil &&
      current.previousValidUntil.getTime() > Date.now()
    )
      return this.tokens(current.user, current.id, decryptSecret(current.refreshTokenEnc));
    throw new UnauthorizedException('Refresh-Token ungültig');
  }

  async logout(userId: number, sessionId?: string) {
    if (sessionId) await this.prisma.authSession.deleteMany({ where: { id: sessionId, userId } });
    else await this.prisma.user.update({ where: { id: userId }, data: { refreshToken: null } });
    return { success: true };
  }

  private refreshTokenHash(refreshToken: string): string {
    // Refresh-Tokens besitzen bereits hohe Entropie. SHA-256 bildet den
    // vollständigen Token ab; bcrypt wäre hier ungeeignet, weil Eingaben nach
    // 72 Bytes abgeschnitten werden und JWTs lange gemeinsame Präfixe haben.
    return createHash('sha256').update(refreshToken).digest('hex');
  }

  private matchesRefreshToken(refreshToken: string, storedHash: string): boolean {
    const candidate = Buffer.from(this.refreshTokenHash(refreshToken), 'hex');
    const stored = Buffer.from(storedHash, 'hex');
    return candidate.length === stored.length && timingSafeEqual(candidate, stored);
  }

  private assertSession(
    session: (AuthSession & { user: User }) | null,
    userId: number,
  ): asserts session is AuthSession & { user: User } {
    if (
      !session ||
      session.userId !== userId ||
      session.expiresAt.getTime() <= Date.now() ||
      session.authVersion !== session.user.authVersion
    )
      throw new UnauthorizedException('Refresh-Token ungültig');
  }

  private tokenExpiry(token: string): Date {
    const payload = this.jwt.decode<{ exp: number }>(token);
    return new Date(payload.exp * 1000);
  }

  async issueTokens(user: User, markLogin = false, legacyHash?: string) {
    const id = randomUUID(),
      tokens = await this.tokens(user, id);
    await this.prisma.$transaction(async (tx) => {
      await tx.authSession.deleteMany({
        where: { userId: user.id, OR: [{ expiresAt: { lt: new Date() } }, { authVersion: { not: user.authVersion } }] },
      });
      const changed = await tx.user.updateMany({
        where: { id: user.id, authVersion: user.authVersion, ...(legacyHash ? { refreshToken: legacyHash } : {}) },
        data: {
          ...(markLogin ? { lastLoginAt: new Date() } : { updatedAt: new Date() }),
          ...(legacyHash ? { refreshToken: null } : {}),
        },
      });
      if (!changed.count) throw new UnauthorizedException('Kontodaten wurden geändert. Bitte erneut anmelden.');
      await tx.authSession.create({
        data: {
          id,
          userId: user.id,
          authVersion: user.authVersion,
          refreshHash: this.refreshTokenHash(tokens.refreshToken),
          refreshTokenEnc: encryptSecret(tokens.refreshToken),
          expiresAt: this.tokenExpiry(tokens.refreshToken),
          ...(legacyHash ? { previousHash: legacyHash, previousValidUntil: new Date(Date.now() + 30000) } : {}),
        },
      });
    });
    return tokens;
  }

  private async tokens(user: User, sessionId: string, existingRefresh?: string) {
    const payload = { sub: user.id, email: user.email, role: user.role, sid: sessionId };
    // jsonwebtoken (ueber @nestjs/jwt v11) typt expiresIn streng als
    // number | ms.StringValue; unsere Werte kommen als string aus der Config –
    // zur Laufzeit akzeptiert jsonwebtoken Dauer-Strings ("15m"/"7d") weiterhin.
    const accessTtl = this.config.get<string>('JWT_ACCESS_TTL', '15m') as JwtSignOptions['expiresIn'];
    const refreshTtl = this.config.get<string>('JWT_REFRESH_TTL', '7d') as JwtSignOptions['expiresIn'];
    const accessToken = await this.jwt.signAsync(payload, {
      secret: this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
      expiresIn: accessTtl,
    });
    const refreshToken =
      existingRefresh ??
      (await this.jwt.signAsync(payload, {
        secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
        expiresIn: refreshTtl,
        jwtid: randomUUID(),
      }));
    return {
      accessToken,
      refreshToken,
      user: { id: user.id, email: user.email, name: user.name, role: user.role, defaultTenantId: user.defaultTenantId },
    };
  }
}
