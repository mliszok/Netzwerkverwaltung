import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { portConnectionInclude, withPortConnection } from '../common/port-status/connection-status';
import { Roles } from '../common/decorators/roles.decorator';
import { AuditObject } from '../common/decorators/audit-object.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';

const NAME_MAX = 100;
const DESC_MAX = 1000;
/** Obergrenze für Massenänderungen je Aufruf. */
const BULK_MAX = 500;
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const HEX_MSG = { message: 'Farbe muss ein Hex-Wert mit 6 Stellen sein (z.B. #1976d2).' };

class CreateVlanDto {
  @IsInt() @Min(1) @Max(4094) vlanId!: number;
  @IsString() @MaxLength(NAME_MAX) name!: string;
  @IsOptional() @IsString() @Matches(HEX_COLOR, HEX_MSG) color?: string;
  @IsOptional() @IsString() @MaxLength(DESC_MAX) description?: string | null;
}
class UpdateVlanDto {
  @IsOptional() @IsInt() @Min(1) @Max(4094) vlanId?: number;
  @IsOptional() @IsString() @MaxLength(NAME_MAX) name?: string;
  @IsOptional() @IsString() @Matches(HEX_COLOR, HEX_MSG) color?: string;
  @IsOptional() @IsString() @MaxLength(DESC_MAX) description?: string | null;
}
/** Felder, die per Massenänderung auf mehrere VLANs gesetzt werden können. */
class BulkVlanDataDto {
  @IsOptional() @IsString() @Matches(HEX_COLOR, HEX_MSG) color?: string;
  @IsOptional() @IsString() @MaxLength(DESC_MAX) description?: string | null;
}
class BulkUpdateVlansDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(BULK_MAX) @IsInt({ each: true }) ids!: number[];
  @ValidateNested() @Type(() => BulkVlanDataDto) data!: BulkVlanDataDto;
}

@Injectable()
export class VlansService {
  constructor(
    private prisma: PrismaService,
    private tenant: TenantContext,
  ) {}

  private get tid() {
    return this.tenant.requireTenantId();
  }

  /**
   * Sprechende Dublettenprüfung für die VLAN-ID je Mandant (DB-Unique
   * `(tenantId, vlanId)` greift zusätzlich und wird global als 409 gemappt).
   */
  private async assertUniqueVlanId(vlanId: number, exceptId?: number) {
    const dupe = await this.prisma.vlan.findFirst({
      where: { tenantId: this.tid, vlanId, ...(exceptId ? { id: { not: exceptId } } : {}) },
      select: { name: true },
    });
    if (dupe) throw new ConflictException(`VLAN-ID ${vlanId} existiert bereits („${dupe.name}").`);
  }

  findAll() {
    return this.prisma.vlan.findMany({
      where: { tenantId: this.tid },
      orderBy: { vlanId: 'asc' },
      // ports = untagged-Verwendung, taggedPorts = getaggte Verwendung.
      include: { _count: { select: { ports: true, taggedPorts: true } } },
    });
  }

  async findOne(id: number) {
    const vlan = await this.prisma.vlan.findFirst({
      where: { id, tenantId: this.tid },
      include: {
        ports: { include: { switch: { select: { id: true, hostname: true } } }, orderBy: { id: 'asc' } },
      },
    });
    if (!vlan) throw new NotFoundException('VLAN nicht gefunden');
    return vlan;
  }

