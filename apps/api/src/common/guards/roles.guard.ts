import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

/**
 * Prüft rollenbasierte Berechtigungen (RBAC). Greift nur, wenn eine Route
 * mit @Roles(...) annotiert ist. ADMIN hat immer Zugriff.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [context.getHandler(), context.getClass()])) return true;
    const request = context.switchToHttp().getRequest();
    const user = request.user;
    const path = String(request.originalUrl ?? request.url).split('?')[0];
    const read = ['GET', 'HEAD', 'OPTIONS'].includes(request.method);
    const ownAccount = /^\/api\/(?:auth(?:\/|$)|users\/me(?:\/|$))/.test(path);
    if (user?.role === Role.EXPORTER && !ownAccount && !(read && (/^\/api\/export(?:\/|$)/.test(path) || path === '/api/tenants' || path === '/api/integrations/address-export' || path === '/api/equipment/export'))) throw new ForbiddenException('Diese Rolle erlaubt ausschließlich Exporte und die eigene Kontoverwaltung.');
    if (user?.role === Role.AUDITOR && !read && !ownAccount) throw new ForbiddenException('Auditoren besitzen ausschließlich Leserechte.');
    const requiredRoles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }
    if (!user) {
      throw new ForbiddenException('Keine Benutzerinformationen vorhanden');
    }
    if (user.role === Role.ADMIN || requiredRoles.includes(user.role)) {
      return true;
    }
    if (user.role === Role.SITE_ADMIN && requiredRoles.includes(Role.TECHNICIAN)) return true;
    if (user.role === Role.AUDITOR && read && path === '/api/audit') return true;
    throw new ForbiddenException('Unzureichende Berechtigung');
  }
}
