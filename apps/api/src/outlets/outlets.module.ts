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
  Query,
} from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { Roles } from '../common/decorators/roles.decorator';
import { AuditObject } from '../common/decorators/audit-object.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { TenantFkService } from '../common/tenant/tenant-fk.service';
import { PortStatusService } from '../common/port-status/port-status.service';
import { roomWithChainInclude } from '../locations/location-chain.include';

export class CreateOutletDto {
  @IsString() @MaxLength(100) label!: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsOptional() @IsInt() roomId?: number;
  @IsOptional() @IsBoolean() defective?: boolean;
}
export class UpdateOutletDto {
  @IsOptional() @IsString() @MaxLength(100) label?: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string | null;
  // null = Raumzuordnung entfernen.
  @IsOptional() @IsInt() roomId?: number | null;
  @IsOptional() @IsBoolean() defective?: boolean;
}
export class BulkCreateOutletDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  labels!: string[];
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsOptional() @IsInt() roomId?: number;
}

/**
 * Schlanke Standortkette für die LISTE (Raum -> Etage -> Gebäude -> Standort).
 * Gleiche Verschachtelung wie `roomChainInclude`, aber nur die Felder, die die
 * Oberfläche aus der Liste liest: Namen für Anzeige/Suche, `level` und
 * `sortOrder` für die Gruppensortierung (lib/location.ts), dazu die winzigen
 * Fremdschlüssel, damit die Frontend-Typen Room/Floor/Building stimmen.
 * Bewusst lokal definiert (Dosenliste); die Detailansicht lädt weiter vollständig.
 */
const roomListSelect = {
  id: true,
  name: true,
  floorId: true,
  floor: {
    select: {
      id: true,
      name: true,
      level: true,
      buildingId: true,
      building: {
        select: {
          id: true,
          name: true,
          siteId: true,
          site: { select: { id: true, name: true, sortOrder: true } },
        },
      },
    },
  },
} satisfies Prisma.RoomSelect;

/**
 * Feldset der Dosenliste (GET /outlets): Stammdaten, schlanke Standortkette,
 * Geräte als Kurzreferenz (Zähler, Suche nach Name/IP/MAC, „bereits belegt"-
 * Hinweis im Geräteformular) und der Patchfeld-Port als Kurzreferenz (Anzeige,
 * Deep-Link, „frei/belegt"-Filter der Auswahlfelder).
 */
const outletListSelect = {
  id: true,
  label: true,
  description: true,
  defective: true,
  roomId: true,
  room: { select: roomListSelect },
  devices: {
    select: { id: true, name: true, type: true, status: true, ipAddress: true, macAddress: true },
  },
  patchPanelPort: {
    select: {
      id: true,
      number: true,
      patchPanelId: true,
      patchPanel: { select: { id: true, name: true } },
    },
  },
} satisfies Prisma.OutletSelect;

// Vollständige Kette für die Detailansicht (GET /outlets/:id).
const outletInclude = {
  ...roomWithChainInclude,
  devices: true,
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
      // Strecke zu einem anderen Patchfeld (z.B. LWL) inkl. dessen Switch-Port,
      // damit die Kette der Dose auch gebäudeübergreifend vollständig ist.
      linkedPanelPort: {
        include: {
          patchPanel: { select: { id: true, name: true, medium: true } },
          switchPort: { select: { id: true, name: true, switch: { select: { id: true, hostname: true } } } },
        },
      },
    },
  },
};

@Injectable()
export class OutletsService {
  constructor(
    private prisma: PrismaService,
    private tenant: TenantContext,
    private fk: TenantFkService,
    private portStatus: PortStatusService,
  ) {}

  findAll(roomId?: number) {
    return this.prisma.outlet.findMany({
      where: { tenantId: this.tenant.requireTenantId(), roomId: roomId ?? undefined },
      // Nach Raum sortieren (innerhalb eines Raums weiter nach Bezeichnung).
      orderBy: [{ room: { name: 'asc' } }, { label: 'asc' }],
      select: outletListSelect,
    });
  }

  async findOne(id: number) {
    const outlet = await this.prisma.outlet.findFirst({
      where: { id, tenantId: this.tenant.requireTenantId() },
      include: outletInclude,
    });
    if (!outlet) throw new NotFoundException('Datendose nicht gefunden');
    return outlet;
  }

  /** Verhindert doppelte Bezeichnungen im selben Raum (Doppelanlage) -> 409. */
  private async assertUniqueLabel(label: string, roomId: number | null, excludeId?: number) {
    const name = label.trim();
    if (!name) throw new BadRequestException('Die Bezeichnung darf nicht leer sein.');
    const dupe = await this.prisma.outlet.findFirst({
      where: {
        tenantId: this.tenant.requireTenantId(),
        label: name,
        roomId,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true },
    });
    if (dupe) {
      throw new ConflictException(`Im selben Raum gibt es bereits eine Datendose „${name}".`);
    }
  }

