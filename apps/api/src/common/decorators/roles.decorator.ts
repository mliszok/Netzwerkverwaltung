import { SetMetadata } from '@nestjs/common';
import { Role } from '@prisma/client';

export const ROLES_KEY = 'roles';

/** Legt fest, welche Rollen eine Route aufrufen duerfen. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
