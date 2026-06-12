import {
  Controller,
  Get,
  Global,
  Injectable,
  Module,
  Query,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AuditService {
  constructor(private prisma: PrismaService) {}

  /** Schreibt einen Audit-Eintrag (Historie aller Aenderungen). */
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
        objectType: params.objectType,
        objectId: String(params.objectId),
        action: params.action,
        oldValue: (params.oldValue ?? undefined) as Prisma.InputJsonValue,
        newValue: (params.newValue ?? undefined) as Prisma.InputJsonValue,
      },
    });
  }

  findAll(filter: { objectType?: string; objectId?: string; take?: number }) {
    return this.prisma.auditLog.findMany({
      where: {
        objectType: filter.objectType,
        objectId: filter.objectId,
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
