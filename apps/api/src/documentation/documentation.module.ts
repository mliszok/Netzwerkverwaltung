import {
  BadRequestException,
  Body,
  Controller,
  ConflictException,
  Delete,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Put,
} from '@nestjs/common';
import { IsDateString, IsIn, IsObject, IsOptional, IsString, MaxLength } from 'class-validator';
import { createHash } from 'crypto';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { CurrentUser, JwtUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { AuditObject } from '../common/decorators/audit-object.decorator';
import { buildCabinetReport, cabinetSwitchSelect, type CabinetReport } from '../export/cabinet-report';
class CheckDto {
  @IsOptional() @IsString() @MaxLength(262144) note?: string;
  @IsString() @MaxLength(64) fingerprint!: string;
}
class DraftDto {
  @IsString() @MaxLength(64) fingerprint!: string;
  @IsObject() state!: Record<string, unknown>;
  @IsOptional() @IsDateString() expectedUpdatedAt?: string;
}
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function locationOf(room: { name: string; floor: { name: string; building: { name: string; site: { name: string } } } } | null | undefined) {
  return room ? [room.floor.building.site.name, room.floor.building.name, room.floor.name, room.name].join(' / ') : 'Ohne Standortzuordnung';
}
// Fachliche Daten statt technischer IDs und Änderungszeitpunkte vergleichen.
function semantic(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(semantic);
  if (!value || typeof value !== 'object' || value instanceof Date) return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'id' && (!key.endsWith('Id') || key === 'vlanId') && !['createdAt', 'updatedAt'].includes(key)).sort(([a], [b]) => a.localeCompare(b)).map(([key, v]) => [key, semantic(v)]));
}
const rackEnd = { select: { name: true, room: { select: { name: true, floor: { select: { name: true, building: { select: { name: true, site: { select: { name: true } } } } } } } } } } as const;
const switchEnd = { select: { name: true, mode: true, taggedVlans: { select: { vlan: { select: { vlanId: true } } }, orderBy: { vlanId: 'asc' as const } }, vlan: { select: { vlanId: true } }, switch: { select: { hostname: true, rack: rackEnd } } } } as const;
const panelEnd = { number: true, patchPanel: { select: { name: true, rack: rackEnd } }, switchPort: switchEnd } as const;
export class DocumentationKindDto {
  @IsIn(['rack', 'switch', 'room']) kind!: string;
}
@Injectable()
export class DocumentationService {
  constructor(
    private prisma: PrismaService,
    private tenant: TenantContext,
  ) {}
  async snapshot(kind: string, id: number, db: Prisma.TransactionClient | PrismaService = this.prisma) {
    const tenantId = this.tenant.requireTenantId();
    let name: string;
    let location: string;
    let overview: string[] = [];
    let reports: CabinetReport[] = [];
    let data: unknown;
    let items: { key: string; fingerprint: string }[] = [];
    if (kind === 'switch') {
      const sw = await db.switch.findFirst({ where: { id, tenantId }, select: cabinetSwitchSelect });
      if (!sw) throw new NotFoundException('Switch nicht gefunden');
      reports = [buildCabinetReport(sw)];
      name = sw.hostname;
      location = locationOf(sw.rack?.room);
    } else if (kind === 'rack') {
      const rack = await db.rack.findFirst({
        where: { id, tenantId },
        include: {
          switches: { orderBy: { hostname: 'asc' }, select: cabinetSwitchSelect },
          patchPanels: { orderBy: { id: 'asc' } },
          rackDevices: { orderBy: { id: 'asc' } },
          deviceMounts: { where: { deviceId: { not: null } }, include: { device: true, type: true } },
          room: { include: { floor: { include: { building: { include: { site: true } } } } } },
        },
      });
      if (!rack) throw new NotFoundException('Schrank nicht gefunden');
      name = rack.name;
      location = locationOf(rack.room);
      reports = rack.switches.map((sw) => buildCabinetReport(sw));
      overview = [
        'Standort: ' +
          [rack.room?.floor.building.site.name, rack.room?.floor.building.name, rack.room?.floor.name, rack.room?.name]
            .filter(Boolean)
            .join(' / '),
        'Schrank: ' + rack.heightUnits + ' HE',
        ...[
          ...rack.switches.map((s) => ({ name: s.hostname, kind: 'Netzwerkknoten', rackPosition: s.rackPosition, rackUnits: s.rackUnits })),
          ...rack.patchPanels.map(p => ({ ...p, kind: 'Patchfeld' })),
          ...rack.rackDevices.map(d => ({ ...d, kind: 'Rack-Gerät' })),
          ...(rack.deviceMounts ?? []).filter(m => m.device).map(m => ({ name: m.device!.name, kind: m.type.name, rackPosition: m.rackPosition, rackUnits: m.rackUnits })),
        ]
          .sort((a, b) => (b.rackPosition ?? -1) - (a.rackPosition ?? -1))
          .map(
            (item) => 'HE ' + (item.rackPosition ?? 'nicht montiert') + ' | ' + item.rackUnits + ' HE | ' + item.kind + ' | ' + item.name,
          ),
      ];
    } else if (kind === 'room') {
      const room = await db.room.findFirst({
        where: { id, tenantId },
        include: {
          floor: { include: { building: { include: { site: true } } } },
          outlets: {
            orderBy: { id: 'asc' },
            include: { patchPanelPort: { select: { ...panelEnd, linkedPanelPort: { select: panelEnd }, linkedFromPanelPort: { select: panelEnd } } } },
          },
          devices: { orderBy: { id: 'asc' }, include: { port: switchEnd, outlet: { select: { label: true } } } },
        },
      });
      if (!room) throw new NotFoundException('Raum nicht gefunden');
      name = room.name;
      location = locationOf(room);
      data = semantic(room);
      items = [...room.outlets.map(o => ({ key: 'outlet:' + o.id, fingerprint: hash(semantic(o)) })), ...room.devices.map(d => ({ key: 'device:' + d.id, fingerprint: hash(semantic(d)) }))];
    } else throw new BadRequestException('Ungültiger Dokumentationstyp');
    const stable = { name, overview, reports: reports.map(({ createdAt: _date, ...report }) => report), data };
    const fingerprint = createHash('sha256').update(JSON.stringify(stable)).digest('hex');
    return { name, location, overview, reports, fingerprint, items };
  }
  async status(kind: string, id: number) {
    const snapshot = await this.snapshot(kind, id);
    const tenantId = this.tenant.requireTenantId();
    const record = await this.prisma.documentationRecord.findUnique({
      where: { tenantId_kind_objectId: { tenantId, kind, objectId: id } },
      include: { checkedBy: { select: { name: true } } },
    });
    return {
      ...record,
      name: snapshot.name,
      location: snapshot.location,
      items: snapshot.items,
      fingerprint: snapshot.fingerprint,
      changedSinceCheck: !!record?.checkedFingerprint && record.checkedFingerprint !== snapshot.fingerprint,
      changedSinceExport: !!record?.exportedFingerprint && record.exportedFingerprint !== snapshot.fingerprint,
    };
  }
  async check(kind: string, id: number, dto: CheckDto, userId: number) {
    return this.prisma.$transaction(async tx => {
    const current = await this.snapshot(kind, id, tx);
    if (current.fingerprint !== dto.fingerprint)
      throw new ConflictException(
        'Die Dokumentation wurde während der Prüfung geändert. Bitte neu laden und erneut prüfen.',
      );
    const tenantId = this.tenant.requireTenantId();
    const key = { tenantId, kind, objectId: id };
    const data = {
      checkedAt: new Date(),
      checkedById: userId,
      checkedFingerprint: current.fingerprint,
      note: dto.note?.trim() || null,
    };
    const record = await tx.documentationRecord.upsert({
      where: { tenantId_kind_objectId: key },
      create: { ...key, ...data },
      update: data,
    });
    const user = await tx.user.findUnique({ where: { id: userId }, select: { name: true } });
    await tx.documentationEvent.create({ data: { ...key, objectName: current.name, checkedAt: data.checkedAt, checkedByName: user?.name, fingerprint: current.fingerprint, note: data.note } });
    if (kind === 'room') await tx.walkthroughDraft.deleteMany({ where: { tenantId, roomId: id } });
    return record;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async history(kind: string, id: number) {
    if (!['room', 'rack', 'switch'].includes(kind)) throw new BadRequestException('Ungültiger Dokumentationstyp');
    return this.prisma.documentationEvent.findMany({ where: { tenantId: this.tenant.requireTenantId(), kind, objectId: id }, orderBy: { id: 'desc' }, take: 100 });
  }
  async worklist() {
    const tenantId = this.tenant.requireTenantId();
    const [rooms, racks, switches] = await Promise.all([this.prisma.room.findMany({ where: { tenantId }, select: { id: true } }), this.prisma.rack.findMany({ where: { tenantId }, select: { id: true } }), this.prisma.switch.findMany({ where: { tenantId }, select: { id: true } })]);
    const result = [];
    for (const [kind, objects] of [['room', rooms], ['rack', racks], ['switch', switches]] as const) {
      for (const object of objects) {
        try {
          const status = await this.status(kind, object.id);
          result.push({ ...status, kind, objectId: object.id, path: `/${kind === 'room' ? 'rooms' : kind === 'rack' ? 'racks' : 'switches'}/${object.id}`, state: !status.checkedAt ? 'UNCHECKED' : status.changedSinceCheck ? 'CHANGED' : 'CHECKED' });
        } catch (error) { if (!(error instanceof NotFoundException)) throw error; }
      }
    }
    return result;
  }
  async draft(id: number) {
    await this.snapshot('room', id);
    return this.prisma.walkthroughDraft.findUnique({ where: { tenantId_roomId: { tenantId: this.tenant.requireTenantId(), roomId: id } } });
  }
  async saveDraft(id: number, dto: DraftDto) {
    await this.snapshot('room', id);
    if (Buffer.byteLength(JSON.stringify(dto.state)) > 256 * 1024) throw new BadRequestException('Der Zwischenstand ist zu groß.');
    const key = { tenantId: this.tenant.requireTenantId(), roomId: id };
    return this.prisma.$transaction(async tx => {
      const existing = await tx.walkthroughDraft.findUnique({ where: { tenantId_roomId: key } });
      if (existing && (!dto.expectedUpdatedAt || existing.updatedAt.toISOString() !== dto.expectedUpdatedAt)) throw new ConflictException('Eine andere Person hat die Begehung geändert. Zwischenstand neu laden.');
      const data = { fingerprint: dto.fingerprint, state: dto.state as Prisma.InputJsonObject };
      return tx.walkthroughDraft.upsert({ where: { tenantId_roomId: key }, create: { ...key, ...data }, update: data });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async deleteDraft(id: number) { await this.snapshot('room', id); return this.prisma.walkthroughDraft.deleteMany({ where: { tenantId: this.tenant.requireTenantId(), roomId: id } }); }
  async exported(kind: string, id: number, fingerprint: string) {
    const tenantId = this.tenant.requireTenantId();
    const key = { tenantId, kind, objectId: id };
    const data = { exportedAt: new Date(), exportedFingerprint: fingerprint };
    return this.prisma.documentationRecord.upsert({
      where: { tenantId_kind_objectId: key },
      create: { ...key, ...data },
      update: data,
    });
  }
}
@AuditObject('Documentation')
@Controller('documentation')
class DocumentationController {
  constructor(private service: DocumentationService) {}
  @Get() worklist() { return this.service.worklist(); }
  @Get('room/:id/draft') draft(@Param('id', ParseIntPipe) id: number) { return this.service.draft(id); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Put('room/:id/draft') saveDraft(@Param('id', ParseIntPipe) id: number, @Body() dto: DraftDto) { return this.service.saveDraft(id, dto); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Delete('room/:id/draft') deleteDraft(@Param('id', ParseIntPipe) id: number) { return this.service.deleteDraft(id); }
  @Get(':kind/:id/history') history(@Param('kind') kind: string, @Param('id', ParseIntPipe) id: number) { return this.service.history(kind, id); }
  @Get(':kind/:id') status(@Param('kind') kind: string, @Param('id', ParseIntPipe) id: number) {
    return this.service.status(kind, id);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post(':kind/:id/check') check(
    @Param('kind') kind: string,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CheckDto,
    @CurrentUser() user: JwtUser,
  ) {
    return this.service.check(kind, id, dto, user.id);
  }
}
@Module({ controllers: [DocumentationController], providers: [DocumentationService], exports: [DocumentationService] })
export class DocumentationModule {}
