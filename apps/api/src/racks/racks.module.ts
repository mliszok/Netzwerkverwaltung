import { Module } from '@nestjs/common';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Injectable,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { Prisma, Role } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { Roles } from '../common/decorators/roles.decorator';
import { AuditAction } from '../common/decorators/audit-action.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { TenantFkService } from '../common/tenant/tenant-fk.service';
import { detectImageType } from '../common/upload/image-signature';
import { roomWithChainInclude } from '../locations/location-chain.include';
import {
  assertNoOverlap,
  computeFreeSlots,
  loadRackOccupancy,
  rackItemKey,
  type RackItemType,
  type RackPlacement,
} from './rack-layout';
import { AuditObject } from '../common/decorators/audit-object.decorator';

// Maximale Bildgroesse fuer Rack-Fotos (auch hart im FileInterceptor begrenzt).
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

// Minimal benoetigte Felder der von Multer (Memory-Storage) gelieferten Datei –
// vermeidet die Abhaengigkeit auf @types/multer.
interface UploadedImage {
  buffer: Buffer;
  mimetype: string;
  size: number;
}

export class CreateRackDto {
  @IsString() @MaxLength(100) name!: string;
  @IsOptional() @IsInt() @Min(1) @Max(100) heightUnits?: number;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsOptional() @IsInt() roomId?: number;
}
export class UpdateRackDto {
  @IsOptional() @IsString() @MaxLength(100) name?: string;
  @IsOptional() @IsInt() @Min(1) @Max(100) heightUnits?: number;
  @IsOptional() @IsString() @MaxLength(1000) description?: string | null;
  @IsOptional() @IsInt() roomId?: number | null;
}

class LayoutItemDto {
  @IsIn(['switch', 'patchpanel', 'rackdevice']) type!: RackItemType;
  @IsInt() id!: number;
  // null = aus dem Rack entfernen (keine Position); sonst unterste belegte HE.
  @IsOptional() @IsInt() @Min(1) rackPosition?: number | null;
}
export class UpdateLayoutDto {
  @IsArray()
  @ArrayMinSize(0)
  @ValidateNested({ each: true })
  @Type(() => LayoutItemDto)
  items!: LayoutItemDto[];
}

@Injectable()
export class RacksService {
  constructor(
    private prisma: PrismaService,
    private tenant: TenantContext,
    private fk: TenantFkService,
  ) {}

  findAll(roomId?: number) {
    return this.prisma.rack.findMany({
      where: { tenantId: this.tenant.requireTenantId(), roomId: roomId ?? undefined },
      orderBy: { name: 'asc' },
      include: {
        ...roomWithChainInclude,
        _count: { select: { switches: true, patchPanels: true } },
      },
    });
  }

  async findOne(id: number) {
    const rack = await this.prisma.rack.findFirst({
      where: { id, tenantId: this.tenant.requireTenantId() },
      include: {
        ...roomWithChainInclude,
        switches: { orderBy: { rackPosition: 'asc' } },
        patchPanels: { orderBy: { rackPosition: 'asc' } },
        rackDevices: { orderBy: { rackPosition: 'asc' }, include: { category: true, equipmentProfile: { select: { id: true } } } },
        // Nur Metadaten (keine Bilddaten) – signalisiert dem Frontend, ob ein Foto da ist.
        photo: { select: { updatedAt: true } },
      },
    });
    if (!rack) throw new NotFoundException('Rack nicht gefunden');
    return rack;
  }

  /** Schlanker Stammdatensatz mit Mandantenpruefung. */
  private async own(id: number) {
    const rack = await this.prisma.rack.findFirst({ where: { id, tenantId: this.tenant.requireTenantId() } });
    if (!rack) throw new NotFoundException('Rack nicht gefunden');
    return rack;
  }

  async create(dto: CreateRackDto) {
    await this.fk.assertRoom(dto.roomId);
    return this.prisma.rack.create({
      data: {
        ...dto,
        name: dto.name.trim(),
        description: dto.description?.trim() || null,
        tenantId: this.tenant.requireTenantId(),
      },
    });
  }

