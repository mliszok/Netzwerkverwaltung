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
import { Role } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsString, Min, ValidateNested } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { Roles } from '../common/decorators/roles.decorator';
import { AuditAction } from '../common/decorators/audit-action.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { TenantFkService } from '../common/tenant/tenant-fk.service';
import { detectImageType } from '../common/upload/image-signature';

type RackItemType = 'switch' | 'patchpanel' | 'rackdevice';

// Maximale Bildgroesse fuer Rack-Fotos (auch hart im FileInterceptor begrenzt).
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

// Minimal benoetigte Felder der von Multer (Memory-Storage) gelieferten Datei –
// vermeidet die Abhaengigkeit auf @types/multer.
interface UploadedImage {
  buffer: Buffer;
  mimetype: string;
  size: number;
}

class CreateRackDto {
  @IsString() name: string;
  @IsOptional() @IsInt() heightUnits?: number;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsInt() roomId?: number;
}
class UpdateRackDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsInt() heightUnits?: number;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsInt() roomId?: number;
}

class LayoutItemDto {
  @IsIn(['switch', 'patchpanel', 'rackdevice']) type: RackItemType;
  @IsInt() id: number;
  // null = aus dem Rack entfernen (keine Position); sonst unterste belegte HE.
  @IsOptional() @IsInt() @Min(1) rackPosition?: number | null;
}
class UpdateLayoutDto {
  @IsArray() @ArrayMinSize(0) @ValidateNested({ each: true }) @Type(() => LayoutItemDto)
  items: LayoutItemDto[];
}

@Injectable()
class RacksService {
  constructor(private prisma: PrismaService, private tenant: TenantContext, private fk: TenantFkService) {}

  findAll(roomId?: number) {
    return this.prisma.rack.findMany({
      where: { tenantId: this.tenant.requireTenantId(), roomId: roomId ?? undefined },
      orderBy: { name: 'asc' },
      include: {
        room: { include: { floor: { include: { building: { include: { site: true } } } } } },
        _count: { select: { switches: true, patchPanels: true } },
      },
    });
  }

  async findOne(id: number) {
    const rack = await this.prisma.rack.findFirst({
      where: { id, tenantId: this.tenant.requireTenantId() },
      include: {
        room: { include: { floor: { include: { building: { include: { site: true } } } } } },
        switches: { orderBy: { rackPosition: 'asc' } },
        patchPanels: { orderBy: { rackPosition: 'asc' } },
        rackDevices: { orderBy: { rackPosition: 'asc' }, include: { category: true } },
        // Nur Metadaten (keine Bilddaten) – signalisiert dem Frontend, ob ein Foto da ist.
        photo: { select: { updatedAt: true } },
      },
    });
    if (!rack) throw new NotFoundException('Rack nicht gefunden');
    return rack;
  }

  async create(dto: CreateRackDto) {
    await this.fk.assertRoom(dto.roomId);
    return this.prisma.rack.create({ data: { ...dto, tenantId: this.tenant.requireTenantId() } });
  }

  async update(id: number, dto: UpdateRackDto) {
    await this.findOne(id);
    await this.fk.assertRoom(dto.roomId);
    return this.prisma.rack.update({ where: { id }, data: dto });
  }

  async remove(id: number) {
    await this.findOne(id);
    return this.prisma.rack.delete({ where: { id } });
  }

  /** Speichert/ersetzt das Rack-Foto (als Bytea in der DB). */
  async setPhoto(id: number, file?: UploadedImage) {
    await this.findOne(id); // Mandanten-/Existenzpruefung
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
    await this.findOne(id);
    const photo = await this.prisma.rackPhoto.findUnique({ where: { rackId: id } });
    if (!photo) throw new NotFoundException('Kein Foto vorhanden');
    return photo;
  }

  async deletePhoto(id: number) {
    await this.findOne(id);
    await this.prisma.rackPhoto.deleteMany({ where: { rackId: id } });
    return { ok: true };
  }

