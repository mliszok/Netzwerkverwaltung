import { Body, Controller, Get, Post, HttpCode, HttpStatus, Req, Res, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import type { CookieOptions, Request, Response } from 'express';
import { AuthService } from './auth.service';
import { LoginDto, RegisterDto, MfaCodeDto, MfaPasswordDto } from './dto/auth.dto';
import { MfaService } from './mfa.service';
import { Public } from '../common/decorators/public.decorator';
import { CurrentUser, JwtUser } from '../common/decorators/current-user.decorator';
import { AuditObject } from '../common/decorators/audit-object.decorator';
import { loginContext } from './account-security.service';

const REFRESH_COOKIE = 'nv_refresh';
const REFRESH_COOKIE_PATH = '/api/auth';

export function durationMs(value: string): number | undefined {
  const match = /^(\d+)\s*(ms|s|m|h|d|w)$/i.exec(value);
  if (!match) return undefined;
  const factors: Record<string, number> = {
    ms: 1,
    s: 1_000,
    m: 60_000,
    h: 3_600_000,
    d: 86_400_000,
    w: 604_800_000,
  };
  return Number(match[1]) * factors[match[2].toLowerCase()];
}

// Audit-Objekttyp festgeschrieben (= bisher aus dem Klassennamen abgeleitet) – nicht umbenennen.
@AuditObject('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService,
    private readonly mfa: MfaService,
  ) {}

  private cookieOptions(req: Request): CookieOptions {
    return {
      httpOnly: true,
      // Express wertet wegen `trust proxy` auch X-Forwarded-Proto aus. Dadurch
      // ist das Cookie unter HTTPS immer Secure, ohne bestehende reine
      // HTTP-LAN-Installationen beim Upgrade funktionsunfähig zu machen.
      secure: req.secure,
      sameSite: 'strict',
      path: REFRESH_COOKIE_PATH,
      maxAge: durationMs(this.config.get<string>('JWT_REFRESH_TTL', '7d')),
    };
  }

  private setRefreshCookie(req: Request, res: Response, refreshToken: string): void {
    res.cookie(REFRESH_COOKIE, refreshToken, { ...this.cookieOptions(req), maxAge: this.auth.refreshMaxAge(refreshToken) });
  }

  private clearRefreshCookie(req: Request, res: Response): void {
    const { maxAge: _maxAge, ...options } = this.cookieOptions(req);
    res.clearCookie(REFRESH_COOKIE, options);
  }

  private refreshToken(req: Request): string {
    const rawCookie = req.headers.cookie;
    if (!rawCookie) throw new UnauthorizedException('Refresh-Token fehlt');

    for (const part of rawCookie.split(';')) {
      const [name, ...valueParts] = part.trim().split('=');
      if (name !== REFRESH_COOKIE) continue;
      const value = valueParts.join('=');
      if (!value) break;
      try {
        return decodeURIComponent(value);
      } catch {
        break;
      }
    }
    throw new UnauthorizedException('Refresh-Token fehlt');
  }

  private async respondWithSession(
    result: Promise<{ accessToken: string; refreshToken: string; user: unknown }>,
    req: Request,
    res: Response,
  ) {
    const { refreshToken, ...body } = await result;
    this.setRefreshCookie(req, res, refreshToken);
    return body;
  }

  // Strenges Limit gegen das Ausprobieren von Konten (DSGVO B6).
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Public()
  @Post('register')
  register(@Body() dto: RegisterDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.respondWithSession(this.auth.register(dto), req, res);
  }

  // Brute-Force-Schutz: max. 10 Login-Versuche pro Minute und IP.
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('login')
  login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.respondWithSession(this.auth.login(dto, loginContext(req)), req, res);
  }

  // Ob noch nie ein Login stattfand – steuert die Demo-Hinweise auf der Login-Seite.
  @Public()
  @Get('first-login')
  firstLogin() {
    return this.auth.isFirstLogin();
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('refresh')
  refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.respondWithSession(this.auth.refresh(this.refreshToken(req), loginContext(req)), req, res);
  }

  @HttpCode(HttpStatus.OK)
  @Post('logout')
  async logout(@CurrentUser() user: JwtUser, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const result = await this.auth.logout(user.id, user.sessionId);
    this.clearRefreshCookie(req, res);
    return result;
  }
  @Get('mfa') mfaStatus(@CurrentUser() user: JwtUser) { return this.mfa.status(user.id); }
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Post('mfa/setup') mfaSetup(@CurrentUser() user: JwtUser, @Body() dto: MfaPasswordDto) { return this.mfa.setup(user.id, dto.password); }
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Post('mfa/confirm') async mfaConfirm(@CurrentUser() user: JwtUser, @Body() dto: MfaCodeDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { authVersion, ...result } = await this.mfa.confirm(user.id, dto.otpCode);
    const session = await this.respondWithSession(this.auth.afterMfaChange(user.id, authVersion, loginContext(req), true), req, res);
    return { ...session, ...result };
  }
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Post('mfa/disable') async mfaDisable(@CurrentUser() user: JwtUser, @Body() dto: MfaPasswordDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { authVersion, ...result } = await this.mfa.disable(user.id, dto.password, dto.otpCode ?? '');
    const session = await this.respondWithSession(this.auth.afterMfaChange(user.id, authVersion, loginContext(req), false), req, res);
    return { ...session, ...result };
  }
}
