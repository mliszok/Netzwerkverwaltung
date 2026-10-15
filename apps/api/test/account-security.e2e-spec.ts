import { INestApplication, UnauthorizedException, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import { JwtService } from '@nestjs/jwt';
import { AppModule } from '../src/app.module';
import { AuthService } from '../src/auth/auth.service';
import { AccountSecurityService } from '../src/auth/account-security.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { TenantContext } from '../src/common/tenant/tenant-context.service';
import { TenantContextMiddleware } from '../src/common/tenant/tenant-context.middleware';
import { encryptSecret } from '../src/common/crypto/secret-crypto';
import { totp } from '../src/auth/totp';
import { unlockAdministrator } from '../src/maintenance/unlock-account';

describe('Sitzungsverwaltung und Kontoschutz (e2e)', () => {
  let app: INestApplication, prisma: PrismaService, security: AccountSecurityService;
  let ip = 1;
  const password = 'ReviewSecurity!123';
  const created: number[] = [];
  const sid = (token: string) => new JwtService().decode<{ sid: string }>(token).sid;
  const cookie = (res: { headers: Record<string, unknown> }) =>
    (res.headers['set-cookie'] as string[]).find((c) => c.startsWith('nv_refresh='))!.split(';')[0];
  const login = (email: string, pass = password, otpCode?: string) =>
    request(app.getHttpServer())
      .post('/api/auth/login')
      .set('X-Forwarded-For', `192.0.2.${ip++}`)
      .send({ email, password: pass, otpCode });
  const get = (path: string, token: string) =>
    request(app.getHttpServer())
      .get('/api/auth/security' + path)
      .set('Authorization', 'Bearer ' + token);
  const post = (path: string, token: string, data: object = {}) =>
    request(app.getHttpServer())
      .post('/api/auth/security' + path)
      .set('Authorization', 'Bearer ' + token)
      .send(data);
  const user = async (role: 'ADMIN' | 'READER' = 'READER') => {
    const value = await prisma.user.create({
      data: {
        email: randomUUID() + '@security.test',
        name: 'Sicherheitstest',
        role,
        passwordHash: await bcrypt.hash(password, 10),
      },
    });
    created.push(value.id);
    return value;
  };
  beforeAll(async () => {
    if (!/^\/netzwerkverwaltung_test(?:_|$)/.test(new URL(process.env.DATABASE_URL ?? '').pathname))
      throw new Error('Dedicated test database required');
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    app.getHttpAdapter().getInstance().set('trust proxy', 1);
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    const middleware = new TenantContextMiddleware(module.get(TenantContext));
    app.use(middleware.use.bind(middleware));
    await app.init();
    prisma = app.get(PrismaService);
    security = app.get(AccountSecurityService);
  });
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: created } } });
    await prisma.loginProtection.deleteMany();
    await app.close();
  });

  it('zeigt nur eigene Metadaten und sperrt widerrufene Access- und Refresh-Tokens sofort', async () => {
    const u = await user(),
      stranger = await user();
    const a = await login(u.email).expect(200),
      b = await login(u.email).expect(200),
      c = await login(stranger.email).expect(200);
    const overview = await get('', a.body.accessToken).expect(200);
    expect(overview.body.sessions).toHaveLength(2);
    expect(overview.body.sessions.filter((s: { current: boolean }) => s.current)).toHaveLength(1);
    expect(JSON.stringify(overview.body)).not.toMatch(/refreshHash|refreshTokenEnc|passwordHash/);
    await get('/users', a.body.accessToken).expect(403);
    await get('/users/' + stranger.id, a.body.accessToken).expect(403);
    await post('/revoke', a.body.accessToken, { scope: 'one', sessionId: sid(c.body.accessToken) }).expect(404);
    await post('/revoke', a.body.accessToken, { scope: 'one', sessionId: sid(b.body.accessToken) }).expect(200);
    await get('/current', b.body.accessToken).expect(401);
    await request(app.getHttpServer()).post('/api/auth/refresh').set('Cookie', cookie(b)).send({}).expect(401);
    await get('/current', a.body.accessToken).expect(200);
    await get('/current', c.body.accessToken).expect(200);
  });

  it('meldet andere Sitzungen ab und erfordert für weitreichende Aktionen eine frische Bestätigung', async () => {
    const u = await user();
    const a = await login(u.email).expect(200),
      b = await login(u.email).expect(200);
    await prisma.authSession.update({
      where: { id: sid(a.body.accessToken) },
      data: { reauthenticatedAt: new Date(Date.now() - 6 * 60_000) },
    });
    const denied = await post('/revoke', a.body.accessToken, { scope: 'others' }).expect(403);
    expect(denied.body.code).toBe('REAUTH_REQUIRED');
    await post('/reauth', a.body.accessToken, { password: 'wrong-password' }).expect(401);
    await get('/current', a.body.accessToken).expect(200);
    await post('/reauth', a.body.accessToken, { password }).expect(200);
    await post('/revoke', a.body.accessToken, { scope: 'others' }).expect(200);
    await get('/current', b.body.accessToken).expect(401);
    await get('/current', a.body.accessToken).expect(200);
    const all = await post('/revoke', a.body.accessToken, { scope: 'all' }).expect(200);
    expect(all.body.currentRevoked).toBe(true);
    expect(String(all.headers['set-cookie'])).toContain('nv_refresh=;');
    await get('/current', a.body.accessToken).expect(401);
  });

  it('beendet Tokens auch bei Passwortänderung und überschreitet die absolute Grenze beim Refresh nicht', async () => {
    const u = await user();
    const a = await login(u.email).expect(200);
    const absolute = new Date(Date.now() + 90_000);
    await prisma.authSession.update({ where: { id: sid(a.body.accessToken) }, data: { absoluteExpiresAt: absolute } });
    const renewed = await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .set('Cookie', cookie(a))
      .send({})
      .expect(200);
    expect(new JwtService().decode<{ exp: number }>(renewed.body.accessToken).exp * 1000).toBeLessThanOrEqual(
      absolute.getTime(),
    );
    expect(new JwtService().decode<{ exp: number }>(cookie(renewed).split('=')[1]).exp * 1000).toBeLessThanOrEqual(
      absolute.getTime(),
    );
    await prisma.user.update({ where: { id: u.id }, data: { authVersion: { increment: 1 } } });
    await get('/current', renewed.body.accessToken).expect(401);
    const b = await login(u.email).expect(200);
    await prisma.authSession.update({
      where: { id: sid(b.body.accessToken) },
      data: { absoluteExpiresAt: new Date(Date.now() - 1) },
    });
    await get('/current', b.body.accessToken).expect(401);
    await request(app.getHttpServer()).post('/api/auth/refresh').set('Cookie', cookie(b)).send({}).expect(401);
  });

  it('staffelt Pausen dauerhaft, verlängert sie durch blockierte Anfragen nicht und behält aktive Sitzungen', async () => {
    const u = await user(),
      a = await login(u.email).expect(200);
    for (let i = 1; i <= 8; i++) {
      if (i > 5)
        await prisma.loginProtection.update({
          where: { key: security.key('', u.id) },
          data: { blockedUntil: new Date(Date.now() - 1) },
        });
      const response = await login(u.email, 'wrong-password').expect(i >= 5 ? 429 : 401);
      if (i >= 5) expect(response.body.retryAfterSeconds).toBe([30, 60, 120, 300][i - 5]);
    }
    const state = await prisma.loginProtection.findUniqueOrThrow({ where: { key: security.key('', u.id) } });
    await login(u.email).expect(429);
    expect((await prisma.loginProtection.findUniqueOrThrow({ where: { key: state.key } })).blockedUntil).toEqual(
      state.blockedUntil,
    );
    await get('/current', a.body.accessToken).expect(200);
    await prisma.loginProtection.update({
      where: { key: state.key },
      data: { blockedUntil: new Date(Date.now() - 1), windowStartedAt: new Date(Date.now() - 16 * 60_000) },
    });
    await login(u.email, 'wrong-password').expect(401);
    expect((await prisma.loginProtection.findUniqueOrThrow({ where: { key: state.key } })).failedCount).toBe(1);
    await login(u.email).expect(200);
    expect(await prisma.loginProtection.count({ where: { key: state.key } })).toBe(0);
  });

  it('zählt verteilte parallele Fehlversuche atomar und behandelt unbekannte Konten vergleichbar', async () => {
    const u = await user();
    const responses = await Promise.all(Array.from({ length: 8 }, () => login(u.email, 'wrong-password')));
    expect(responses.every((r) => [401, 429].includes(r.status))).toBe(true);
    expect(
      (await prisma.loginProtection.findUniqueOrThrow({ where: { key: security.key('', u.id) } })).failedCount,
    ).toBe(5);
    const email = randomUUID() + '@unknown.test';
    for (let i = 1; i <= 5; i++) await login(email, 'wrong-password').expect(i === 5 ? 429 : 401);
    const unknown = await prisma.loginProtection.findUniqueOrThrow({ where: { key: security.key(email) } });
    expect(unknown.key).not.toContain(email);
    expect(unknown.failedCount).toBe(5);
  });

  it('zählt fehlende MFA-Codes nicht, falsche Codes aber schon', async () => {
    const u = await user();
    await prisma.user.update({
      where: { id: u.id },
      data: { mfaSecretEnc: encryptSecret('JBSWY3DPEHPK3PXP'), mfaRecoveryHashes: [] },
    });
    const missing = await login(u.email).expect(401);
    expect(missing.body.mfaRequired).toBe(true);
    expect(await prisma.loginProtection.count({ where: { key: security.key('', u.id) } })).toBe(0);
    await login(u.email, password, 'definitely-wrong').expect(401);
    expect(
      (await prisma.loginProtection.findUniqueOrThrow({ where: { key: security.key('', u.id) } })).failedCount,
    ).toBe(1);
  });

  it('erneuert nach MFA-Aktivierung nur die bestätigte Sitzung und liefert Wiederherstellungscodes', async () => {
    const u = await user(),
      a = await login(u.email).expect(200),
      b = await login(u.email).expect(200);
    const setup = await request(app.getHttpServer())
      .post('/api/auth/mfa/setup')
      .set('Authorization', 'Bearer ' + a.body.accessToken)
      .send({ password })
      .expect(201);
    const enabled = await request(app.getHttpServer())
      .post('/api/auth/mfa/confirm')
      .set('Authorization', 'Bearer ' + a.body.accessToken)
      .send({ otpCode: totp(setup.body.secret, Math.floor(Date.now() / 30_000)) })
      .expect(201);
    expect(enabled.body.recoveryCodes).toHaveLength(10);
    expect(enabled.body.authVersion).toBeUndefined();
    await get('/current', enabled.body.accessToken).expect(200);
    await get('/current', a.body.accessToken).expect(401);
    await get('/current', b.body.accessToken).expect(401);
    await request(app.getHttpServer()).post('/api/auth/refresh').set('Cookie', cookie(enabled)).send({}).expect(200);
  });

  it('Administratoren können entsperren, fremde Sitzungen beenden und Bereinigung löscht abgelaufene Daten', async () => {
    const admin = await user('ADMIN'),
      u = await user();
    const a = await login(admin.email).expect(200),
      b = await login(u.email).expect(200);
    for (let i = 1; i <= 5; i++) await login(u.email, 'wrong-password').expect(i === 5 ? 429 : 401);
    await post('/users/' + u.id + '/unlock', b.body.accessToken).expect(403);
    const summary = await get('/users', a.body.accessToken).expect(200);
    expect(summary.body.find((s: { userId: number }) => s.userId === u.id).blockedUntil).toBeTruthy();
    await post('/users/' + u.id + '/unlock', a.body.accessToken).expect(200);
    await login(u.email).expect(200);
    await post('/users/' + u.id + '/revoke', a.body.accessToken, { scope: 'all' }).expect(200);
    await get('/current', b.body.accessToken).expect(401);
    const old = await prisma.securityEvent.create({
      data: { userId: u.id, kind: 'login_failure', createdAt: new Date(Date.now() - 31 * 86400_000) },
    });
    await security.purge();
    expect(await prisma.securityEvent.count({ where: { id: old.id } })).toBe(0);
    expect(await prisma.securityEvent.count({ where: { userId: u.id, kind: 'login_unlocked' } })).toBe(1);
  });

  it('nach einem globalen Widerruf kann ein vorher begonnener Login keine neue Sitzung erzeugen', async () => {
    const u = await user(),
      a = await login(u.email).expect(200);
    await post('/revoke', a.body.accessToken, { scope: 'all' }).expect(200);
    await expect(app.get(AuthService).issueTokens(u, true)).rejects.toThrow('Kontodaten wurden geändert');
    expect(await prisma.authSession.count({ where: { userId: u.id } })).toBe(0);
  });
  it('parallele Anmeldung und globaler Widerruf benutzen dieselbe Sperrreihenfolge', async () => {
    const u = await user(), auth = app.get(AuthService), a = await login(u.email).expect(200);
    const old = await auth.issueTokens(u);
    await prisma.authSession.update({ where: { id: sid(old.accessToken) }, data: { expiresAt: new Date(Date.now() - 1) } });
    const [signIn, revoke] = await Promise.allSettled([
      auth.issueTokens(u, true), security.revoke(u.id, u.id, sid(a.body.accessToken), 'all'),
    ]);
    expect(revoke.status).toBe('fulfilled');
    if (signIn.status === 'rejected') expect(signIn.reason).toBeInstanceOf(UnauthorizedException);
    expect(await prisma.authSession.count({ where: { userId: u.id } })).toBe(0);
  });
  it('die lokale Wiederherstellung entsperrt nur Administratoren und protokolliert ohne Passwort- oder MFA-Reset', async () => {
    const a = await user('ADMIN'),
      reader = await user();
    await prisma.loginProtection.create({
      data: { key: security.key('', a.id), failedCount: 5, blockedUntil: new Date(Date.now() + 30_000) },
    });
    await expect(unlockAdministrator(prisma, reader.email)).rejects.toThrow('Kein Administratorkonto');
    await unlockAdministrator(prisma, a.email);
    expect(await prisma.loginProtection.count({ where: { key: security.key('', a.id) } })).toBe(0);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: a.id } })).passwordHash).toBe(a.passwordHash);
    expect(await prisma.securityEvent.count({ where: { userId: a.id, kind: 'recovery_unlock' } })).toBe(1);
  });
});
