import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { PatchPlanAction, PatchPlanStatus, Prisma, Role } from '@prisma/client';
import { assertPortAssignment } from '../common/port-status/port-assignment';
import { IsBoolean, IsDateString, IsEnum, IsInt, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.module';
import { Roles } from '../common/decorators/roles.decorator';
import { AuditAction } from '../common/decorators/audit-action.decorator';
import { AuditObject } from '../common/decorators/audit-object.decorator';
import { NoAudit } from '../common/decorators/no-audit.decorator';
import { CurrentUser, JwtUser } from '../common/decorators/current-user.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { PortStatusService } from '../common/port-status/port-status.service';

export class CreatePlanDto {
  @IsString() @MinLength(1) @MaxLength(100) title!: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
}
export class UpdatePlanDto {
  @IsOptional() @IsDateString() expectedUpdatedAt?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(100) title?: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
}
export class AddItemDto {
  @IsEnum(PatchPlanAction) action!: PatchPlanAction;
  @IsInt() switchPortId!: number;
  @IsOptional() @IsInt() patchPanelPortId?: number;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}
export class SetItemDoneDto {
  @IsOptional() @IsDateString() expectedUpdatedAt?: string;
  @IsBoolean() done!: boolean;
}
class ImplementPlanDto {
  @IsOptional() @IsDateString() expectedUpdatedAt?: string;
  @IsOptional() @IsString() @MaxLength(1000) openItemsReason?: string;
}

/** Ergebnis der Konfliktpruefung eines Plans (auch Antwort von POST :id/check). */
export interface PlanCheckResult {
  ok: boolean;
  conflicts: { itemId: number; message: string }[];
}

// Positionen mit allem, was der Techniker vor Ort braucht: Switch, aktuelle
// Belegung des Switch-Ports, Ziel-Patchfeld-Port samt Dose/Raum und dessen
// aktueller Gegenstelle. `doneBy`: wer die Position vor Ort abgehakt hat.
const itemInclude = {
  doneBy: { select: { id: true, name: true } },
  switchPort: {
    include: {
      switch: { select: { id: true, hostname: true } },
      device: { select: { id: true, name: true } },
      linkedFrom: { select: { id: true } },
      patchPanelPort: { select: { id: true, number: true, patchPanel: { select: { id: true, name: true } } } },
    },
  },
  patchPanelPort: {
    include: {
      patchPanel: { select: { id: true, name: true } },
      outlet: { include: { room: { select: { id: true, name: true } } } },
      switchPort: { select: { id: true, name: true, switch: { select: { id: true, hostname: true } } } },
    },
  },
};
const planInclude = {
  createdBy: { select: { id: true, name: true } },
  items: { include: itemInclude, orderBy: { id: 'asc' as const } },
};

@Injectable()
export class PatchPlansService {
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
    const updated = await this.prisma.patchPlan.updateMany({
      where: { id, tenantId: plan.tenantId, status: PatchPlanStatus.DRAFT, updatedAt: new Date(dto.expectedUpdatedAt ?? plan.updatedAt) },
      data: {
        title: dto.title?.trim() ?? undefined,
        description: dto.description !== undefined ? dto.description.trim() || null : undefined,
      },
    });
    if (!updated.count) throw new ConflictException('Der Patchplan wurde inzwischen geändert. Bitte neu laden und die Änderungen vergleichen.');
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

  /**
   * „Erledigt"-Häkchen einer Position setzen oder entfernen (Arbeitsliste vor Ort,
   * teamweit sichtbar). Nur bei genehmigten Plänen: im Entwurf sind die Positionen
   * noch änderbar, nach dem Umsetzen ist der Stand eingefroren.
   */
  async setItemDone(planId: number, itemId: number, done: boolean, userId?: number, expectedUpdatedAt?: string) {
    const tenantId = await this.ensureEnabled();
    const item = await this.prisma.patchPlanItem.findFirst({
      where: { id: itemId, planId, plan: { tenantId } },
      include: { plan: { select: { id: true, status: true } } },
    });
    if (!item) throw new NotFoundException('Position nicht gefunden');
    const notApproved = 'Positionen können nur in genehmigten Plänen abgehakt werden.';
    if (item.plan.status !== PatchPlanStatus.APPROVED) throw new BadRequestException(notApproved);
    // Bereits abgehakt (z. B. zeitgleich vom Kollegen): ersten Haken mit Name/Zeit behalten.
    if (done && item.doneAt) return this.findOne(planId);

    // Status in der Bedingung wiederholen, damit ein zeitgleiches „Zurück zu Entwurf"
    // kein Häkchen in einem Entwurf hinterlässt.
    const res = await this.prisma.patchPlanItem.updateMany({
      where: { id: itemId, planId, updatedAt: new Date(expectedUpdatedAt ?? item.updatedAt), plan: { tenantId, status: PatchPlanStatus.APPROVED } },
      data: done ? { doneAt: new Date(), doneById: userId ?? null } : { doneAt: null, doneById: null },
    });
    if (res.count === 0) throw new ConflictException('Die Position oder der Plan wurde inzwischen geändert. Bitte aktualisieren.');
    return this.findOne(planId);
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
    // Im Entwurf sind die Positionen wieder änderbar – die „erledigt"-Häkchen
    // verlieren damit ihre Grundlage und werden in derselben Transaktion gelöscht.
    await this.prisma.$transaction([
      this.prisma.patchPlan.update({
        where: { id },
        data: { status: PatchPlanStatus.DRAFT, approvedAt: null },
      }),
      this.prisma.patchPlanItem.updateMany({
        where: { planId: id },
        data: { doneAt: null, doneById: null },
      }),
    ]);
    return this.findOne(id);
  }

  /**
   * Prueft alle Positionen eines Plans gegen den Ist-Zustand, ohne etwas zu
   * schreiben. Die Positionen werden in Planreihenfolge simuliert, d.h. ein
   * DISCONNECT gibt Ports fuer nachfolgende CONNECTs frei.
   */
  private checkPlan(plan: Awaited<ReturnType<PatchPlansService['findOne']>>): PlanCheckResult {
    const conflicts: PlanCheckResult['conflicts'] = [];
    // Simulierter Zustand: Switch-Port -> Patchfeld-Port und Patchfeld-Port -> Switch-Port.
    const panelOfPort = new Map<number, number | null>();
    const portOfPanel = new Map<number, number | null>();
    const portLabel = (item: (typeof plan.items)[number]) =>
      `${item.switchPort.switch.hostname} ${item.switchPort.name}`;
    const panelLabel = (item: (typeof plan.items)[number]) =>
      item.patchPanelPort ? `${item.patchPanelPort.patchPanel.name} Port ${item.patchPanelPort.number}` : '?';

    for (const item of plan.items) {
      const sp = item.switchPort;
      if (!panelOfPort.has(sp.id)) panelOfPort.set(sp.id, sp.patchPanelPortId);
      if (item.patchPanelPort && !portOfPanel.has(item.patchPanelPort.id)) {
        portOfPanel.set(item.patchPanelPort.id, item.patchPanelPort.switchPort?.id ?? null);
      }
      // Auch die aktuelle Gegenstelle des Switch-Ports als bekannt eintragen.
      if (sp.patchPanelPort && !portOfPanel.has(sp.patchPanelPort.id)) portOfPanel.set(sp.patchPanelPort.id, sp.id);

      if (item.action === PatchPlanAction.DISCONNECT) {
        const cur = panelOfPort.get(sp.id) ?? null;
        if (cur != null) portOfPanel.set(cur, null);
        panelOfPort.set(sp.id, null);
        continue;
      }

      // CONNECT
      if (item.patchPanelPortId == null || !item.patchPanelPort) {
        conflicts.push({
          itemId: item.id,
          message: `${portLabel(item)}: Der Ziel-Patchfeld-Port wurde gelöscht oder ist nicht mehr hinterlegt.`,
        });
        continue;
      }
      const target = item.patchPanelPort.id;
      const curPanel = panelOfPort.get(sp.id) ?? null;
      if (curPanel != null && curPanel !== target) {
        const curLabel =
          sp.patchPanelPort && sp.patchPanelPort.id === curPanel
            ? `${sp.patchPanelPort.patchPanel.name} Port ${sp.patchPanelPort.number}`
            : `Patchfeld-Port #${curPanel}`;
        conflicts.push({
          itemId: item.id,
          message: `${portLabel(item)} ist bereits mit ${curLabel} verbunden (vorher trennen oder DISCONNECT-Position einplanen).`,
        });
        continue;
      }
      if (sp.device) {
        conflicts.push({
          itemId: item.id,
          message: `${portLabel(item)} hat ein direkt angeschlossenes Gerät („${sp.device.name}") – Patchkette nicht möglich.`,
        });
        continue;
      }
      if (sp.linkedPortId != null || sp.linkedFrom != null) {
        conflicts.push({
          itemId: item.id,
          message: `${portLabel(item)} ist direkt mit einem anderen Netzwerkknoten verbunden.`,
        });
        continue;
      }
      const occupant = portOfPanel.get(target) ?? null;
      if (occupant != null && occupant !== sp.id) {
        const occ = item.patchPanelPort.switchPort;
        const occLabel = occ && occ.id === occupant ? `${occ.switch.hostname} ${occ.name}` : `Switch-Port #${occupant}`;
        conflicts.push({
          itemId: item.id,
          message: `${panelLabel(item)} ist bereits mit ${occLabel} verbunden.`,
        });
        continue;
      }
      // Simulierten Zustand fortschreiben.
      panelOfPort.set(sp.id, target);
      portOfPanel.set(target, sp.id);
    }
    return { ok: conflicts.length === 0, conflicts };
  }

  /** Konfliktpruefung als Endpunkt („Plan prüfen"), rein lesend. */
  async check(id: number): Promise<PlanCheckResult> {
    const plan = await this.findOne(id);
    if (plan.status === PatchPlanStatus.IMPLEMENTED) {
      throw new BadRequestException('Der Plan ist bereits umgesetzt.');
    }
    return this.checkPlan(plan);
  }

  /** Setzt einen genehmigten Plan in der echten Verkabelung um (atomar). */
  async implement(id: number, userId?: number, dto: ImplementPlanDto = {}) {
    const plan = await this.findOne(id);
    if (plan.status !== PatchPlanStatus.APPROVED) {
      throw new BadRequestException('Nur genehmigte Pläne können umgesetzt werden.');
    }
    const result = this.checkPlan(plan);
    if (!result.ok) {
      throw new ConflictException({
        statusCode: HttpStatus.CONFLICT,
        error: 'Conflict',
        message: `Der Plan kann nicht umgesetzt werden: ${result.conflicts.length} Konflikt(e). Bitte den Plan prüfen.`,
        conflicts: result.conflicts,
      });
    }

    // Alle Änderungen in einer Transaktion; Audit + Statusableitung danach.
    const affected = new Set<number>();
    const auditRows: { portId: number; from: number | null; to: number | null }[] = [];
    await this.prisma.$transaction(async (tx) => {
      const current = await tx.patchPlan.findFirst({ where: { id, tenantId: this.tenant.requireTenantId() }, include: planInclude });
      if (!current || current.status !== PatchPlanStatus.APPROVED) throw new ConflictException('Der Plan wurde inzwischen geändert. Bitte aktualisieren.');
      if (dto.expectedUpdatedAt && current.updatedAt.toISOString() !== dto.expectedUpdatedAt) throw new ConflictException('Der Plan wurde inzwischen geändert. Bitte den Abschluss neu prüfen.');
      if (current.items.some(item => !item.doneAt) && !dto.openItemsReason?.trim()) throw new BadRequestException('Der Plan enthält offene Positionen. Bitte vor Ort abschließen oder die bewusste Umsetzung begründen.');
      const finalCheck = this.checkPlan(current);
      if (!finalCheck.ok) throw new ConflictException({ message: 'Die aktuelle Belegung verhindert die Umsetzung.', conflicts: finalCheck.conflicts });
      for (const item of current.items) {
        const before = await tx.port.findUnique({
          where: { id: item.switchPortId },
          select: { patchPanelPortId: true },
        });
        if (!before) throw new ConflictException(`Switch-Port der Position ${item.id} existiert nicht mehr.`);
        const to = item.action === PatchPlanAction.CONNECT ? item.patchPanelPortId : null;
        if (to != null) await assertPortAssignment(tx, item.switchPortId, current.tenantId, 'PATCH', before.patchPanelPortId);
        if (before.patchPanelPortId !== to) {
          await tx.port.update({ where: { id: item.switchPortId }, data: { patchPanelPortId: to } });
          auditRows.push({ portId: item.switchPortId, from: before.patchPanelPortId, to });
        }
        affected.add(item.switchPortId);
      }
      await tx.patchPlan.update({
        where: { id },
        data: { status: PatchPlanStatus.IMPLEMENTED, implementedAt: new Date(), completionNote: dto.openItemsReason?.trim() || null },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    for (const portId of affected) await this.portStatus.recompute(portId);
    for (const row of auditRows) {
      await this.audit.log({
        userId,
        objectType: 'Port',
        objectId: row.portId,
        action: 'UPDATE',
        oldValue: { patchPanelPortId: row.from },
        newValue: { patchPanelPortId: row.to, patchPlanId: id },
      });
    }
    return this.findOne(id);
  }
}

// Audit-Objekttyp festgeschrieben (entspricht dem bisher aus dem Klassennamen
// abgeleiteten Wert) – nicht umbenennen, sonst verwaist die Historie bestehender Pläne.
@AuditObject('PatchPlans')
@Controller('patchplans')
class PatchPlansController {
  constructor(private readonly svc: PatchPlansService) {}

  @Get() findAll() {
    return this.svc.findAll();
  }
  @Get(':id') findOne(@Param('id', ParseIntPipe) id: number) {
    return this.svc.findOne(id);
  }

  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Post()
  create(@Body() dto: CreatePlanDto, @CurrentUser() user: JwtUser) {
    return this.svc.create(dto, user.id);
  }

  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Patch(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdatePlanDto) {
    return this.svc.update(id, dto);
  }

  @Roles(Role.ADMIN)
  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.remove(id);
  }

  // Item hinzufügen/entfernen ändert den Plan (Rückgabe = Plan) → UPDATE, sonst
  // würde es als „CREATE"/„DELETE PatchPlans #PlanId" fehlinterpretiert.
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @AuditAction('UPDATE')
  @Post(':id/items')
  addItem(@Param('id', ParseIntPipe) id: number, @Body() dto: AddItemDto) {
    return this.svc.addItem(id, dto);
  }

  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @AuditAction('UPDATE')
  @Delete('items/:itemId')
  removeItem(@Param('itemId', ParseIntPipe) itemId: number) {
    return this.svc.removeItem(itemId);
  }

  // „Erledigt"-Häkchen der Arbeitsliste: bewusst NICHT im Audit – 24 Häkchen sollen
  // keine 24 Audit-Zeilen erzeugen; wer wann abgehakt hat, steht an der Position.
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @NoAudit()
  @Patch(':id/items/:itemId/done')
  setItemDone(
    @Param('id', ParseIntPipe) id: number,
    @Param('itemId', ParseIntPipe) itemId: number,
    @Body() dto: SetItemDoneDto,
    @CurrentUser() user: JwtUser,
  ) {
    return this.svc.setItemDone(id, itemId, dto.done, user.id, dto.expectedUpdatedAt);
  }

  // Statuswechsel = UPDATE des Plans (nicht CREATE).
  @Roles(Role.ADMIN)
  @AuditAction('UPDATE')
  @Post(':id/approve')
  approve(@Param('id', ParseIntPipe) id: number) {
    return this.svc.approve(id);
  }

  @Roles(Role.ADMIN)
  @AuditAction('UPDATE')
  @Post(':id/reopen')
  reopen(@Param('id', ParseIntPipe) id: number) {
    return this.svc.reopen(id);
  }

  // Konfliktpruefung ohne Schreibvorgang – nicht ins Audit.
  @NoAudit()
  @HttpCode(HttpStatus.OK)
  @Post(':id/check')
  check(@Param('id', ParseIntPipe) id: number) {
    return this.svc.check(id);
  }

  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @AuditAction('UPDATE')
  @Post(':id/implement')
  implement(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser, @Body() dto: ImplementPlanDto) {
    return this.svc.implement(id, user.id, dto);
  }
}

@Module({
  controllers: [PatchPlansController],
  providers: [PatchPlansService],
  exports: [PatchPlansService],
})
export class PatchPlansModule {}
