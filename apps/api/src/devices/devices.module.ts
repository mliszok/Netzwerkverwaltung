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
import { DeviceType, Role } from '@prisma/client';
import { IsEnum, IsInt, IsOptional, IsString } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { Roles } from '../common/decorators/roles.decorator';

class CreateDeviceDto {
  @IsString() name: string;
  @IsOptional() @IsEnum(DeviceType) type?: DeviceType;
  @IsOptional() @IsString() ipAddress?: string;
  @IsOptional() @IsString() macAddress?: string;
  @IsOptional() @IsInt() roomId?: number;
  @IsOptional() @IsInt() outletId?: number;
}
class UpdateDeviceDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsEnum(DeviceType) type?: DeviceType;
  @IsOptional() @IsString() ipAddress?: string;
  @IsOptional() @IsString() macAddress?: string;
  @IsOptional() @IsInt() roomId?: number;
  @IsOptional() @IsInt() outletId?: number | null;
}

// Vollstaendige Verbindungskette ausgehend vom Endgeraet.
const deviceChainInclude = {
  room: { include: { floor: { include: { building: { include: { site: true } } } } } },
  outlet: {
    include: {
      patchPanelPort: {
        include: {
          patchPanel: true,
          switchPort: { include: { switch: { select: { id: true, hostname: true } }, vlan: true } },
        },
      },
    },
  },
};

@Injectable()
class DevicesService {
  constructor(private prisma: PrismaService) {}

  findAll(roomId?: number, type?: DeviceType) {
    return this.prisma.device.findMany({
      where: { roomId: roomId ?? undefined, type: type ?? undefined },
      orderBy: { name: 'asc' },
      include: { room: true, outlet: true },
    });
  }

  async findOne(id: number) {
    const device = await this.prisma.device.findUnique({ where: { id }, include: deviceChainInclude });
    if (!device) throw new NotFoundException('Geraet nicht gefunden');
    return device;
  }

  create(dto: CreateDeviceDto) { return this.prisma.device.create({ data: dto }); }
  update(id: number, dto: UpdateDeviceDto) { return this.prisma.device.update({ where: { id }, data: dto }); }
  remove(id: number) { return this.prisma.device.delete({ where: { id } }); }
}

@Controller('devices')
class DevicesController {
  constructor(private readonly svc: DevicesService) {}

  @Get() findAll(@Query('roomId') roomId?: string, @Query('type') type?: DeviceType) {
    return this.svc.findAll(roomId ? Number(roomId) : undefined, type);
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
