import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { ROLES_KEY } from '../decorators/roles.decorator';

/**
 * Prueft rollenbasierte Berechtigungen (RBAC). Greift nur, wenn eine Route
 * mit @Roles(...) annotiert ist. ADMIN hat immer Zugriff.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }
    const { user } = context.switchToHttp().getRequest();
    if (!user) {
      throw new ForbiddenException('Keine Benutzerinformationen vorhanden');
    }
    if (user.role === Role.ADMIN || requiredRoles.includes(user.role)) {
      return true;
    }
    throw new ForbiddenException('Unzureichende Berechtigung');
  }
}
