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
  Post,
  Put,
  Query,
  Res,
  StreamableFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { Prisma, Role } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsInt,
  IsNumber,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import type { Response } from 'express';
import { Roles } from '../common/decorators/roles.decorator';
import { AuditObject } from '../common/decorators/audit-object.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { MAX_PLAN_BYTES, MAX_PREVIEW_BYTES, planFileType, previewSize, validPlanArea } from './floor-plan-validation';

class UploadDto {
  @Type(() => Number) @IsInt() @Min(1) floorId!: number;
  @IsString() @MaxLength(255) name!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(10000) page!: number;
}
class AreaDto {
  @IsInt() @Min(1) roomId!: number;
  @IsNumber() @Min(0) @Max(1) x!: number;
  @IsNumber() @Min(0) @Max(1) y!: number;
  @IsNumber() @Min(0.001) @Max(1) width!: number;
  @IsNumber() @Min(0.001) @Max(1) height!: number;
}
class AreasDto {
  @IsDateString() expectedUpdatedAt!: string;
  @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => AreaDto) areas!: AreaDto[];
}
class DeleteDto {
  @IsDateString() expectedUpdatedAt!: string;
}
interface UploadFile {
  buffer: Buffer;
  originalname: string;
}
const metadata = {
  id: true,
  floorId: true,
  name: true,
  fileName: true,
  contentType: true,
  page: true,
  width: true,
  height: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.FloorPlanSelect;

@Injectable()
export class FloorPlansService {
  constructor(
    private db: PrismaService,
    private tenant: TenantContext,
  ) {}
  private get tid() {
    return this.tenant.requireTenantId();
  }
  async list(buildingId: number) {
    if (!(await this.db.building.findFirst({ where: { id: buildingId, tenantId: this.tid }, select: { id: true } })))
      throw new NotFoundException('Gebäude nicht gefunden.');
    return this.db.floorPlan.findMany({
      where: { tenantId: this.tid, floor: { buildingId } },
      select: { ...metadata, _count: { select: { areas: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }
  async detail(id: number) {
    const p = await this.db.floorPlan.findFirst({
      where: { id, tenantId: this.tid },
      select: {
        ...metadata,
        areas: {
          include: {
            room: {
              select: {
                id: true,
                name: true,
                floorId: true,
                description: true,
                _count: { select: { racks: true, outlets: true, devices: true } },
              },
            },
          },
          orderBy: { id: 'asc' },
        },
      },
    });
    if (!p) throw new NotFoundException('Plan nicht gefunden.');
    return { ...p, areas: p.areas.filter((a) => a.room.floorId === p.floorId) };
  }
  async forRoom(roomId: number) {
    const room = await this.db.room.findFirst({
      where: { id: roomId, tenantId: this.tid },
      select: { id: true, name: true, floorId: true, floor: { select: { name: true, buildingId: true } } },
    });
    if (!room) throw new NotFoundException('Raum nicht gefunden.');
    const where = { tenantId: this.tid, floorId: room.floorId };
    const latest = await this.db.floorPlan.findFirst({
      where,
      select: { id: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    const plans = await this.db.floorPlan.findMany({
      where: { ...where, areas: { some: { roomId } } },
      select: { ...metadata, areas: { where: { roomId }, orderBy: { id: 'asc' } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return {
      roomId,
      roomName: room.name,
      buildingId: room.floor.buildingId,
      floorName: room.floor.name,
      latestPlanId: latest?.id ?? null,
      plans,
    };
  }
  async upload(dto: UploadDto, files: { file?: UploadFile[]; preview?: UploadFile[] }) {
    const file = files?.file?.[0],
      preview = files?.preview?.[0];
    if (!file || !preview || !dto.name.trim())
      throw new BadRequestException('Name, Originaldatei und Vorschau sind erforderlich.');
    const type = planFileType(file.buffer),
      size = previewSize(preview.buffer);
    if (
      !type ||
      !size ||
      !file.buffer.length ||
      file.buffer.length > MAX_PLAN_BYTES ||
      preview.buffer.length > MAX_PREVIEW_BYTES
    )
      throw new BadRequestException('Erlaubt: PDF/PNG/JPG bis 20 MB; PNG-Vorschau bis 8 MB und 4096 × 4096 Pixel.');
    if (type !== 'application/pdf' && dto.page !== 1) throw new BadRequestException('Bilder haben nur eine Seite.');
    return this.db.$transaction(async (tx) => {
      if (!(await tx.floor.findFirst({ where: { id: dto.floorId, tenantId: this.tid } })))
        throw new NotFoundException('Etage nicht gefunden.');
      return tx.floorPlan.create({
        data: {
          tenantId: this.tid,
          floorId: dto.floorId,
          name: dto.name.trim(),
          page: dto.page,
          contentType: type,
          fileName:
            Array.from(file.originalname)
              .map((c) => (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 || c === '/' || c === '\\' ? '_' : c))
              .join('')
              .slice(0, 255) || 'Plan',
          content: file.buffer.toString('base64'),
          preview: preview.buffer.toString('base64'),
          ...size,
        },
        select: metadata,
      });
    });
  }
  async saveAreas(id: number, dto: AreasDto) {
    const keys = dto.areas.map((a) => JSON.stringify([a.roomId, a.x, a.y, a.width, a.height]));
    if (dto.areas.some((a) => !validPlanArea(a)) || new Set(keys).size !== dto.areas.length)
      throw new BadRequestException(
        'Teilflächen müssen innerhalb des Plans liegen und dürfen nicht identisch doppelt zugeordnet werden.',
      );
    const roomIds = [...new Set(dto.areas.map((a) => a.roomId))];
    return this.db.$transaction(
      async (tx) => {
        const plan = await tx.floorPlan.findFirst({ where: { id, tenantId: this.tid }, select: metadata });
        if (!plan) throw new NotFoundException('Plan nicht gefunden.');
        const rooms = await tx.room.count({
          where: { id: { in: roomIds }, floorId: plan.floorId, tenantId: this.tid },
        });
        if (rooms !== roomIds.length)
          throw new BadRequestException('Alle Räume müssen zur Etage dieses Plans gehören.');
        const changed = await tx.floorPlan.updateMany({
          where: { id, tenantId: this.tid, updatedAt: new Date(dto.expectedUpdatedAt) },
          data: { updatedAt: new Date(Math.max(Date.now(), plan.updatedAt.getTime() + 1)) },
        });
        if (changed.count !== 1)
          throw new ConflictException('Der Plan wurde geändert. Neu laden und Zuordnungen vergleichen.');
        await tx.floorPlanArea.deleteMany({ where: { planId: id } });
        await tx.floorPlanArea.createMany({
          data: dto.areas.map((a) => ({
            planId: id,
            roomId: a.roomId,
            x: a.x,
            y: a.y,
            width: a.width,
            height: a.height,
          })),
        });
        return tx.floorPlan.findUniqueOrThrow({ where: { id }, select: metadata });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }
  async file(id: number, preview: boolean) {
    const p = await this.db.floorPlan.findFirst({
      where: { id, tenantId: this.tid },
      select: { fileName: true, content: !preview, preview, contentType: true },
    });
    if (!p) throw new NotFoundException('Plan nicht gefunden.');
    return {
      name: preview ? 'plan.png' : p.fileName,
      type: preview ? 'image/png' : 'application/octet-stream',
      bytes: Buffer.from((preview ? p.preview : p.content)!, 'base64'),
    };
  }
  async remove(id: number, dto: DeleteDto) {
    await this.detail(id);
    const result = await this.db.floorPlan.deleteMany({
      where: { id, tenantId: this.tid, updatedAt: new Date(dto.expectedUpdatedAt) },
    });
    if (!result.count) throw new ConflictException('Der Plan wurde geändert. Bitte neu laden.');
    return { id };
  }
}

@Controller('floor-plans')
@AuditObject('FloorPlan')
class FloorPlansController {
  constructor(private service: FloorPlansService) {}
  @Get('room/:roomId') forRoom(@Param('roomId', ParseIntPipe) id: number) {
    return this.service.forRoom(id);
  }
  @Get() list(@Query('buildingId', ParseIntPipe) id: number) {
    return this.service.list(id);
  }
  @Get(':id') detail(@Param('id', ParseIntPipe) id: number) {
    return this.service.detail(id);
  }
  @Post()
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'file', maxCount: 1 },
        { name: 'preview', maxCount: 1 },
      ],
      { limits: { fileSize: MAX_PLAN_BYTES, files: 2, fields: 3, fieldSize: 1024 } },
    ),
  )
  upload(@Body() dto: UploadDto, @UploadedFiles() files: { file?: UploadFile[]; preview?: UploadFile[] }) {
    return this.service.upload(dto, files);
  }
  @Put(':id/areas') @Roles(Role.ADMIN, Role.TECHNICIAN) save(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AreasDto,
  ) {
    return this.service.saveAreas(id, dto);
  }
  @Delete(':id') @Roles(Role.ADMIN) remove(@Param('id', ParseIntPipe) id: number, @Body() dto: DeleteDto) {
    return this.service.remove(id, dto);
  }
  @Get(':id/preview') async preview(@Param('id', ParseIntPipe) id: number, @Res({ passthrough: true }) res: Response) {
    return this.serve(id, true, res);
  }
  @Get(':id/file') async file(@Param('id', ParseIntPipe) id: number, @Res({ passthrough: true }) res: Response) {
    return this.serve(id, false, res);
  }
  private async serve(id: number, preview: boolean, res: Response) {
    const f = await this.service.file(id, preview);
    res.setHeader('Content-Type', f.type);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader(
      'Content-Disposition',
      `${preview ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
    );
    return new StreamableFile(f.bytes);
  }
}
@Module({ controllers: [FloorPlansController], providers: [FloorPlansService] })
export class FloorPlansModule {}
