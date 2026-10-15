import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { createHmac } from 'crypto';
import type { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service';

export type LoginContext = { ipAddress?: string; userAgent?: string; loginMethod?: string };
export function loginContext(req: Request): LoginContext {
  return { ipAddress: req.ip?.slice(0, 64), userAgent: req.get('user-agent')?.slice(0, 512) };
}
const WINDOW_MS = 15 * 60_000;
const REAUTH_MS = 5 * 60_000;

@Injectable()
export class AccountSecurityService {
  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
  ) {}

  sessionMaxDays() {
    return Number(String(this.config.get('AUTH_SESSION_MAX_DAYS') ?? '').trim() || '30');
  }
  securityRetentionDays() {
    return Number(String(this.config.get('AUTH_SECURITY_RETENTION_DAYS') ?? '').trim() || '30');
  }

  key(email: string, userId?: number) {
    return userId
      ? `user:${userId}`
      : 'unknown:' +
          createHmac('sha256', this.config.getOrThrow<string>('JWT_ACCESS_SECRET'))
            // Dieselbe Schreibweise wie der bestehende, exakte Konto-Lookup;
            // unterschiedliche Normalisierung würde Anmeldepausen zum Konto-Orakel machen.
            .update(email)
            .digest('hex');
  }

  async checkPause(key: string) {
    const state = await this.prisma.loginProtection.findUnique({ where: { key } });
    if (state?.blockedUntil && state.blockedUntil.getTime() > Date.now()) this.paused(state.blockedUntil);
  }

  private paused(until: Date): never {
    throw new HttpException(
      {
        code: 'LOGIN_PAUSED',
        message: 'Zu viele Anmeldeversuche. Bitte nach der Anmeldepause erneut versuchen.',
        retryAfterSeconds: Math.max(1, Math.ceil((until.getTime() - Date.now()) / 1000)),
        retryAt: until.toISOString(),
      },
      429,
    );
  }

  async failed(key: string, userId: number | undefined, context: LoginContext) {
    // Ein einzelnes UPSERT sperrt die Zeile auch bei parallelen API-Instanzen.
    // Während einer Pause werden weder Zähler noch Ablaufzeit verändert.
    const now = new Date(),
      cutoff = new Date(now.getTime() - WINDOW_MS);
    const rows = await this.prisma.$queryRaw<{ failedCount: number; blockedUntil: Date | null }[]>`
      INSERT INTO "LoginProtection" ("key", "failedCount", "windowStartedAt", "updatedAt") VALUES (${key}, 1, ${now}, ${now})
      ON CONFLICT ("key") DO UPDATE SET
        "failedCount" = CASE WHEN "LoginProtection"."windowStartedAt" <= ${cutoff} THEN 1 ELSE "LoginProtection"."failedCount" + 1 END,
        "windowStartedAt" = CASE WHEN "LoginProtection"."windowStartedAt" <= ${cutoff} THEN ${now} ELSE "LoginProtection"."windowStartedAt" END,
        "blockedUntil" = CASE
          WHEN "LoginProtection"."windowStartedAt" <= ${cutoff} THEN NULL
          WHEN "LoginProtection"."failedCount" + 1 >= 8 THEN ${now}::timestamp + interval '5 minutes'
          WHEN "LoginProtection"."failedCount" + 1 = 7 THEN ${now}::timestamp + interval '2 minutes'
          WHEN "LoginProtection"."failedCount" + 1 = 6 THEN ${now}::timestamp + interval '1 minute'
          WHEN "LoginProtection"."failedCount" + 1 = 5 THEN ${now}::timestamp + interval '30 seconds'
          ELSE NULL END,
        "updatedAt" = ${now}
      WHERE "LoginProtection"."blockedUntil" IS NULL OR "LoginProtection"."blockedUntil" <= ${now}
      RETURNING "failedCount", "blockedUntil"`;
    if (!rows.length) {
      await this.checkPause(key);
      return;
    }
    await this.event('login_failure', userId, context);
    if (rows[0].blockedUntil) {
      await this.event('login_paused', userId, context);
      this.paused(rows[0].blockedUntil);
    }
  }

  async succeeded(key: string) {
    await this.prisma.loginProtection.deleteMany({ where: { key } });
  }

  event(kind: string, userId: number | undefined, context: LoginContext = {}, actorUserId?: number) {
    return this.prisma.securityEvent.create({ data: { kind, userId, actorUserId, ipAddress: context.ipAddress } });
  }

  async current(userId: number, sessionId?: string) {
    const session = sessionId
      ? await this.prisma.authSession.findUnique({
          where: { id: sessionId },
          include: { user: { select: { authVersion: true, oidcIssuer: true, oidcSubject: true } } },
        })
      : null;
    if (
      !session ||
      session.userId !== userId ||
      session.authVersion !== session.user.authVersion ||
      session.expiresAt.getTime() <= Date.now() ||
      session.absoluteExpiresAt.getTime() <= Date.now()
    )
      throw new UnauthorizedException({
        code: 'SESSION_ENDED',
        message: 'Diese Sitzung wurde beendet oder ist abgelaufen. Bitte erneut anmelden.',
      });
    return session;
  }

  async assertRecent(userId: number, sessionId?: string) {
    const session = await this.current(userId, sessionId);
    if (!session.reauthenticatedAt || session.reauthenticatedAt.getTime() < Date.now() - REAUTH_MS)
      throw new ForbiddenException({ code: 'REAUTH_REQUIRED', message: 'Bitte bestätigen Sie Ihre Identität erneut.' });
    return session;
  }

  async confirm(userId: number, sessionId: string, context: LoginContext) {
    const session = await this.current(userId, sessionId);
    const changed = await this.prisma.authSession.updateMany({
      where: { id: session.id, authVersion: session.authVersion },
      data: { reauthenticatedAt: new Date() },
    });
    if (!changed.count) throw new UnauthorizedException('Sitzung wurde beendet.');
    await this.event('identity_confirmed', userId, context, userId);
    return { success: true };
  }

  async overview(userId: number, actorId: number, sessionId?: string) {
    const actorSession = await this.current(actorId, sessionId);
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, authVersion: true },
    });
    if (!user) throw new NotFoundException('Benutzer nicht gefunden.');
    const [sessions, protection, events] = await Promise.all([
      this.prisma.authSession.findMany({
        where: {
          userId,
          authVersion: user.authVersion,
          expiresAt: { gt: new Date() },
          absoluteExpiresAt: { gt: new Date() },
        },
        select: {
          id: true,
          createdAt: true,
          lastSeenAt: true,
          expiresAt: true,
          absoluteExpiresAt: true,
          ipAddress: true,
          userAgent: true,
          loginMethod: true,
        },
        orderBy: { lastSeenAt: 'desc' },
      }),
      this.prisma.loginProtection.findUnique({ where: { key: this.key('', userId) } }),
      this.prisma.securityEvent.findMany({
        where: { userId },
        select: { id: true, kind: true, createdAt: true, ipAddress: true, actorUserId: true },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
    ]);
    return {
      user: { id: user.id, name: user.name },
      sessions: sessions.map((s) => ({ ...s, current: s.id === sessionId })),
      events,
      blockedUntil: protection?.blockedUntil && protection.blockedUntil > new Date() ? protection.blockedUntil : null,
      failedCount:
        protection && protection.windowStartedAt.getTime() > Date.now() - WINDOW_MS ? protection.failedCount : 0,
      reauthentication: {
        method: actorSession.loginMethod,
        ssoAvailable:
          !!actorSession.user.oidcIssuer &&
          !!actorSession.user.oidcSubject &&
          !!this.config.get('OIDC_ISSUER') &&
          !!this.config.get('OIDC_CLIENT_ID') &&
          !!this.config.get('OIDC_REDIRECT_URI'),
        required: !actorSession.reauthenticatedAt || actorSession.reauthenticatedAt.getTime() < Date.now() - REAUTH_MS,
      },
      policy: {
        absoluteDays: this.sessionMaxDays(),
        retentionDays: this.securityRetentionDays(),
      },
    };
  }

  async summaries() {
    const now = new Date();
    return this.prisma.$queryRaw<{ userId: number; sessions: number; blockedUntil: Date | null }[]>`
      SELECT u.id AS "userId", COUNT(s.id)::int AS sessions, MAX(p."blockedUntil") AS "blockedUntil"
      FROM "User" u LEFT JOIN "AuthSession" s ON s."userId" = u.id AND s."authVersion" = u."authVersion" AND s."expiresAt" > ${now} AND s."absoluteExpiresAt" > ${now}
      LEFT JOIN "LoginProtection" p ON p.key = 'user:' || u.id::text AND p."blockedUntil" > ${now}
      GROUP BY u.id`;
  }

  async revoke(
    userId: number,
    actorId: number,
    actorSessionId: string,
    scope: 'one' | 'others' | 'all',
    targetId?: string,
    context: LoginContext = {},
  ) {
    if (scope === 'others' && userId !== actorId)
      throw new BadRequestException('Andere Sitzungen lassen sich nur für das eigene Konto abmelden.');
    if (scope !== 'one' || userId !== actorId) await this.assertRecent(actorId, actorSessionId);
    if (scope === 'one' && !targetId) throw new NotFoundException('Sitzung nicht gefunden.');
    const result = await this.prisma.$transaction(async (tx) => {
      if (scope === 'one' && !(await tx.authSession.count({ where: { userId, id: targetId } })))
        throw new NotFoundException('Sitzung bereits beendet oder nicht gefunden.');
      // Dieselbe Benutzerzeile wie issueTokens sperren: ein alter Login kann nach „alle“ keine Sitzung nachschieben.
      await tx.user.update({
        where: { id: userId },
        data: { refreshToken: null, ...(scope === 'all' ? { authVersion: { increment: 1 } } : {}) },
      });
      return tx.authSession.deleteMany({
        where: {
          userId,
          ...(scope === 'one' ? { id: targetId } : scope === 'others' ? { id: { not: actorSessionId } } : {}),
        },
      });
    });
    if (scope === 'one' && !result.count) throw new NotFoundException('Sitzung bereits beendet oder nicht gefunden.');
    await this.event(
      scope === 'all' ? 'sessions_revoked_all' : scope === 'others' ? 'sessions_revoked_others' : 'session_revoked',
      userId,
      context,
      actorId,
    );
    return {
      success: true,
      currentRevoked: actorId === userId && (scope === 'all' || (scope === 'one' && targetId === actorSessionId)),
    };
  }

  async unlock(userId: number, actorId: number, sessionId: string, context: LoginContext) {
    await this.assertRecent(actorId, sessionId);
    if (!(await this.prisma.user.count({ where: { id: userId } })))
      throw new NotFoundException('Benutzer nicht gefunden.');
    await this.succeeded(this.key('', userId));
    await this.event('login_unlocked', userId, context, actorId);
    return { success: true };
  }

  @Cron('0 */30 * * * *')
  async purge() {
    const days = this.securityRetentionDays();
    await this.prisma.securityEvent.deleteMany({
      where: { createdAt: { lt: new Date(Date.now() - days * 86400_000) } },
    });
    await this.prisma.loginProtection.deleteMany({
      where: {
        updatedAt: { lt: new Date(Date.now() - WINDOW_MS) },
        OR: [{ blockedUntil: null }, { blockedUntil: { lte: new Date() } }],
      },
    });
  }
}