  /**
   * Aktualisiert die Positionen der im Rack montierten Switches/Patchfelder
   * (Drag & Drop im Rack-Editor). Prüft Grenzen und Überschneidungen und
   * schreibt die Änderungen atomar in einer Transaktion.
   */
  async updateLayout(id: number, dto: UpdateLayoutDto) {
    const rack = await this.findOne(id); // wirft, wenn Rack/Mandant nicht passt

    // Bauhöhen aller Items im Rack als Nachschlagewerk.
    const heightOf = new Map<string, number>();
    for (const s of rack.switches) heightOf.set(`switch:${s.id}`, s.rackUnits);
    for (const p of rack.patchPanels) heightOf.set(`patchpanel:${p.id}`, p.rackUnits);
    for (const d of rack.rackDevices) heightOf.set(`rackdevice:${d.id}`, d.rackUnits);

    // Gewünschte Positionen: Start mit dem Ist-Zustand, dann Eingaben anwenden.
    const desired = new Map<string, number | null>();
    for (const s of rack.switches) desired.set(`switch:${s.id}`, s.rackPosition ?? null);
    for (const p of rack.patchPanels) desired.set(`patchpanel:${p.id}`, p.rackPosition ?? null);
    for (const d of rack.rackDevices) desired.set(`rackdevice:${d.id}`, d.rackPosition ?? null);

    for (const item of dto.items) {
      const key = `${item.type}:${item.id}`;
      if (!heightOf.has(key)) {
        throw new BadRequestException(`Objekt ${key} gehört nicht zu diesem Rack.`);
      }
      desired.set(key, item.rackPosition ?? null);
    }

    // Belegte HE-Bereiche sammeln und auf Grenzen/Überschneidungen prüfen.
    const occupied = new Map<number, string>(); // HE -> Item-Key
    for (const [key, pos] of desired) {
      if (pos == null) continue;
      const units = heightOf.get(key)!;
      const top = pos + units - 1;
      if (top > rack.heightUnits) {
        throw new BadRequestException(
          `Objekt ${key} (${units} HE) passt an Position ${pos} nicht in ${rack.heightUnits} HE.`,
        );
      }
      for (let u = pos; u <= top; u++) {
        const other = occupied.get(u);
        if (other) {
          throw new BadRequestException(`Überschneidung in HE ${u} zwischen ${key} und ${other}.`);
        }
        occupied.set(u, key);
      }
    }

    // Nur tatsächlich geänderte Items schreiben.
    const ops: Promise<unknown>[] = [];
    for (const s of rack.switches) {
      const next = desired.get(`switch:${s.id}`) ?? null;
      if ((s.rackPosition ?? null) !== next) {
        ops.push(this.prisma.switch.update({ where: { id: s.id }, data: { rackPosition: next } }));
      }
    }
    for (const p of rack.patchPanels) {
      const next = desired.get(`patchpanel:${p.id}`) ?? null;
      if ((p.rackPosition ?? null) !== next) {
        ops.push(this.prisma.patchPanel.update({ where: { id: p.id }, data: { rackPosition: next } }));
      }
    }
    for (const d of rack.rackDevices) {
      const next = desired.get(`rackdevice:${d.id}`) ?? null;
      if ((d.rackPosition ?? null) !== next) {
        ops.push(this.prisma.rackDevice.update({ where: { id: d.id }, data: { rackPosition: next } }));
      }
    }
    if (ops.length) await this.prisma.$transaction(ops as any);

    return this.findOne(id);
  }
}

@Controller('racks')
class RacksController {
  constructor(private readonly svc: RacksService) {}

  @Get() findAll(@Query('roomId') roomId?: string) { return this.svc.findAll(roomId ? Number(roomId) : undefined); }
  @Get(':id') findOne(@Param('id', ParseIntPipe) id: number) { return this.svc.findOne(id); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post() create(@Body() dto: CreateRackDto) { return this.svc.create(dto); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id') update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateRackDto) { return this.svc.update(id, dto); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id/layout')
  updateLayout(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateLayoutDto) { return this.svc.updateLayout(id, dto); }

  // Rack-Foto: hochladen (multipart, Feld "file"), abrufen, loeschen. Hoch-/Entladen
  // ändert das Rack (Foto) → UPDATE, damit das Löschen des Fotos nicht als „DELETE Rack"
  // im Verlauf erscheint.
  @Roles(Role.ADMIN, Role.TECHNICIAN) @AuditAction('UPDATE') @Post(':id/photo')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_PHOTO_BYTES } }))
  uploadPhoto(@Param('id', ParseIntPipe) id: number, @UploadedFile() file: UploadedImage) {
    return this.svc.setPhoto(id, file);
  }
  @Get(':id/photo') @Header('Cache-Control', 'no-cache')
  async getPhoto(@Param('id', ParseIntPipe) id: number, @Res({ passthrough: true }) res: Response) {
    const photo = await this.svc.getPhoto(id);
    res.setHeader('Content-Type', photo.mimeType);
    return new StreamableFile(Buffer.from(photo.data));
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @AuditAction('UPDATE') @Delete(':id/photo')
  deletePhoto(@Param('id', ParseIntPipe) id: number) { return this.svc.deletePhoto(id); }

  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) { return this.svc.remove(id); }
}

@Module({
  controllers: [RacksController],
  providers: [RacksService],
})
export class RacksModule {}
