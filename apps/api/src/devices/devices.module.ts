import {
  BadRequestException,
  Body,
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
  Query,
} from '@nestjs/common';
import { DeviceStatus, DeviceType, Role } from '@prisma/client';
import { IsDateString, IsEnum, IsInt, IsOptional, IsString } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { Roles } from '../common/decorators/roles.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { TenantFkService } from '../common/tenant/tenant-fk.service';
import { IsIpv4OrEmpty, IsMacOrEmpty } from '../common/validators/network.validator';
import { PortStatusService } from '../common/port-status/port-status.service';

class CreateDeviceDto {
  @IsString() name: string;
  @IsOptional() @IsEnum(DeviceType) type?: DeviceType;
  @IsOptional() @IsEnum(DeviceStatus) status?: DeviceStatus;
  @IsOptional() @IsString() @IsIpv4OrEmpty() ipAddress?: string;
  @IsOptional() @IsString() @IsMacOrEmpty() macAddress?: string;
  @IsOptional() @IsInt() roomId?: number;
  @IsOptional() @IsInt() outletId?: number;
  @IsOptional() @IsInt() portId?: number | null;
  // Lifecycle-/Inventar-Felder (alle optional)
  @IsOptional() @IsString() serialNumber?: string;
  @IsOptional() @IsDateString() commissionedAt?: string | null;
  @IsOptional() @IsDateString() decommissionedAt?: string | null;
  @IsOptional() @IsDateString() warrantyUntil?: string | null;
  @IsOptional() @IsInt() replacedById?: number | null;
}
class UpdateDeviceDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsEnum(DeviceType) type?: DeviceType;
  @IsOptional() @IsEnum(DeviceStatus) status?: DeviceStatus;
  @IsOptional() @IsString() @IsIpv4OrEmpty() ipAddress?: string;
  @IsOptional() @IsString() @IsMacOrEmpty() macAddress?: string;
  @IsOptional() @IsInt() roomId?: number;
  @IsOptional() @IsInt() outletId?: number | null;
  @IsOptional() @IsInt() portId?: number | null;
  @IsOptional() @IsString() serialNumber?: string;
  @IsOptional() @IsDateString() commissionedAt?: string | null;
  @IsOptional() @IsDateString() decommissionedAt?: string | null;
  @IsOptional() @IsDateString() warrantyUntil?: string | null;
  @IsOptional() @IsInt() replacedById?: number | null;
}

// Vollständige Verbindungskette ausgehend vom Endgerät.
const deviceChainInclude = {
  room: { include: { floor: { include: { building: { include: { site: true } } } } } },
  outlet: {
    include: {
      patchPanelPort: {
        include: {
          patchPanel: true,
          switchPort: {
            include: {
              switch: { select: { id: true, hostname: true } },
              vlan: true,
              taggedVlans: { include: { vlan: true } },
            },
          },
        },
      },
    },
  },
  // direkter Switch-Port-Anschluss (ohne Verkabelung)
  port: {
    include: {
      switch: { select: { id: true, hostname: true } },
      vlan: true,
      taggedVlans: { include: { vlan: true } },
    },
  },
  // Lifecycle: Nachfolgegerät bzw. Geräte, die dieses Gerät ersetzt hat.
  replacedBy: { select: { id: true, name: true, type: true, status: true } },
  replaces: { select: { id: true, name: true, type: true, status: true }, orderBy: { name: 'asc' as const } },
};

@Injectable()
class DevicesService {
  constructor(
    private prisma: PrismaService,
    private tenant: TenantContext,
    private fk: TenantFkService,
    private portStatus: PortStatusService,
  ) {}

  // Aktualisiert den abgeleiteten Status der Ports, die von einem Gerät
  // (direkt über portId oder über die Dose) betroffen sind.
  private async refreshPorts(d: { portId?: number | null; outletId?: number | null }) {
    await this.portStatus.recompute(d.portId);
    await this.portStatus.recomputeForOutlet(d.outletId);
  }

  findAll(roomId?: number, type?: DeviceType, status?: DeviceStatus) {
    return this.prisma.device.findMany({
      where: {
        tenantId: this.tenant.requireTenantId(),
        roomId: roomId ?? undefined,
        type: type ?? undefined,
        status: status ?? undefined,
      },
      orderBy: { name: 'asc' },
      include: {
        room: { include: { floor: { include: { building: { include: { site: true } } } } } },
        outlet: true,
        replacedBy: { select: { id: true, name: true, status: true } },
      },
    });
  }

  async findOne(id: number) {
    const device = await this.prisma.device.findFirst({
      where: { id, tenantId: this.tenant.requireTenantId() },
      include: deviceChainInclude,
    });
    if (!device) throw new NotFoundException('Gerät nicht gefunden');
    return device;
  }

  // Sicherstellen, dass ein direkt zugeordneter Switch-Port zum Mandanten gehört.
  private async assertPort(portId: number | null | undefined, tenantId: number) {
    if (portId == null) return;
    const port = await this.prisma.port.findFirst({ where: { id: portId, switch: { tenantId } } });
    if (!port) throw new NotFoundException('Switch-Port nicht gefunden');
  }

