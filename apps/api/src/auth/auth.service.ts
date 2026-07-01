import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, type JwtSignOptions } from '@nestjs/jwt';
import { Role, User } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { MetricsService } from '../common/metrics/metrics.service';
import { LoginDto, RegisterDto } from './dto/auth.dto';

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
    private config: ConfigService,
    private metrics: MetricsService,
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
    if (!user || !(await bcrypt.compare(dto.password, user.passwordHash))) {
      this.metrics.inc('login_failure');
      throw new UnauthorizedException('Ungültige Anmeldedaten');
    }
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
    const matches = await bcrypt.compare(refreshToken, user.refreshToken);
    if (!matches) {
      throw new UnauthorizedException('Refresh-Token ungültig');
    }
    return this.issueTokens(user);
  }

  async logout(userId: number) {
    await this.prisma.user.update({ where: { id: userId }, data: { refreshToken: null } });
    return { success: true };
  }

  private async issueTokens(user: User, markLogin = false) {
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
    });
    await this.prisma.user.update({
      where: { id: user.id },
      // lastLoginAt nur bei echtem Login setzen (nicht bei Refresh/Registrierung).
      data: { refreshToken: await bcrypt.hash(refreshToken, 10), ...(markLogin ? { lastLoginAt: new Date() } : {}) },
    });
    return {
      accessToken,
      refreshToken,
      user: { id: user.id, email: user.email, name: user.name, role: user.role },
    };
  }
}
