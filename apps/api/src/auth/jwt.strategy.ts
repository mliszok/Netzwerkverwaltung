import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { JwtUser } from '../common/decorators/current-user.decorator';
import { isAnonymizedEmail } from '../common/auth/anonymized-user';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>('JWT_ACCESS_SECRET'),
    });
  }

  async validate(payload: { sub: number; sid?: string }): Promise<JwtUser> {
    // Keine positive Sitzungscache: Abmelden und Kontosicherheitsänderungen gelten ab der nächsten Anfrage.
    // Alte Access-Tokens ohne SID werden durch den vorhandenen Cookie-Refresh migriert.
    const session =
      typeof payload.sid === 'string' && payload.sid.length <= 64
        ? await this.prisma.authSession.findUnique({
            where: { id: payload.sid },
            select: {
              id: true,
              userId: true,
              authVersion: true,
              expiresAt: true,
              absoluteExpiresAt: true,
              lastSeenAt: true,
              user: { select: { id: true, email: true, role: true, authVersion: true } },
            },
          })
        : null;
    const now = new Date();
    if (
      !session ||
      session.userId !== payload.sub ||
      session.authVersion !== session.user.authVersion ||
      session.expiresAt <= now ||
      session.absoluteExpiresAt <= now ||
      isAnonymizedEmail(session.user.email)
    )
      throw new UnauthorizedException({
        code: 'SESSION_ENDED',
        message: 'Diese Sitzung wurde beendet oder ist abgelaufen. Bitte erneut anmelden.',
      });
    if (session.lastSeenAt.getTime() < now.getTime() - 5 * 60_000)
      await this.prisma.authSession.updateMany({
        where: { id: session.id, lastSeenAt: { lt: new Date(now.getTime() - 5 * 60_000) } },
        data: { lastSeenAt: now },
      });
    return { id: session.user.id, email: session.user.email, role: session.user.role, sessionId: session.id };
  }
}