  // Eine als defekt markierte Dose darf nicht neu belegt werden.
  private async assertOutletUsable(outletId: number | null | undefined, tenantId: number) {
    if (outletId == null) return;
    const outlet = await this.prisma.outlet.findFirst({ where: { id: outletId, tenantId } });
    if (!outlet) throw new NotFoundException('Datendose nicht gefunden');
    if (outlet.defective) {
      throw new BadRequestException('Die Datendose ist als defekt markiert und kann nicht belegt werden.');
    }
  }

  // Ein Gerät ist entweder über eine Dose ODER direkt am Switch-Port verbunden,
  // niemals beides gleichzeitig.
  private assertSingleConnection(portId: number | null, outletId: number | null) {
    if (portId != null && outletId != null) {
      throw new BadRequestException(
        'Ein Gerät kann nicht gleichzeitig an einer Dose und direkt an einem Switch-Port angeschlossen sein.',
      );
    }
  }

  // Das als Ersatz gewählte Nachfolgegerät muss zum Mandanten gehören und darf
  // nicht das Gerät selbst sein (Selbstreferenz).
  private async assertReplacedBy(replacedById: number | null | undefined, selfId: number | undefined, tenantId: number) {
    if (replacedById == null) return;
    if (selfId != null && replacedById === selfId) {
      throw new BadRequestException('Ein Gerät kann sich nicht selbst ersetzen.');
    }
    const target = await this.prisma.device.findFirst({ where: { id: replacedById, tenantId } });
    if (!target) throw new NotFoundException('Nachfolgegerät nicht gefunden');
  }

  // Wandelt die optionalen Datumsfelder (ISO-Strings vom Client) in Date-Werte
  // um; leere Strings/null werden zu null (Feld löschen), undefined bleibt unberührt.
  private toDeviceData<
    T extends {
      commissionedAt?: string | null;
      decommissionedAt?: string | null;
      warrantyUntil?: string | null;
    },
  >(dto: T) {
    const { commissionedAt, decommissionedAt, warrantyUntil, ...rest } = dto;
    const toDate = (v?: string | null) => (v == null || v === '' ? null : new Date(v));
    return {
      ...rest,
      ...(commissionedAt !== undefined ? { commissionedAt: toDate(commissionedAt) } : {}),
      ...(decommissionedAt !== undefined ? { decommissionedAt: toDate(decommissionedAt) } : {}),
      ...(warrantyUntil !== undefined ? { warrantyUntil: toDate(warrantyUntil) } : {}),
    };
  }

  async create(dto: CreateDeviceDto) {
    const tenantId = this.tenant.requireTenantId();
    this.assertSingleConnection(dto.portId ?? null, dto.outletId ?? null);
    await this.fk.assertRoom(dto.roomId);
    await this.assertPort(dto.portId, tenantId);
    await this.assertOutletUsable(dto.outletId, tenantId);
    await this.assertReplacedBy(dto.replacedById, undefined, tenantId);
    const device = await this.prisma.device.create({ data: { ...this.toDeviceData(dto), tenantId } });
    await this.refreshPorts(device);
    return device;
  }

  async update(id: number, dto: UpdateDeviceDto) {
    const before = await this.findOne(id);
    const tenantId = this.tenant.requireTenantId();
    // Effektive Anschlusswerte nach dem Update gegen Doppelanschluss prüfen.
    const effPort = dto.portId !== undefined ? dto.portId : before.portId;
    const effOutlet = dto.outletId !== undefined ? dto.outletId : before.outletId;
    this.assertSingleConnection(effPort, effOutlet);
    await this.fk.assertRoom(dto.roomId);
    await this.assertPort(dto.portId, tenantId);
    // Nur bei aktiver Neu-Zuordnung pruefen – bestehende Belegungen bleiben unberuehrt.
    if (dto.outletId != null) await this.assertOutletUsable(dto.outletId, tenantId);
    await this.assertReplacedBy(dto.replacedById, id, tenantId);
    const updated = await this.prisma.device.update({ where: { id }, data: this.toDeviceData(dto) });
    // alte und neue Anschlussstellen aktualisieren
    await this.refreshPorts(before);
    await this.refreshPorts(updated);
    return updated;
  }

  async remove(id: number) {
    const before = await this.findOne(id);
    await this.prisma.device.delete({ where: { id } });
    await this.refreshPorts(before);
    return { success: true };
  }
}

@Controller('devices')
class DevicesController {
  constructor(private readonly svc: DevicesService) {}

  @Get() findAll(
    @Query('roomId') roomId?: string,
    @Query('type') type?: DeviceType,
    @Query('status') status?: DeviceStatus,
  ) {
    return this.svc.findAll(roomId ? Number(roomId) : undefined, type, status);
  }
  @Get(':id') findOne(@Param('id', ParseIntPipe) id: number) { return this.svc.findOne(id); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post() create(@Body() dto: CreateDeviceDto) { return this.svc.create(dto); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id') update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateDeviceDto) { return this.svc.update(id, dto); }
  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) { return this.svc.remove(id); }
}

@Module({
  controllers: [DevicesController],
  providers: [DevicesService],
})
export class DevicesModule {}
