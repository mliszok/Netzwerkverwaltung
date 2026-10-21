import { vi } from 'vitest';
import { createHash } from 'crypto';
import type { Request, Response } from 'express';
import { ConfigService } from '@nestjs/config';
import { SsoController } from './sso.controller';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';
import { AccountSecurityService } from './account-security.service';
import { encryptSecret } from '../common/crypto/secret-crypto';

const { grant } = vi.hoisted(() => ({ grant: vi.fn() }));
vi.mock('openid-client', () => ({ authorizationCodeGrant: grant }));
const originalSecret = process.env.NV_SECRET_KEY;

describe('SSO-Identitätsbestätigung', () => {
  const config = new ConfigService({
    OIDC_ISSUER: 'https://idp.example',
    OIDC_CLIENT_ID: 'client',
    OIDC_REDIRECT_URI: 'https://app.example/api/auth/sso/callback',
    WEB_ORIGIN: 'https://app.example',
  });
  let controller: SsoController;
  let state: {
    reauthSessionId: string;
    createdAt: Date;
    returnTo: string;
    expiresAt: Date;
    stateHash: string;
    browserHash: string;
    verifierEnc: string;
    nonce: string;
  };
  const prisma = { ssoLoginState: { findUnique: vi.fn(), deleteMany: vi.fn() }, user: { findFirst: vi.fn() } };
  const security = { confirm: vi.fn() },
    auth = { issueTokens: vi.fn() };
  const response = { clearCookie: vi.fn(), redirect: vi.fn() };
  const req = {
    headers: { cookie: 'nv_sso=browser-cookie' },
    originalUrl: '/api/auth/sso/callback?state=state',
    ip: '127.0.0.1',
    get: () => 'Test Browser',
  } as unknown as Request;
  afterAll(() => {
    if (originalSecret === undefined) delete process.env.NV_SECRET_KEY;
    else process.env.NV_SECRET_KEY = originalSecret;
  });
  beforeEach(() => {
    process.env.NV_SECRET_KEY = 'test-secret-key-for-sso-only';
    state = {
      reauthSessionId: 'own-session',
      returnTo: '/settings?tab=users',
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
      stateHash: 'state-hash',
      browserHash: createHash('sha256').update('browser-cookie').digest('hex'),
      verifierEnc: encryptSecret('verifier'),
      nonce: 'nonce',
    };
    prisma.ssoLoginState.findUnique.mockResolvedValue(state);
    prisma.ssoLoginState.deleteMany.mockResolvedValue({ count: 1 });
    prisma.user.findFirst.mockResolvedValue({ id: 7, mfaSecretEnc: null });
    security.confirm.mockResolvedValue({ success: true });
    grant.mockResolvedValue({ claims: () => ({ sub: 'external-user', auth_time: Math.floor(Date.now() / 1000) }) });
    controller = new SsoController(
      config,
      prisma as unknown as PrismaService,
      auth as unknown as AuthService,
      security as unknown as AccountSecurityService,
    );
    Object.defineProperty(controller, 'discovery', {
      value: Promise.resolve({ serverMetadata: () => ({ issuer: 'https://idp.example' }) }),
    });
  });
  it('bestätigt die gebundene bestehende Sitzung ohne einen neuen Login anzulegen', async () => {
    await controller.callback('state', req, response as unknown as Response);
    expect(security.confirm).toHaveBeenCalledWith(7, 'own-session', {
      ipAddress: '127.0.0.1',
      userAgent: 'Test Browser',
    });
    expect(auth.issueTokens).not.toHaveBeenCalled();
    expect(response.redirect).toHaveBeenCalledWith('https://app.example/settings?tab=users');
  });
  it.each([undefined, Math.floor(Date.now() / 1000) - 3600, Math.floor(Date.now() / 1000) + 3600])(
    'lehnt fehlende, alte oder zukünftige auth_time ab (%s)',
    async (authTime) => {
      grant.mockResolvedValue({ claims: () => ({ sub: 'external-user', auth_time: authTime }) });
      await expect(controller.callback('state', req, response as unknown as Response)).rejects.toThrow(
        'keine aktuelle Identitätsbestätigung',
      );
      expect(security.confirm).not.toHaveBeenCalled();
    },
  );
  it('lehnt den falschen Browser und wiederverwendete Zustände ab', async () => {
    state.browserHash = 'different';
    await expect(controller.callback('state', req, response as unknown as Response)).rejects.toThrow(
      'Browserzuordnung',
    );
    state.browserHash = createHash('sha256').update('browser-cookie').digest('hex');
    prisma.ssoLoginState.deleteMany.mockResolvedValue({ count: 0 });
    await expect(controller.callback('state', req, response as unknown as Response)).rejects.toThrow(
      'bereits verwendet',
    );
    expect(security.confirm).not.toHaveBeenCalled();
  });
  it('bestätigt keine inzwischen widerrufene oder einem anderen Konto gehörende Sitzung', async () => {
    security.confirm.mockRejectedValue(new Error('Sitzung wurde beendet'));
    await expect(controller.callback('state', req, response as unknown as Response)).rejects.toThrow(
      'Sitzung wurde beendet',
    );
    expect(response.redirect).not.toHaveBeenCalled();
  });
  it('akzeptiert für MFA-Konten keinen SSO-Nachweis ohne passenden MFA-ACR', async () => {
    prisma.user.findFirst.mockResolvedValue({ id: 7, mfaSecretEnc: 'configured' });
    await expect(controller.callback('state', req, response as unknown as Response)).rejects.toThrow('benötigt MFA');
    expect(security.confirm).not.toHaveBeenCalled();
  });
});
