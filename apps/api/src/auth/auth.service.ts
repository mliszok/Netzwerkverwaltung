import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, type JwtSignOptions } from '@nestjs/jwt';
import { Role, User } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { createHash, randomUUID, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { MetricsService } from '../common/metrics/metrics.service';
import { LoginDto, RegisterDto } from './dto/auth.dto';
import { MfaService } from './mfa.service';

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
    let payload: { sub: number };
    try {
      payload = await this.jwt.verifyAsync(refreshToken, {
        secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Refresh-Token ungültig');
    }
    const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || !user.refreshToken) {
      throw new UnauthorizedException('Refresh-Token ungültig');
    }
    const matches = this.matchesRefreshToken(refreshToken, user.refreshToken);
    if (!matches) {
      throw new UnauthorizedException('Refresh-Token ungültig');
    }
    return this.issueTokens(user, false, user.refreshToken);
  }

  async logout(userId: number) {
    await this.prisma.user.update({ where: { id: userId }, data: { refreshToken: null } });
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

  async issueTokens(user: User, markLogin = false, expectedRefreshHash?: string) {
    const payload = { sub: user.id, email: user.email, role: user.role };
    // jsonwebtoken (ueber @nestjs/jwt v11) typt expiresIn streng als
    // number | ms.StringValue; unsere Werte kommen als string aus der Config –
    // zur Laufzeit akzeptiert jsonwebtoken Dauer-Strings ("15m"/"7d") weiterhin.
    const accessTtl = this.config.get<string>('JWT_ACCESS_TTL', '15m') as JwtSignOptions['expiresIn'];
    const refreshTtl = this.config.get<string>('JWT_REFRESH_TTL', '7d') as JwtSignOptions['expiresIn'];
    const accessToken = await this.jwt.signAsync(payload, {
      secret: this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
      expiresIn: accessTtl,
    });
    const refreshToken = await this.jwt.signAsync(payload, {
      secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
      expiresIn: refreshTtl,
      jwtid: randomUUID(),
    });
    const data = {
      refreshToken: this.refreshTokenHash(refreshToken),
      // lastLoginAt nur bei echtem Login setzen (nicht bei Refresh/Registrierung).
      ...(markLogin ? { lastLoginAt: new Date() } : {}),
    };
    if (expectedRefreshHash) {
      // Compare-and-Set: Bei zwei parallelen Refresh-Versuchen darf nur der
      // erste den zuvor geprüften Fingerabdruck ersetzen.
      const rotated = await this.prisma.user.updateMany({
        where: { id: user.id, refreshToken: expectedRefreshHash },
        data,
      });
      if (rotated.count !== 1) {
        throw new UnauthorizedException('Refresh-Token ungültig');
      }
    } else {
      await this.prisma.user.update({ where: { id: user.id }, data });
    }
    return {
      accessToken,
      refreshToken,
      user: { id: user.id, email: user.email, name: user.name, role: user.role, defaultTenantId: user.defaultTenantId },
    };
  }
}
