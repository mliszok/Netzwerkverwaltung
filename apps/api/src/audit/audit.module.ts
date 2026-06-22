import {
  Controller,
  Get,
  Global,
  Injectable,
  Module,
  Query,
} from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { Roles } from '../common/decorators/roles.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';

@Injectable()
export class AuditService {
  constructor(
    private prisma: PrismaService,
    private tenant: TenantContext,
  ) {}

  /**
   * Schreibt einen Audit-Eintrag (Historie aller Änderungen). Der Mandant wird
   * automatisch aus dem aktuellen TenantContext übernommen (null bei
   * mandantenübergreifenden Aktionen wie der Benutzerverwaltung).
   */
  log(params: {
    userId?: number;
    objectType: string;
    objectId: string | number;
    action: 'CREATE' | 'UPDATE' | 'DELETE';
    oldValue?: unknown;
    newValue?: unknown;
  }) {
    return this.prisma.auditLog.create({
      data: {
        userId: params.userId,
        tenantId: this.tenant.tenantId ?? undefined,
        objectType: params.objectType,
        objectId: String(params.objectId),
        action: params.action,
        oldValue: (params.oldValue ?? undefined) as Prisma.InputJsonValue,
        newValue: (params.newValue ?? undefined) as Prisma.InputJsonValue,
      },
    });
  }

  findAll(filter: { objectType?: string; objectId?: string; take?: number }) {
    // Mandantentrennung: ist ein Mandant aktiv, nur dessen Historie zeigen.
    // Ohne aktive Auswahl (Admin) bleibt die mandantenübergreifende Sicht.
    const tenantId = this.tenant.tenantId;
    return this.prisma.auditLog.findMany({
      where: {
        objectType: filter.objectType,
        objectId: filter.objectId,
        ...(tenantId != null ? { tenantId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: filter.take ?? 100,
      include: { user: { select: { id: true, name: true, email: true } } },
    });
  }
}

@Controller('audit')
class AuditController {
  constructor(private readonly svc: AuditService) {}

  // Auditlog enthält personenbezogene Daten (Akteur, Änderungs-Payloads) –
  // nur Admins dürfen es einsehen (DSGVO B1).
  @Roles(Role.ADMIN)
  @Get()
  findAll(
    @Query('objectType') objectType?: string,
    @Query('objectId') objectId?: string,
    @Query('take') take?: string,
  ) {
    return this.svc.findAll({ objectType, objectId, take: take ? Number(take) : undefined });
  }
}

@Global()
@Module({
  controllers: [AuditController],
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
