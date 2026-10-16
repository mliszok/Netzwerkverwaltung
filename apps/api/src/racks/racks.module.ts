import { Module } from '@nestjs/common';
import { BulkDescriptionDto } from '../common/bulk/metadata.dto';
import {
  BadRequestException,
  Body,
  Controller,
  ConflictException,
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
  IsDateString,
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
import { CurrentUser, type JwtUser } from '../common/decorators/current-user.decorator';
import { portConnectionSelect, summarizeConnections } from '../common/port-status/connection-status';

export const rackPhotoMetadata = {
  id: true, updatedAt: true, uploadedAt: true, capturedAt: true, uploadedByName: true,
  comment: true, baselineRevision: true, checkedRevision: true, checkedAt: true, checkedByName: true,
} satisfies Prisma.RackPhotoSelect;

class UploadPhotoDto {
  @IsOptional() @IsDateString() capturedAt?: string;
  @IsOptional() @IsString() @MaxLength(1000) comment?: string;
  @IsOptional() @IsIn(['true', 'false']) current?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) expectedRevision?: number;
}
class CheckPhotoDto {
  @IsInt() @Min(1) photoId!: number;
  @IsInt() @Min(0) expectedRevision!: number;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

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
  @IsIn(['switch', 'patchpanel', 'rackdevice', 'device']) type!: RackItemType;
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

  async bulkUpdate(dto: BulkDescriptionDto) {
    if (dto.data.description === undefined) throw new BadRequestException('Keine Änderung angegeben.');
    const tenantId = this.tenant.requireTenantId();
    return this.prisma.$transaction(async tx => {
      const result = await tx.rack.updateMany({ where: { tenantId, id: { in: dto.ids } }, data: { description: dto.data.description?.trim() || null } });
      if (result.count !== dto.ids.length) throw new NotFoundException('Mindestens ein Rack wurde nicht gefunden. Es wurde nichts geändert.');
      return { updated: result.count, ids: dto.ids };
    });
  }

  async findAll(roomId?: number) {
    const racks = await this.prisma.rack.findMany({
      where: { tenantId: this.tenant.requireTenantId(), roomId: roomId ?? undefined },
      orderBy: { name: 'asc' },
      include: {
        ...roomWithChainInclude,
        _count: { select: { switches: true, patchPanels: true } },
        switches: { select: { ports: { select: portConnectionSelect } } },
        photo: { select: rackPhotoMetadata },
        photoChanges: { orderBy: { revision: 'desc' }, take: 1, select: { createdAt: true } },
      },
    });
    return racks.map(({ switches, ...rack }) => ({ ...rack, connectionSummary: summarizeConnections(switches.flatMap(sw => sw.ports)) }));
  }

