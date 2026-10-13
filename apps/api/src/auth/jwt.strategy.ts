import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { JwtUser } from '../common/decorators/current-user.decorator';
import { isAnonymizedEmail } from '../common/auth/anonymized-user';
import { PrismaService } from '../prisma/prisma.service';

interface JwtPayload {
  sub: number;
  email: string;
  role: string;
  sid?: string;
}

interface CachedUser {
  user: JwtUser;
  expiresAt: number;
}

// Rolle/Existenz kommen nicht mehr allein aus dem (bis zu 15 min gueltigen)
// Access-Token, sondern werden kurz gecacht gegen die Datenbank geprueft. So
// verlieren geloeschte, anonymisierte oder herabgestufte Benutzer ihre Rechte
// spaetestens nach CACHE_TTL_MS statt erst beim Token-Ablauf.
const CACHE_TTL_MS = 30_000;
const CACHE_MAX_ENTRIES = 2_000;

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  private readonly cache = new Map<number, CachedUser>();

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

  async validate(payload: JwtPayload): Promise<JwtUser> {
    const now = Date.now();
    const hit = this.cache.get(payload.sub);
    if (hit && hit.expiresAt > now) return { ...hit.user, ...(payload.sid ? { sessionId: payload.sid } : {}) };

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, email: true, role: true },
    });
    if (!user || isAnonymizedEmail(user.email)) {
      this.cache.delete(payload.sub);
      throw new UnauthorizedException('Benutzerkonto existiert nicht mehr.');
    }
    const current: JwtUser = { id: user.id, email: user.email, role: user.role };
    if (this.cache.size >= CACHE_MAX_ENTRIES) this.evictExpired(now);
    this.cache.set(user.id, { user: current, expiresAt: now + CACHE_TTL_MS });
    return { ...current, ...(payload.sid ? { sessionId: payload.sid } : {}) };
  }

  private evictExpired(now: number) {
    for (const [id, entry] of this.cache) {
      if (entry.expiresAt <= now) this.cache.delete(id);
    }
    // Notbremse, falls sehr viele Konten gleichzeitig aktiv sind.
    if (this.cache.size >= CACHE_MAX_ENTRIES) this.cache.clear();
  }
}
