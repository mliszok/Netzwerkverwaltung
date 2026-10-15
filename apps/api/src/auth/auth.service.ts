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
import { AccountSecurityService, type LoginContext } from './account-security.service';
import { isAnonymizedEmail } from '../common/auth/anonymized-user';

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
    private security: AccountSecurityService,
  ) {}

  @Cron('0 4 * * *')
  async purgeExpiredSessions() {
    await this.prisma.authSession.deleteMany({ where: { OR: [{ expiresAt: { lt: new Date() } }, { absoluteExpiresAt: { lt: new Date() } }] } });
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

  private async credentials(dto: LoginDto, context: LoginContext) {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });
    const key = this.security.key(dto.email, user?.id);
    await this.security.checkPause(key);
    // Immer einen bcrypt-Vergleich ausfuehren (auch ohne Treffer) – s. DUMMY_PASSWORD_HASH.
    const passwordOk = await bcrypt.compare(dto.password, user?.passwordHash ?? DUMMY_PASSWORD_HASH);
    if (!user || !passwordOk || isAnonymizedEmail(user.email)) {
      this.metrics.inc('login_failure');
      await this.security.failed(key, user?.id, context);
      throw new UnauthorizedException('Ungültige Anmeldedaten');
    }
    try { await this.mfa.verify(user.id, dto.otpCode); }
    catch (error) {
      const response = error instanceof UnauthorizedException ? error.getResponse() : null;
      // Ein fehlender zweiter Faktor ist zunächst eine Aufforderung, kein falscher Code.
      if (error instanceof UnauthorizedException && !(response && typeof response === 'object' && 'mfaRequired' in response)) {
        this.metrics.inc('login_failure');
        await this.security.failed(key, user.id, context);
      }
      throw error;
    }
    await this.security.succeeded(key);
    return user;
  }

  async login(dto: LoginDto, context: LoginContext = {}) {
    const user = await this.credentials(dto, context);
    this.metrics.inc('login_success');
    return this.issueTokens(user, true, undefined, { ...context, loginMethod: dto.otpCode ? 'password_mfa' : 'password' });
  }

  async reauthenticate(userId: number, sessionId: string, dto: { password: string; otpCode?: string }, context: LoginContext) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } });
    await this.credentials({ email: user.email, ...dto }, context);
    return this.security.confirm(userId, sessionId, context);
  }

  async afterMfaChange(userId: number, expectedVersion: number, context: LoginContext, enabled: boolean) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.authVersion !== expectedVersion) throw new UnauthorizedException('Kontodaten wurden zwischenzeitlich geändert. Bitte erneut anmelden.');
    await this.security.event(enabled ? 'mfa_enabled' : 'mfa_disabled', userId, context, userId);
    return this.issueTokens(user, true, undefined, { ...context, loginMethod: enabled ? 'password_mfa' : 'password' });
  }

  /** True, solange sich noch kein Benutzer jemals erfolgreich angemeldet hat. */
  async isFirstLogin() {
    const count = await this.prisma.user.count({ where: { lastLoginAt: { not: null } } });
    return { firstLogin: count === 0 };
  }

  async refresh(refreshToken: string, context: LoginContext = {}) {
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
          return await this.issueTokens(user, false, user.refreshToken, context);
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
      return this.tokens(migrated.user, migrated.id, decryptSecret(migrated.refreshTokenEnc), migrated.absoluteExpiresAt);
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
      return this.tokens(session.user, session.id, decryptSecret(session.refreshTokenEnc), session.absoluteExpiresAt);
    }
    if (!this.matchesRefreshToken(refreshToken, session.refreshHash))
      throw new UnauthorizedException('Refresh-Token ungültig');
    const next = await this.tokens(session.user, session.id, undefined, session.absoluteExpiresAt);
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
      return this.tokens(current.user, current.id, decryptSecret(current.refreshTokenEnc), current.absoluteExpiresAt);
    throw new UnauthorizedException('Refresh-Token ungültig');
  }

  async logout(userId: number, sessionId?: string) {
    if (sessionId) await this.prisma.authSession.deleteMany({ where: { id: sessionId, userId } });
    else await this.prisma.user.update({ where: { id: userId }, data: { refreshToken: null } });
    await this.security.event('logout', userId, {}, userId);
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
      session.absoluteExpiresAt.getTime() <= Date.now() ||
      session.authVersion !== session.user.authVersion
    )
      throw new UnauthorizedException('Refresh-Token ungültig');
  }

  private tokenExpiry(token: string): Date {
    const payload = this.jwt.decode<{ exp: number }>(token);
    return new Date(payload.exp * 1000);
  }

  async issueTokens(user: User, markLogin = false, legacyHash?: string, context: LoginContext = {}) {
    const absoluteExpiresAt = new Date(Date.now() + this.security.sessionMaxDays() * 86400_000);
    const id = randomUUID(),
      tokens = await this.tokens(user, id, undefined, absoluteExpiresAt);
    await this.prisma.$transaction(async (tx) => {
      // Wie beim globalen Widerruf zuerst den Benutzer sperren, danach Sitzungen ändern.
      const changed = await tx.user.updateMany({
        where: { id: user.id, authVersion: user.authVersion, ...(legacyHash ? { refreshToken: legacyHash } : {}) },
        data: {
          ...(markLogin ? { lastLoginAt: new Date() } : { updatedAt: new Date() }),
          ...(legacyHash ? { refreshToken: null } : {}),
        },
      });
      if (!changed.count) throw new UnauthorizedException('Kontodaten wurden geändert. Bitte erneut anmelden.');
      await tx.authSession.deleteMany({
        where: { userId: user.id, OR: [{ expiresAt: { lt: new Date() } }, { absoluteExpiresAt: { lt: new Date() } }, { authVersion: { not: user.authVersion } }] },
      });
      await tx.authSession.create({
        data: {
          id,
          userId: user.id,
          authVersion: user.authVersion,
          refreshHash: this.refreshTokenHash(tokens.refreshToken),
          refreshTokenEnc: encryptSecret(tokens.refreshToken),
          expiresAt: this.tokenExpiry(tokens.refreshToken),
          absoluteExpiresAt,
          lastSeenAt: new Date(),
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
          loginMethod: context.loginMethod ?? 'password',
          reauthenticatedAt: markLogin ? new Date() : null,
          ...(legacyHash ? { previousHash: legacyHash, previousValidUntil: new Date(Date.now() + 30000) } : {}),
        },
      });
    });
    if (markLogin) await this.security.event('login_success', user.id, context, user.id);
    return tokens;
  }

  refreshMaxAge(refreshToken: string) { return Math.max(0, this.tokenExpiry(refreshToken).getTime() - Date.now()); }

  private async tokens(user: User, sessionId: string, existingRefresh?: string, absoluteExpiresAt?: Date) {
    const payload = { sub: user.id, email: user.email, role: user.role, sid: sessionId };
    // jsonwebtoken (ueber @nestjs/jwt v11) typt expiresIn streng als
    // number | ms.StringValue; unsere Werte kommen als string aus der Config –
    // zur Laufzeit akzeptiert jsonwebtoken Dauer-Strings ("15m"/"7d") weiterhin.
    const cappedTtl = (ttl: string): JwtSignOptions['expiresIn'] => {
      const match = /^(\d+)\s*(ms|s|m|h|d|w)$/i.exec(ttl)!;
      const factors: Record<string, number> = { ms: .001, s: 1, m: 60, h: 3600, d: 86400, w: 604800 };
      const seconds = Number(match[1]) * factors[match[2].toLowerCase()];
      return absoluteExpiresAt ? Math.max(1, Math.min(seconds, Math.floor((absoluteExpiresAt.getTime() - Date.now()) / 1000))) : ttl as JwtSignOptions['expiresIn'];
    };
    const accessTtl = cappedTtl(this.config.get<string>('JWT_ACCESS_TTL', '15m'));
    const refreshTtl = cappedTtl(this.config.get<string>('JWT_REFRESH_TTL', '7d'));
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