  /**
   * Reichhaltige Detailansicht (P3 „VLAN-Detailseiten"): betroffene Access-Ports
   * (inkl. Switch + angeschlossenem Gerät), getaggte Ports und zugeordnete
   * Subnetze. Rein lesend; nutzt vorhandene Relationen.
   */
  async detail(id: number) {
    const vlan = await this.prisma.vlan.findFirst({
      where: { id, tenantId: this.tid },
      include: {
        ports: {
          include: {
            ...portConnectionInclude,
            switch: { select: { id: true, hostname: true } },
            device: { select: { id: true, name: true, type: true, ipAddress: true, equipmentProfile: { select: { type: { select: { name: true } } } } } },
          },
          orderBy: [{ switchId: 'asc' }, { name: 'asc' }],
        },
        taggedPorts: {
          include: { port: { include: { ...portConnectionInclude, switch: { select: { id: true, hostname: true } } } } },
        },
        subnets: { orderBy: { cidr: 'asc' } },
      },
    });
    if (!vlan) throw new NotFoundException('VLAN nicht gefunden');
    return { ...vlan, ports: vlan.ports.map(withPortConnection), taggedPorts: vlan.taggedPorts.map(tag => ({ ...tag, port: withPortConnection(tag.port) })) };
  }

  async create(dto: CreateVlanDto) {
    await this.assertUniqueVlanId(dto.vlanId);
    return this.prisma.vlan.create({ data: { ...dto, tenantId: this.tid } });
  }

  async update(id: number, dto: UpdateVlanDto) {
    await this.findOne(id); // stellt Mandanten-Zugehörigkeit sicher
    if (dto.vlanId !== undefined) await this.assertUniqueVlanId(dto.vlanId, id);
    return this.prisma.vlan.update({ where: { id }, data: dto });
  }

  /** Farbe und/oder Beschreibung für mehrere VLANs des Mandanten in einem Schritt setzen. */
  async bulkUpdate(dto: BulkUpdateVlansDto) {
    const tenantId = this.tid;
    const ids = [...new Set(dto.ids)];
    const { color, description } = dto.data;
    if (color === undefined && description === undefined) {
      throw new BadRequestException('Keine Änderung angegeben.');
    }
    const count = await this.prisma.vlan.count({ where: { id: { in: ids }, tenantId } });
    if (count !== ids.length) throw new NotFoundException('Mindestens ein VLAN wurde nicht gefunden.');

    const data: Prisma.VlanUncheckedUpdateManyInput = {};
    if (color !== undefined) data.color = color;
    if (description !== undefined) data.description = description;
    const res = await this.prisma.$transaction((tx) =>
      tx.vlan.updateMany({ where: { id: { in: ids }, tenantId }, data }),
    );
    return { updated: res.count, ids };
  }

  async remove(id: number) {
    await this.findOne(id);
    // Kein PortStatusService.recompute nötig: Der abgeleitete Port-Status hängt
    // nur von mode (TRUNK -> UPLINK) und angeschlossenen Geräten ab, nicht vom
    // VLAN. Port.vlanId wird per SetNull geleert, PortTaggedVlan kaskadiert.
    return this.prisma.vlan.delete({ where: { id } });
  }
}

// Audit-Objekttyp festgeschrieben (= bisher aus dem Klassennamen abgeleitet) – nicht umbenennen.
@AuditObject('Vlans')
@Controller('vlans')
class VlansController {
  constructor(private readonly svc: VlansService) {}

  @Get() findAll() {
    return this.svc.findAll();
  }
  // Vor ':id' deklarieren, damit /vlans/bulk nicht als ID interpretiert wird.
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Patch('bulk')
  @AuditObject('Vlans', { idFrom: (ctx) => (ctx.req.body as BulkUpdateVlansDto | undefined)?.ids ?? [] })
  bulkUpdate(@Body() dto: BulkUpdateVlansDto) {
    return this.svc.bulkUpdate(dto);
  }
  @Get(':id') findOne(@Param('id', ParseIntPipe) id: number) {
    return this.svc.detail(id);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post() create(@Body() dto: CreateVlanDto) {
    return this.svc.create(dto);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id') update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateVlanDto,
  ) {
    return this.svc.update(id, dto);
  }
  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.remove(id);
  }
}

@Module({
  controllers: [VlansController],
  providers: [VlansService],
  exports: [VlansService],
})
export class VlansModule {}
