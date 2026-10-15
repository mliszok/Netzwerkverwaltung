import type { ConfigService } from '@nestjs/config';
import type { PrismaService } from '../prisma/prisma.service';
import { AccountSecurityService } from './account-security.service';

describe('Sicherheitskonfiguration', () => {
  const service = (values: Record<string, string | undefined>) =>
    new AccountSecurityService(
      {} as PrismaService,
      { get: (name: string) => values[name] } as unknown as ConfigService,
    );
  it.each([undefined, '', '   '])(
    'verwendet bei fehlenden oder leeren Werten 30 Tage statt sofortigem Ablauf (%s)',
    (value) => {
      const security = service({ AUTH_SESSION_MAX_DAYS: value, AUTH_SECURITY_RETENTION_DAYS: value });
      expect(security.sessionMaxDays()).toBe(30);
      expect(security.securityRetentionDays()).toBe(30);
    },
  );
  it('übernimmt ausdrücklich konfigurierte Laufzeit und Aufbewahrung unabhängig voneinander', () => {
    const security = service({ AUTH_SESSION_MAX_DAYS: ' 14 ', AUTH_SECURITY_RETENTION_DAYS: '60' });
    expect(security.sessionMaxDays()).toBe(14);
    expect(security.securityRetentionDays()).toBe(60);
  });
});
