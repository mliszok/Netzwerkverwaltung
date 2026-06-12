import {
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
import { Role } from '@prisma/client';
import { IsInt, IsOptional, IsString } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { Roles } from '../common/decorators/roles.decorator';

class CreatePatchPanelDto {
  @IsString() name: string;
  @IsOptional() @IsInt() rackId?: number;
  @IsOptional() @IsInt() rackPosition?: number;
  @IsOptional() @IsInt() portCount?: number;
}
class UpdatePatchPanelDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsInt() rackId?: number;
  @IsOptional() @IsInt() rackPosition?: number;
}
class LinkPortDto {
  @IsOptional() @IsInt() outletId?: number | null;
}

const panelPortInclude = {
  switchPort: { include: { switch: { select: { id: true, hostname: true } }, vlan: true } },
  outlet: { include: { room: true, devices: true } },
};

@Injectable()
class PatchPanelsService {
  constructor(private prisma: PrismaService) {}

  findAll(rackId?: number) {
    return this.prisma.patchPanel.findMany({
      where: rackId ? { rackId } : undefined,
      orderBy: { name: 'asc' },
      include: { rack: true, _count: { select: { ports: true } } },
    });
  }

  async findOne(id: number) {
    const panel = await this.prisma.patchPanel.findUnique({
      where: { id },
      include: { rack: true, ports: { include: panelPortInclude, orderBy: { number: 'asc' } } },
    });
    if (!panel) throw new NotFoundException('Patchfeld nicht gefunden');
    return panel;
  }

  async create(dto: CreatePatchPanelDto) {
    const portCount = dto.portCount ?? 48;
    const panel = await this.prisma.patchPanel.create({ data: { ...dto, portCount } });
    await this.prisma.patchPanelPort.createMany({
      data: Array.from({ length: portCount }, (_, i) => ({ number: i + 1, patchPanelId: panel.id })),
    });
    return this.findOne(panel.id);
  }

  update(id: number, dto: UpdatePatchPanelDto) {
    return this.prisma.patchPanel.update({ where: { id }, data: dto });
  }

  remove(id: number) {
    return this.prisma.patchPanel.delete({ where: { id } });
  }

  /** Verknuepft einen Patchfeld-Port mit einer Datendose (oder loest die Verbindung). */
  linkPort(portId: number, dto: LinkPortDto) {
    return this.prisma.patchPanelPort.update({
      where: { id: portId },
      data: { outletId: dto.outletId ?? null },
      include: panelPortInclude,
    });
  }
}

@Controller('patchpanels')
class PatchPanelsController {
  constructor(private readonly svc: PatchPanelsService) {}

  @Get() findAll(@Query('rackId') rackId?: string) { return this.svc.findAll(rackId ? Number(rackId) : undefined); }
  @Get(':id') findOne(@Param('id', ParseIntPipe) id: number) { return this.svc.findOne(id); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post() create(@Body() dto: CreatePatchPanelDto) { return this.svc.create(dto); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id') update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdatePatchPanelDto) { return this.svc.update(id, dto); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch('ports/:portId/link')
  linkPort(@Param('portId', ParseIntPipe) portId: number, @Body() dto: LinkPortDto) { return this.svc.linkPort(portId, dto); }
  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) { return this.svc.remove(id); }
}

@Module({
  controllers: [PatchPanelsController],
  providers: [PatchPanelsService],
})
export class PatchPanelsModule {}
