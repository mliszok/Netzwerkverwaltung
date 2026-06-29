import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { PatchPlanAction, PatchPlanStatus, Role } from '@prisma/client';
import { IsEnum, IsInt, IsOptional, IsString, MinLength } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.module';
import { Roles } from '../common/decorators/roles.decorator';
import { AuditAction } from '../common/decorators/audit-action.decorator';
import { CurrentUser, JwtUser } from '../common/decorators/current-user.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { PortStatusService } from '../common/port-status/port-status.service';

class CreatePlanDto {
  @IsString() @MinLength(1) title: string;
  @IsOptional() @IsString() description?: string;
}
class UpdatePlanDto {
  @IsOptional() @IsString() @MinLength(1) title?: string;
  @IsOptional() @IsString() description?: string;
}
class AddItemDto {
  @IsEnum(PatchPlanAction) action: PatchPlanAction;
  @IsInt() switchPortId: number;
  @IsOptional() @IsInt() patchPanelPortId?: number;
  @IsOptional() @IsString() note?: string;
}

const itemInclude = {
  switchPort: { include: { switch: { select: { id: true, hostname: true } } } },
  patchPanelPort: { include: { patchPanel: { select: { id: true, name: true } } } },
};
const planInclude = {
  createdBy: { select: { id: true, name: true } },
  items: { include: itemInclude, orderBy: { id: 'asc' as const } },
};

@Injectable()
class PatchPlansService {
  constructor(
    private prisma: PrismaService,
    private tenant: TenantContext,
    private audit: AuditService,
    private portStatus: PortStatusService,
  ) {}

  /** Stellt sicher, dass die Patchplanung für den aktiven Mandanten aktiviert ist. */
  private async ensureEnabled(): Promise<number> {
    const tenantId = this.tenant.requireTenantId();
    const t = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { patchPlanningEnabled: true },
    });
    if (!t?.patchPlanningEnabled) {
      throw new ForbiddenException('Die Patchplanung ist für diesen Mandanten nicht aktiviert.');
    }
    return tenantId;
  }

  async findAll() {
    const tenantId = await this.ensureEnabled();
    return this.prisma.patchPlan.findMany({
      where: { tenantId },
      orderBy: { updatedAt: 'desc' },
      include: { createdBy: { select: { id: true, name: true } }, _count: { select: { items: true } } },
    });
  }

  async findOne(id: number) {
    const tenantId = await this.ensureEnabled();
    const plan = await this.prisma.patchPlan.findFirst({
      where: { id, tenantId },
      include: planInclude,
    });
    if (!plan) throw new NotFoundException('Patchplan nicht gefunden');
    return plan;
  }

  async create(dto: CreatePlanDto, userId?: number) {
    const tenantId = await this.ensureEnabled();
    const plan = await this.prisma.patchPlan.create({
      data: {
        title: dto.title.trim(),
        description: dto.description?.trim() || null,
        tenantId,
        createdById: userId ?? null,
      },
    });
    return this.findOne(plan.id);
  }

  async update(id: number, dto: UpdatePlanDto) {
    const plan = await this.findOne(id);
    if (plan.status !== PatchPlanStatus.DRAFT) {
      throw new BadRequestException('Nur Entwürfe können bearbeitet werden.');
    }
    await this.prisma.patchPlan.update({
      where: { id },
      data: {
        title: dto.title?.trim() ?? undefined,
        description: dto.description !== undefined ? dto.description.trim() || null : undefined,
      },
    });
    return this.findOne(id);
  }

  async remove(id: number) {
    await this.findOne(id);
    await this.prisma.patchPlan.delete({ where: { id } });
    return { success: true };
  }

  async addItem(id: number, dto: AddItemDto) {
    const tenantId = await this.ensureEnabled();
    const plan = await this.findOne(id);
    if (plan.status !== PatchPlanStatus.DRAFT) {
      throw new BadRequestException('Positionen können nur im Entwurf geändert werden.');
    }
    // Switch-Port muss zum Mandanten gehören.
    const sp = await this.prisma.port.findFirst({
      where: { id: dto.switchPortId, switch: { tenantId } },
    });
    if (!sp) throw new NotFoundException('Switch-Port nicht gefunden');

    let patchPanelPortId: number | null = null;
    if (dto.action === PatchPlanAction.CONNECT) {
      if (dto.patchPanelPortId == null) {
        throw new BadRequestException('Für eine Verbindung muss ein Patchfeld-Port angegeben werden.');
      }
      const pp = await this.prisma.patchPanelPort.findFirst({
        where: { id: dto.patchPanelPortId, patchPanel: { tenantId } },
      });
      if (!pp) throw new NotFoundException('Patchfeld-Port nicht gefunden');
      patchPanelPortId = pp.id;
    }

    await this.prisma.patchPlanItem.create({
      data: {
        planId: id,
        action: dto.action,
        switchPortId: dto.switchPortId,
        patchPanelPortId,
        note: dto.note?.trim() || null,
      },
    });
    return this.findOne(id);
  }

  async removeItem(itemId: number) {
    const tenantId = await this.ensureEnabled();
    const item = await this.prisma.patchPlanItem.findFirst({
      where: { id: itemId, plan: { tenantId } },
      include: { plan: { select: { id: true, status: true } } },
    });
    if (!item) throw new NotFoundException('Position nicht gefunden');
    if (item.plan.status !== PatchPlanStatus.DRAFT) {
      throw new BadRequestException('Positionen können nur im Entwurf geändert werden.');
    }
    await this.prisma.patchPlanItem.delete({ where: { id: itemId } });
    return this.findOne(item.plan.id);
  }

  async approve(id: number) {
    const plan = await this.findOne(id);
    if (plan.status !== PatchPlanStatus.DRAFT) {
      throw new BadRequestException('Nur Entwürfe können genehmigt werden.');
    }
    if (plan.items.length === 0) {
      throw new BadRequestException('Ein leerer Plan kann nicht genehmigt werden.');
    }
    await this.prisma.patchPlan.update({
      where: { id },
      data: { status: PatchPlanStatus.APPROVED, approvedAt: new Date() },
    });
    return this.findOne(id);
  }

  /** Genehmigten Plan zurück in den Entwurf holen (verwerfen der Genehmigung). */
  async reopen(id: number) {
    const plan = await this.findOne(id);
    if (plan.status !== PatchPlanStatus.APPROVED) {
      throw new BadRequestException('Nur genehmigte Pläne können zurückgesetzt werden.');
    }
    await this.prisma.patchPlan.update({
      where: { id },
      data: { status: PatchPlanStatus.DRAFT, approvedAt: null },
    });
    return this.findOne(id);
  }

  /** Setzt einen genehmigten Plan in der echten Verkabelung um. */
  async implement(id: number, userId?: number) {
    const plan = await this.findOne(id);
    if (plan.status !== PatchPlanStatus.APPROVED) {
      throw new BadRequestException('Nur genehmigte Pläne können umgesetzt werden.');
    }

    // Betroffene Switch-Ports für die anschließende Statusableitung sammeln.
    const affected = new Set<number>();

    for (const item of plan.items) {
      if (item.action === PatchPlanAction.CONNECT) {
        if (item.patchPanelPortId == null) {
          throw new BadRequestException(`Position ${item.id}: kein Patchfeld-Port hinterlegt.`);
        }
        // Belegungskonflikt: Patchfeld-Port hängt bereits an einem anderen Switch-Port.
        const occupant = await this.prisma.port.findUnique({ where: { patchPanelPortId: item.patchPanelPortId } });
        if (occupant && occupant.id !== item.switchPortId) {
          throw new BadRequestException(
            `Patchfeld-Port ist bereits mit Switch-Port ${occupant.name} verbunden.`,
          );
        }
        const before = await this.prisma.port.findUnique({ where: { id: item.switchPortId } });
        await this.prisma.port.update({
          where: { id: item.switchPortId },
          data: { patchPanelPortId: item.patchPanelPortId },
        });
        affected.add(item.switchPortId);
        await this.audit.log({
          userId, objectType: 'Port', objectId: item.switchPortId, action: 'UPDATE',
          oldValue: { patchPanelPortId: before?.patchPanelPortId ?? null },
          newValue: { patchPanelPortId: item.patchPanelPortId },
        });
      } else {
        // DISCONNECT
        const before = await this.prisma.port.findUnique({ where: { id: item.switchPortId } });
        if (before?.patchPanelPortId != null) {
          await this.prisma.port.update({ where: { id: item.switchPortId }, data: { patchPanelPortId: null } });
          await this.audit.log({
            userId, objectType: 'Port', objectId: item.switchPortId, action: 'UPDATE',
            oldValue: { patchPanelPortId: before.patchPanelPortId },
            newValue: { patchPanelPortId: null },
          });
        }
        affected.add(item.switchPortId);
      }
    }

    for (const portId of affected) await this.portStatus.recompute(portId);

    await this.prisma.patchPlan.update({
      where: { id },
      data: { status: PatchPlanStatus.IMPLEMENTED, implementedAt: new Date() },
    });
    return this.findOne(id);
  }
}