  async findOne(id: number) {
    const rack = await this.prisma.rack.findFirst({
      where: { id, tenantId: this.tenant.requireTenantId() },
      include: {
        ...roomWithChainInclude,
        switches: { orderBy: { rackPosition: 'asc' }, include: { ports: { select: portConnectionSelect } } },
        patchPanels: { orderBy: { rackPosition: 'asc' } },
        rackDevices: { orderBy: { rackPosition: 'asc' }, include: { category: true, equipmentProfile: { select: { id: true } } } },
        deviceMounts: { where: { deviceId: { not: null } }, orderBy: { rackPosition: 'asc' }, include: { device: true, type: true } },
        // Nur Metadaten (keine Bilddaten) – signalisiert dem Frontend, ob ein Foto da ist.
        photo: { select: rackPhotoMetadata },
        photoChanges: { orderBy: { revision: 'desc' }, take: 1, select: { createdAt: true } },
      },
    });
    if (!rack) throw new NotFoundException('Rack nicht gefunden');
    return { ...rack, switches: rack.switches.map(({ ports, ...sw }) => ({ ...sw, connectionSummary: summarizeConnections(ports) })) };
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
    return this.prisma.$transaction(async tx => {
      const updated = await tx.rack.update({
      where: { id },
      data: {
        ...dto,
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description?.trim() || null } : {}),
      },
      });
      if (dto.roomId !== undefined && dto.roomId !== rack.roomId) {
        const mounts = await tx.equipmentProfile.findMany({ where: { rackId: id, deviceId: { not: null } }, select: { deviceId: true } });
        await tx.device.updateMany({ where: { id: { in: mounts.map(mount => mount.deviceId!) } }, data: { roomId: dto.roomId } });
        await tx.equipmentProfile.updateMany({ where: { rackId: id, deviceId: { not: null } }, data: { roomId: dto.roomId } });
      }
      return updated;
    });
  }

  async remove(id: number) {
    await this.own(id);
    return this.prisma.$transaction(async tx => {
      await tx.equipmentProfile.updateMany({ where: { rackId: id }, data: { rackId: null, rackPosition: null } });
      return tx.rack.delete({ where: { id } });
    });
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
  async setPhoto(id: number, file?: UploadedImage, dto: UploadPhotoDto = {}, userId?: number) {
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
    const capturedAt = dto.capturedAt ? new Date(dto.capturedAt) : null;
    if (capturedAt && capturedAt.getTime() > Date.now()) throw new BadRequestException('Das Aufnahmedatum darf nicht in der Zukunft liegen.');
    const author = userId ? await this.prisma.user.findUnique({ where: { id: userId }, select: { name: true } }) : null;
    await this.prisma.$transaction(async tx => {
      // Serialize against physical revisions, replacing the active photo and
      // checking it. A changed rack cannot be silently confirmed after upload.
      const [rack] = await tx.$queryRaw<{ photoRevision: number }[]>`SELECT "photoRevision" FROM "Rack" WHERE id = ${id} FOR UPDATE`;
      if (!rack) throw new NotFoundException('Rack nicht gefunden');
      const confirmed = dto.current === 'true';
      if (confirmed && dto.expectedRevision !== rack.photoRevision) throw new ConflictException('Der Rack-Aufbau wurde inzwischen geändert. Bitte neu laden und das Foto erneut prüfen.');
      const now = new Date();
      // If the capture date is known, include documented changes after that
      // date. Otherwise we can only establish changes after this upload.
      const baselineRevision = capturedAt ? (await tx.rackPhotoChange.findFirst({ where: { rackId: id, createdAt: { lte: capturedAt } }, orderBy: { revision: 'desc' }, select: { revision: true } }))?.revision ?? 0 : rack.photoRevision;
      const photo = await tx.rackPhoto.create({ data: {
        rackId: id, mimeType: detected, data, capturedAt, uploadedByName: author?.name ?? null,
        comment: dto.comment?.trim() || null,
        baselineRevision,
        ...(confirmed ? { checkedRevision: rack.photoRevision, checkedAt: now, checkedByName: author?.name ?? null } : {}),
      } });
      if (confirmed) await tx.rackPhotoCheck.create({ data: { photoId: photo.id, revision: rack.photoRevision, checkedAt: now, checkedByName: author?.name ?? null, note: 'Beim Upload als aktueller Rack-Aufbau bestätigt.' } });
      await tx.rack.update({ where: { id }, data: { activePhotoId: photo.id } });
    });
    return { ok: true };
  }

  /** Liefert die Bilddaten (oder 404, wenn kein Foto hinterlegt ist). */
  async getPhoto(id: number) {
    await this.own(id);
    const rack = await this.own(id);
    const photo = rack.activePhotoId == null ? null : await this.prisma.rackPhoto.findFirst({ where: { id: rack.activePhotoId, rackId: id } });
    if (!photo) throw new NotFoundException('Kein Foto vorhanden');
    return photo;
  }

  async deletePhoto(id: number) {
    await this.own(id);
    // Removing the displayed photo preserves the previous documentation.
    await this.prisma.rack.update({ where: { id }, data: { activePhotoId: null } });
    return { ok: true };
  }

  async photoHistory(id: number, beforeId?: number) {
    await this.own(id);
    return this.prisma.rackPhoto.findMany({
      where: { rackId: id, id: beforeId ? { lt: beforeId } : undefined }, orderBy: { id: 'desc' }, take: 25,
      select: { ...rackPhotoMetadata, checks: { orderBy: { id: 'desc' }, select: { id: true, revision: true, checkedAt: true, checkedByName: true, note: true } } },
    });
  }

  async archivedPhoto(id: number, photoId: number) {
    await this.own(id);
    const photo = await this.prisma.rackPhoto.findFirst({ where: { id: photoId, rackId: id } });
    if (!photo) throw new NotFoundException('Foto nicht gefunden');
    return photo;
  }

  async photoChanges(id: number, afterRevision = 0, beforeRevision?: number) {
    await this.own(id);
    return this.prisma.rackPhotoChange.findMany({ where: { rackId: id, revision: { gt: afterRevision, lt: beforeRevision } }, orderBy: { revision: 'desc' }, take: 50 });
  }

  async checkPhoto(id: number, dto: CheckPhotoDto, userId: number) {
    await this.own(id);
    const author = await this.prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
    return this.prisma.$transaction(async tx => {
      const [rack] = await tx.$queryRaw<{ photoRevision: number; activePhotoId: number | null }[]>`SELECT "photoRevision", "activePhotoId" FROM "Rack" WHERE id = ${id} FOR UPDATE`;
      if (!rack) throw new NotFoundException('Rack nicht gefunden');
      if (rack.photoRevision !== dto.expectedRevision || rack.activePhotoId !== dto.photoId) throw new ConflictException('Foto oder Rack-Aufbau wurde inzwischen geändert. Bitte neu laden.');
      const check = await tx.rackPhotoCheck.create({ data: { photoId: dto.photoId, revision: rack.photoRevision, checkedByName: author?.name ?? null, note: dto.note?.trim() || null } });
      await tx.rackPhoto.update({ where: { id: dto.photoId }, data: { checkedRevision: check.revision, checkedAt: check.checkedAt, checkedByName: check.checkedByName } });
      return { ok: true };
    });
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
    for (const mount of rack.deviceMounts) if (mount.deviceId && mount.device) items.set(rackItemKey('device', mount.deviceId), { type: 'device', id: mount.deviceId, name: mount.device.name, position: mount.rackPosition, units: mount.rackUnits });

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
    for (const mount of rack.deviceMounts) {
      if (!mount.deviceId) continue;
      const next = desired.get(rackItemKey('device', mount.deviceId)) ?? null;
      if (mount.rackPosition !== next) ops.push(this.prisma.equipmentProfile.update({ where: { id: mount.id }, data: { rackPosition: next } }));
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

  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Patch('bulk')
  @AuditObject('Racks', { idFrom: ctx => (ctx.result as { ids: number[] }).ids, newValueFrom: ctx => (ctx.req.body as BulkDescriptionDto).data })
  bulkUpdate(@Body() dto: BulkDescriptionDto) { return this.svc.bulkUpdate(dto); }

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
  uploadPhoto(@Param('id', ParseIntPipe) id: number, @UploadedFile() file: UploadedImage, @Body() dto: UploadPhotoDto, @CurrentUser() user: JwtUser) {
    return this.svc.setPhoto(id, file, dto, user.id);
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

  @Get(':id/photos')
  photoHistory(@Param('id', ParseIntPipe) id: number, @Query('beforeId', new ParseIntPipe({ optional: true })) beforeId?: number) {
    return this.svc.photoHistory(id, beforeId);
  }
  @Get(':id/photos/:photoId')
  @Header('Cache-Control', 'no-cache')
  async archivedPhoto(@Param('id', ParseIntPipe) id: number, @Param('photoId', ParseIntPipe) photoId: number, @Res({ passthrough: true }) res: Response) {
    const photo = await this.svc.archivedPhoto(id, photoId);
    res.setHeader('Content-Type', photo.mimeType);
    return new StreamableFile(Buffer.from(photo.data));
  }
  @Get(':id/photo-changes')
  photoChanges(@Param('id', ParseIntPipe) id: number, @Query('afterRevision', new ParseIntPipe({ optional: true })) afterRevision?: number, @Query('beforeRevision', new ParseIntPipe({ optional: true })) beforeRevision?: number) {
    return this.svc.photoChanges(id, afterRevision, beforeRevision);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @AuditAction('UPDATE')
  @Post(':id/photo-check')
  checkPhoto(@Param('id', ParseIntPipe) id: number, @Body() dto: CheckPhotoDto, @CurrentUser() user: JwtUser) {
    return this.svc.checkPhoto(id, dto, user.id);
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