  async create(dto: CreateOutletDto) {
    await this.fk.assertRoom(dto.roomId);
    await this.assertUniqueLabel(dto.label, dto.roomId ?? null);
    return this.prisma.outlet.create({
      data: {
        ...dto,
        label: dto.label.trim(),
        description: dto.description?.trim() || null,
        tenantId: this.tenant.requireTenantId(),
      },
    });
  }

  /** Mehrere Datendosen auf einmal anlegen (gleicher Raum/Beschreibung, Liste von Bezeichnungen). */
  async createMany(dto: BulkCreateOutletDto) {
    const tenantId = this.tenant.requireTenantId();
    await this.fk.assertRoom(dto.roomId);
    const labels = dto.labels.map((l) => l.trim()).filter((l) => l.length > 0);
    if (labels.length === 0) throw new BadRequestException('Keine gültigen Bezeichnungen angegeben.');

    // Doppelte innerhalb der Liste erkennen (Eingabefehler -> 400).
    const seen = new Set<string>();
    for (const l of labels) {
      if (seen.has(l.toLowerCase()))
        throw new BadRequestException(`Bezeichnung „${l}" kommt in der Liste mehrfach vor.`);
      seen.add(l.toLowerCase());
    }
    // Bereits im Raum vorhandene Bezeichnungen erkennen (Duplikat -> 409).
    const existing = await this.prisma.outlet.findMany({
      where: { tenantId, roomId: dto.roomId ?? null, label: { in: labels } },
      select: { label: true },
    });
    if (existing.length > 0) {
      throw new ConflictException(`Im Raum gibt es bereits: ${existing.map((e) => e.label).join(', ')}.`);
    }

    const description = dto.description?.trim() || null;
    // IDs zurueckgeben (fuer Audit je Dose und Weiterverarbeitung im Frontend).
    const created = await this.prisma.outlet.createManyAndReturn({
      data: labels.map((label) => ({ label, description, roomId: dto.roomId ?? null, tenantId })),
      select: { id: true },
    });
    return { created: created.length, ids: created.map((o) => o.id) };
  }

  async update(id: number, dto: UpdateOutletDto) {
    const current = await this.findOne(id);
    await this.fk.assertRoom(dto.roomId);
    // Bei Änderung von Bezeichnung oder Raum auf Doppelung im Zielraum prüfen.
    const nextRoomId = dto.roomId !== undefined ? dto.roomId : current.roomId;
    if (dto.label !== undefined || dto.roomId !== undefined) {
      await this.assertUniqueLabel(dto.label ?? current.label, nextRoomId, id);
    }
    const data = {
      ...dto,
      ...(dto.label !== undefined ? { label: dto.label.trim() } : {}),
      ...(dto.description !== undefined ? { description: dto.description?.trim() || null } : {}),
    };
    const roomChanged = dto.roomId !== undefined && dto.roomId !== current.roomId;
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.outlet.update({ where: { id }, data });
      // Raum-Drift vermeiden: Geräte an dieser Dose ziehen mit in den neuen Raum
      // (spiegelbildlich setzt das Geräte-Modul den Geräteraum auf den Dosenraum).
      // Wird die Raumzuordnung der Dose entfernt, behalten die Geräte ihren Raum.
      if (roomChanged && nextRoomId != null && current.devices.length) {
        await tx.device.updateMany({
          where: { id: { in: current.devices.map((d) => d.id) } },
          data: { roomId: nextRoomId },
        });
      }
      return updated;
    });
  }

  async remove(id: number) {
    const outlet = await this.findOne(id);
    // Switch-Port hinter der Dose merken: nach dem Löschen (SetNull) muss sein
    // Status neu abgeleitet werden, sonst bleibt er „Aktiv" ohne Gegenstelle.
    const switchPortId = outlet.patchPanelPort?.switchPort?.id;
    const removed = await this.prisma.outlet.delete({ where: { id } });
    await this.portStatus.recompute(switchPortId);
    return removed;
  }
}

@Controller('outlets')
@AuditObject('Outlets')
class OutletsController {
  constructor(private readonly svc: OutletsService) {}

  @Get() findAll(@Query('roomId', new ParseIntPipe({ optional: true })) roomId?: number) {
    return this.svc.findAll(roomId);
  }
  @Get(':id') findOne(@Param('id', ParseIntPipe) id: number) {
    return this.svc.findOne(id);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post() create(@Body() dto: CreateOutletDto) {
    return this.svc.create(dto);
  }
  // Audit: ein CREATE-Eintrag je angelegter Dose (IDs aus dem Ergebnis).
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Post('bulk')
  @AuditObject('Outlets', { idFrom: (ctx) => (ctx.result as { ids?: number[] } | undefined)?.ids })
  createMany(@Body() dto: BulkCreateOutletDto) {
    return this.svc.createMany(dto);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id') update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateOutletDto,
  ) {
    return this.svc.update(id, dto);
  }
  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.remove(id);
  }
}

@Module({
  controllers: [OutletsController],
  providers: [OutletsService],
  exports: [OutletsService],
})
export class OutletsModule {}