@Controller('patchplans')
class PatchPlansController {
  constructor(private readonly svc: PatchPlansService) {}

  @Get() findAll() { return this.svc.findAll(); }
  @Get(':id') findOne(@Param('id', ParseIntPipe) id: number) { return this.svc.findOne(id); }

  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post()
  create(@Body() dto: CreatePlanDto, @CurrentUser() user: JwtUser) { return this.svc.create(dto, user.id); }

  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdatePlanDto) { return this.svc.update(id, dto); }

  @Roles(Role.ADMIN) @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number) { return this.svc.remove(id); }

  // Item hinzufügen/entfernen ändert den Plan (Rückgabe = Plan) → UPDATE, sonst
  // würde es als „CREATE"/„DELETE PatchPlans #PlanId" fehlinterpretiert.
  @Roles(Role.ADMIN, Role.TECHNICIAN) @AuditAction('UPDATE') @Post(':id/items')
  addItem(@Param('id', ParseIntPipe) id: number, @Body() dto: AddItemDto) { return this.svc.addItem(id, dto); }

  @Roles(Role.ADMIN, Role.TECHNICIAN) @AuditAction('UPDATE') @Delete('items/:itemId')
  removeItem(@Param('itemId', ParseIntPipe) itemId: number) { return this.svc.removeItem(itemId); }

  // Statuswechsel = UPDATE des Plans (nicht CREATE).
  @Roles(Role.ADMIN) @AuditAction('UPDATE') @Post(':id/approve')
  approve(@Param('id', ParseIntPipe) id: number) { return this.svc.approve(id); }

  @Roles(Role.ADMIN) @AuditAction('UPDATE') @Post(':id/reopen')
  reopen(@Param('id', ParseIntPipe) id: number) { return this.svc.reopen(id); }

  @Roles(Role.ADMIN, Role.TECHNICIAN) @AuditAction('UPDATE') @Post(':id/implement')
  implement(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser) { return this.svc.implement(id, user.id); }
}

@Module({
  controllers: [PatchPlansController],
  providers: [PatchPlansService],
})
export class PatchPlansModule {}
