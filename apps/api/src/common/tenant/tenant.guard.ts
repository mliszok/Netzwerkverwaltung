import { BadRequestException, CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { TenantContext } from './tenant-context.service';

/**
 * Liest den X-Tenant-Id-Header, prüft den Zugriff des Benutzers (Admin darf
 * jeden Mandanten wählen, sonst nur zugewiesene) und legt den Mandanten im
 * TenantContext ab. Läuft NACH dem JWT- und Rollen-Guard.
 */
@Injectable()
export class TenantGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private ctx: TenantContext,
    private prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest();
    const user = req.user as { id: number; role: Role } | undefined;
    if (!user) return true;

    const isAdmin = user.role === Role.ADMIN;
    const raw = req.headers['x-tenant-id'];
    let tenantId: number | null = null;

    if (raw !== undefined && raw !== '') {
      tenantId = Number(raw);
      if (!Number.isInteger(tenantId)) {
        throw new BadRequestException('Ungültige X-Tenant-Id');
      }
      if (isAdmin) {
        const exists = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
        if (!exists) throw new BadRequestException('Mandant existiert nicht');
      } else {
        const member = await this.prisma.userTenant.findUnique({
          where: { userId_tenantId: { userId: user.id, tenantId } },
        });
        if (!member) throw new ForbiddenException('Kein Zugriff auf diesen Mandanten');
      }
    }

    this.ctx.set({ tenantId, isAdmin, userId: user.id });
    if (user.role === Role.AUDITOR && /^\/api\/audit(?:\?|$)/.test(req.originalUrl) && tenantId == null) throw new BadRequestException('Für die Auditor-Historie einen Mandanten auswählen.');
    return true;
  }
}
