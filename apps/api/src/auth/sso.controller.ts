import { BadRequestException, Body, Controller, Get, Post, Query, Req, Res, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import { Role } from '@prisma/client';
import { IsEmail, IsString, MaxLength } from 'class-validator';
import { createHash, randomBytes } from 'crypto';
import type { Request, Response } from 'express';
import type * as Oidc from 'openid-client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';
import { durationMs } from './auth.controller';
import { Public } from '../common/decorators/public.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { AuditObject } from '../common/decorators/audit-object.decorator';
import { decryptSecret, encryptSecret } from '../common/crypto/secret-crypto';
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
class LinkDto {
  @IsEmail() email!: string;
  @IsString() @MaxLength(255) subject!: string;
}
@Controller('auth/sso')
export class SsoController {
  private discovery?: Promise<Oidc.Configuration>;
  constructor(private config: ConfigService, private prisma: PrismaService, private auth: AuthService) {}
  @Public() @Get('status') status() { return { enabled: !!this.config.get('OIDC_ISSUER') && !!this.config.get('OIDC_CLIENT_ID') && !!this.config.get('OIDC_REDIRECT_URI') }; }
  private async client() {
    if (!this.status().enabled) throw new BadRequestException('SSO ist nicht konfiguriert.');
    if (!this.discovery) {
      const oidc = await import('openid-client');
      const issuer = new URL(this.config.getOrThrow<string>('OIDC_ISSUER'));
      if (issuer.protocol !== 'https:') throw new BadRequestException('SSO benötigt einen HTTPS-Issuer.');
      this.discovery = oidc.discovery(issuer, this.config.getOrThrow('OIDC_CLIENT_ID'), this.config.get<string>('OIDC_CLIENT_SECRET')).catch(error => { this.discovery = undefined; throw error; });
    }
    return this.discovery;
  }
  @Public() @Throttle({ default: { ttl: 60_000, limit: 10 } }) @Get('start')
  async start(@Req() req: Request, @Res() res: Response) {
    const client = await this.client();
    const oidc = await import('openid-client');
    const state = oidc.randomState(), nonce = oidc.randomNonce(), verifier = oidc.randomPKCECodeVerifier();
    const browser = randomBytes(32).toString('hex');
    await this.prisma.ssoLoginState.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    await this.prisma.ssoLoginState.create({ data: { stateHash: hash(state), verifierEnc: encryptSecret(verifier), nonce, browserHash: hash(browser), expiresAt: new Date(Date.now() + 10 * 60_000) } });
    res.cookie('nv_sso', browser, { httpOnly: true, secure: req.secure, sameSite: 'lax', path: '/api/auth/sso', maxAge: 600_000 });
    const parameters: Record<string, string> = { redirect_uri: this.config.getOrThrow('OIDC_REDIRECT_URI'), scope: 'openid email profile', state, nonce, code_challenge_method: 'S256', code_challenge: await oidc.calculatePKCECodeChallenge(verifier) };
    const acr = this.config.get<string>('OIDC_MFA_ACR');
    if (acr) parameters.acr_values = acr;
    res.redirect(oidc.buildAuthorizationUrl(client, parameters).href);
  }
  @Public() @Throttle({ default: { ttl: 60_000, limit: 10 } }) @Get('callback')
  async callback(@Query('state') state: string, @Req() req: Request, @Res() res: Response) {
    const client = await this.client();
    const oidc = await import('openid-client');
    if (typeof state !== 'string' || state.length > 200) throw new UnauthorizedException('SSO-Anfrage ungültig.');
    const stored = await this.prisma.ssoLoginState.findUnique({ where: { stateHash: hash(state) } });
    const cookie = req.headers.cookie?.split(';').map(value => value.trim()).find(value => value.startsWith('nv_sso='))?.slice(7);
    if (!stored || stored.expiresAt < new Date() || !cookie || hash(cookie) !== stored.browserHash) throw new UnauthorizedException('SSO-Anfrage abgelaufen oder Browserzuordnung ungültig.');
    const consumed = await this.prisma.ssoLoginState.deleteMany({ where: { stateHash: stored.stateHash, expiresAt: { gt: new Date() } } });
    if (consumed.count !== 1) throw new UnauthorizedException('SSO-Anfrage bereits verwendet.');
    res.clearCookie('nv_sso', { httpOnly: true, secure: req.secure, sameSite: 'lax', path: '/api/auth/sso' });
    const callbackUrl = new URL(this.config.getOrThrow<string>('OIDC_REDIRECT_URI'));
    callbackUrl.search = new URL(req.originalUrl, 'https://callback.invalid').search;
    const tokens = await oidc.authorizationCodeGrant(client, callbackUrl, { pkceCodeVerifier: decryptSecret(stored.verifierEnc), expectedState: state, expectedNonce: stored.nonce, idTokenExpected: true });
    const claims = tokens.claims();
    if (!claims?.sub) throw new UnauthorizedException('Keine bestätigte SSO-Identität.');
    const issuer = client.serverMetadata().issuer;
    const user = await this.prisma.user.findFirst({ where: { oidcIssuer: issuer, oidcSubject: claims.sub }, omit: { mfaSecretEnc: false } });
    if (!user) throw new UnauthorizedException('Diese SSO-Identität ist keinem Konto zugeordnet. Administrator kontaktieren.');
    const requiredAcr = this.config.get<string>('OIDC_MFA_ACR');
    if (user.mfaSecretEnc && (!requiredAcr || claims.acr !== requiredAcr)) throw new UnauthorizedException('Dieses Konto benötigt MFA. Mit Passwort und Authenticator anmelden oder den SSO-MFA-Nachweis konfigurieren.');
    const session = await this.auth.issueTokens(user, true);
    res.cookie('nv_refresh', session.refreshToken, { httpOnly: true, secure: req.secure, sameSite: 'strict', path: '/api/auth', maxAge: durationMs(this.config.get<string>('JWT_REFRESH_TTL', '7d')) });
    const origin = this.config.get<string>('WEB_ORIGIN', '').split(',')[0].trim() || callbackUrl.origin;
    res.redirect(new URL('/', origin).href);
  }
  @Roles(Role.ADMIN) @AuditObject('SsoBinding') @Post('link')
  async link(@Body() dto: LinkDto) {
    const client = await this.client();
    if (!dto.subject.trim()) throw new BadRequestException('Subject darf nicht leer sein.');
    const issuer = client.serverMetadata().issuer;
    const existing = await this.prisma.user.findFirst({ where: { oidcIssuer: issuer, oidcSubject: dto.subject } });
    if (existing && existing.email !== dto.email) throw new BadRequestException('Die Identität gehört bereits einem anderen Konto.');
    const user = await this.prisma.user.update({ where: { email: dto.email }, data: { oidcIssuer: issuer, oidcSubject: dto.subject } });
    return { id: user.id, email: user.email, linked: true };
  }
}