  async update(id: number, dto: UpdateRackDto) {
    const rack = await this.own(id);
    await this.fk.assertRoom(dto.roomId);
    // Wird das Rack niedriger, muessen alle montierten Objekte weiterhin passen.
    if (dto.heightUnits !== undefined && dto.heightUnits < rack.heightUnits) {
      const occupancy = await loadRackOccupancy(this.prisma, id);
      if (occupancy) assertNoOverlap(dto.heightUnits, occupancy.items);
    }
    return this.prisma.rack.update({
      where: { id },
      data: {
        ...dto,
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description?.trim() || null } : {}),
      },
    });
  }

  async remove(id: number) {
    await this.own(id);
    return this.prisma.rack.delete({ where: { id } });
  }

  /**
   * Freie zusammenhaengende HE-Bloecke des Racks (von unten nach oben). Mit
   * `units` nur Bloecke, in die ein Objekt dieser Bauhoehe passt; ein Objekt kann
   * an jeder Position `position .. position + block.units - units` beginnen.
   */
  async freeSlots(id: number, units = 1) {
    await this.own(id);
    const occupancy = await loadRackOccupancy(this.prisma, id);
    if (!occupancy) throw new NotFoundException('Rack nicht gefunden');
    return computeFreeSlots(occupancy.heightUnits, occupancy.items, Math.max(1, units));
  }

  /** Speichert/ersetzt das Rack-Foto (als Bytea in der DB). */
  async setPhoto(id: number, file?: UploadedImage) {
    await this.own(id); // Mandanten-/Existenzpruefung
    if (!file) throw new BadRequestException('Keine Datei empfangen.');
    // Echte Bildtyp-Pruefung anhand der Datei-Signatur (Magic Bytes) – der
    // gemeldete MIME-Typ ist faelschbar. Der erkannte Typ wird gespeichert.
    const detected = detectImageType(file.buffer);
    if (!detected) {
      throw new BadRequestException('Die Datei ist kein unterstuetztes Bild (PNG, JPEG, GIF, WEBP, BMP).');
    }
    // Prisma 7 erwartet ein Uint8Array (mit eigenem ArrayBuffer) fuer Bytes.
    const data = new Uint8Array(file.buffer);
    await this.prisma.rackPhoto.upsert({
      where: { rackId: id },
      create: { rackId: id, mimeType: detected, data },
      update: { mimeType: detected, data },
    });
    return { ok: true };
  }

  /** Liefert die Bilddaten (oder 404, wenn kein Foto hinterlegt ist). */
  async getPhoto(id: number) {
    await this.own(id);
    const photo = await this.prisma.rackPhoto.findUnique({ where: { rackId: id } });
    if (!photo) throw new NotFoundException('Kein Foto vorhanden');
    return photo;
  }

  async deletePhoto(id: number) {
    await this.own(id);
    await this.prisma.rackPhoto.deleteMany({ where: { rackId: id } });
    return { ok: true };
  }

  /**
   * Aktualisiert die Positionen der im Rack montierten Switches/Patchfelder/
   * Rack-Geräte (Drag & Drop im Rack-Editor). Prüft Grenzen und Überschneidungen
   * (gemeinsame Logik in rack-layout.ts) und schreibt atomar in einer Transaktion.
   */
  async updateLayout(id: number, dto: UpdateLayoutDto) {
    const rack = await this.findOne(id); // wirft, wenn Rack/Mandant nicht passt

    // Alle Objekte des Racks (auch ohne Position) mit Bauhöhe als Nachschlagewerk.
    const items = new Map<string, Omit<RackPlacement, 'position'> & { position: number | null }>();
    for (const s of rack.switches)
      items.set(rackItemKey('switch', s.id), {
        type: 'switch',
        id: s.id,
        name: s.hostname,
        position: s.rackPosition,
        units: s.rackUnits,
      });
    for (const p of rack.patchPanels)
      items.set(rackItemKey('patchpanel', p.id), {
        type: 'patchpanel',
        id: p.id,
        name: p.name,
        position: p.rackPosition,
        units: p.rackUnits,
      });
    for (const d of rack.rackDevices)
      items.set(rackItemKey('rackdevice', d.id), {
        type: 'rackdevice',
        id: d.id,
        name: d.name,
        position: d.rackPosition,
        units: d.rackUnits,
      });

    // Gewünschte Positionen: Start mit dem Ist-Zustand, dann Eingaben anwenden.
    const desired = new Map<string, number | null>();
    for (const [key, item] of items) desired.set(key, item.position);
    for (const entry of dto.items) {
      const key = rackItemKey(entry.type, entry.id);
      if (!items.has(key)) throw new BadRequestException(`Objekt ${key} gehört nicht zu diesem Rack.`);
      desired.set(key, entry.rackPosition ?? null);
    }

    // Grenzen/Überschneidungen über alle platzierten Objekte prüfen.
    const placements: RackPlacement[] = [];
    for (const [key, pos] of desired) {
      if (pos == null) continue;
      const item = items.get(key)!;
      placements.push({ ...item, position: pos });
    }
    assertNoOverlap(rack.heightUnits, placements);

    // Nur tatsächlich geänderte Items schreiben.
    const ops: Prisma.PrismaPromise<unknown>[] = [];
    for (const s of rack.switches) {
      const next = desired.get(rackItemKey('switch', s.id)) ?? null;
      if ((s.rackPosition ?? null) !== next) {
        ops.push(this.prisma.switch.update({ where: { id: s.id }, data: { rackPosition: next } }));
      }
    }
    for (const p of rack.patchPanels) {
      const next = desired.get(rackItemKey('patchpanel', p.id)) ?? null;
      if ((p.rackPosition ?? null) !== next) {
        ops.push(this.prisma.patchPanel.update({ where: { id: p.id }, data: { rackPosition: next } }));
      }
    }
    for (const d of rack.rackDevices) {
      const next = desired.get(rackItemKey('rackdevice', d.id)) ?? null;
      if ((d.rackPosition ?? null) !== next) {
        ops.push(this.prisma.rackDevice.update({ where: { id: d.id }, data: { rackPosition: next } }));
      }
    }
    if (ops.length) await this.prisma.$transaction(ops);

    return this.findOne(id);
  }
}

