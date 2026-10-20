import { CallHandler, ConflictException, ExecutionContext, HttpException, Injectable, NestInterceptor } from '@nestjs/common';
import type { Request } from 'express';
import { from, lastValueFrom, type Observable } from 'rxjs';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { databaseContext } from '../prisma/database-context';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { changeHash, requestPayload, requiresApproval } from './change-policy';

@Injectable()
export class ChangeApprovalInterceptor implements NestInterceptor {
  constructor(private prisma: PrismaService, private tenant: TenantContext) {}
  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const request = context.switchToHttp().getRequest<Request>();
    if (!this.tenant.tenantId || !requiresApproval(request.method, request.originalUrl, request.body)) return next.handle();
    const tenantId = this.tenant.requireTenantId();
    const settings = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { changeApprovalEnabled: true } });
    if (!settings.changeApprovalEnabled) return next.handle();
    const changeId = request.get('X-Change-Request-Id');
    if (!changeId) throw new HttpException({ code: 'APPROVAL_REQUIRED', method: request.method, path: request.originalUrl, message: 'Diese Änderung benötigt eine Freigabe. Bitte einen Änderungsantrag erstellen.' }, 428);
    return from(this.prisma.$transaction(async transaction => {
      await transaction.$queryRaw`SELECT pg_advisory_xact_lock(71642, ${tenantId}::integer)::text`;
      const tenant = await transaction.tenant.findUniqueOrThrow({ where: { id: tenantId } });
      const change = await transaction.changeRequest.findFirst({ where: { id: changeId, tenantId } });
      if (!tenant.changeApprovalEnabled || !change || change.status !== 'APPROVED' || change.revision !== tenant.documentationRevision || change.createdAt.getTime() < Date.now() - 7 * 86400000) throw new ConflictException('Freigabe fehlt, ist abgelaufen, wurde bereits verwendet oder ist durch zwischenzeitliche Änderungen veraltet.');
      this.tenant.set({ approvedChangeCreatorId: change.createdById });
      const parentValidate = databaseContext.getStore()?.validate;
      let validation: Promise<void> | undefined;
      const validate = () => validation ??= (async () => {
        await parentValidate?.();
        if (change.requestHash !== changeHash(request.method, request.originalUrl, requestPayload(request))) throw new ConflictException('Die Änderung entspricht nicht dem genehmigten Antrag.');
      })();
      return databaseContext.run({ transaction, validate }, async () => {
        const result = await lastValueFrom(next.handle());
        await validate();
        await transaction.changeRequest.update({ where: { id: change.id }, data: { status: 'APPLIED', executedAt: new Date(), payloadEnc: '' } });
        await transaction.tenant.update({ where: { id: tenantId }, data: { documentationRevision: { increment: 1 } } });
        await transaction.auditLog.create({ data: { tenantId, userId: this.tenant.userId, objectType: 'ChangeRequests', objectId: change.id, action: 'UPDATE', newValue: { status: 'APPLIED', method: change.method, path: change.path } } });
        return result;
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 120000 }));
  }
}