// Audit-Objekttyp festgeschrieben (= bisher aus dem Klassennamen abgeleitet) – nicht umbenennen.
@AuditObject('Racks')
@Controller('racks')
class RacksController {
  constructor(private readonly svc: RacksService) {}

  @Get() findAll(@Query('roomId', new ParseIntPipe({ optional: true })) roomId?: number) {
    return this.svc.findAll(roomId);
  }
  @Get(':id') findOne(@Param('id', ParseIntPipe) id: number) {
    return this.svc.findOne(id);
  }
  // Freie HE-Bloecke (optional nur solche, in die `units` HE passen).
  @Get(':id/free-slots')
  freeSlots(
    @Param('id', ParseIntPipe) id: number,
    @Query('units', new ParseIntPipe({ optional: true })) units?: number,
  ) {
    return this.svc.freeSlots(id, units ?? 1);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post() create(@Body() dto: CreateRackDto) {
    return this.svc.create(dto);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id') update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateRackDto,
  ) {
    return this.svc.update(id, dto);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Patch(':id/layout')
  updateLayout(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateLayoutDto) {
    return this.svc.updateLayout(id, dto);
  }

  // Rack-Foto: hochladen (multipart, Feld "file"), abrufen, loeschen. Hoch-/Entladen
  // ändert das Rack (Foto) → UPDATE, damit das Löschen des Fotos nicht als „DELETE Rack"
  // im Verlauf erscheint.
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @AuditAction('UPDATE')
  @Post(':id/photo')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_PHOTO_BYTES } }))
  uploadPhoto(@Param('id', ParseIntPipe) id: number, @UploadedFile() file: UploadedImage) {
    return this.svc.setPhoto(id, file);
  }
  @Get(':id/photo')
  @Header('Cache-Control', 'no-cache')
  async getPhoto(@Param('id', ParseIntPipe) id: number, @Res({ passthrough: true }) res: Response) {
    const photo = await this.svc.getPhoto(id);
    res.setHeader('Content-Type', photo.mimeType);
    return new StreamableFile(Buffer.from(photo.data));
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @AuditAction('UPDATE')
  @Delete(':id/photo')
  deletePhoto(@Param('id', ParseIntPipe) id: number) {
    return this.svc.deletePhoto(id);
  }

  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.remove(id);
  }
}

@Module({
  controllers: [RacksController],
  providers: [RacksService],
  exports: [RacksService],
})
export class RacksModule {}
