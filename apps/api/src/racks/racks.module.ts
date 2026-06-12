import { Module } from '@nestjs/common';
import {
  Body,
  Controller,
  Delete,
  Get,
  Injectable,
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

@Injectable()
class RacksService {
  constructor(private prisma: PrismaService) {}

  findAll(roomId?: number) {
    return this.prisma.rack.findMany({
      where: roomId ? { roomId } : undefined,
      orderBy: { name: 'asc' },
      include: {
        room: { include: { floor: { include: { building: { include: { site: true } } } } } },
        _count: { select: { switches: true, patchPanels: true } },
      },
    });
  }

  async findOne(id: number) {
    const rack = await this.prisma.rack.findUnique({
      where: { id },
      include: {
        room: { include: { floor: { include: { building: { include: { site: true } } } } } },
        switches: { orderBy: { rackPosition: 'asc' } },
        patchPanels: { orderBy: { rackPosition: 'asc' } },
      },
    });
    if (!rack) throw new NotFoundException('Rack nicht gefunden');
    return rack;
  }

  create(dto: CreateRackDto) { return this.prisma.rack.create({ data: dto }); }
  update(id: number, dto: UpdateRackDto) { return this.prisma.rack.update({ where: { id }, data: dto }); }
  remove(id: number) { return this.prisma.rack.delete({ where: { id } }); }
}

@Controller('racks')
class RacksController {
  constructor(private readonly svc: RacksService) {}

  @Get() findAll(@Query('roomId') roomId?: string) { return this.svc.findAll(roomId ? Number(roomId) : undefined); }
  @Get(':id') findOne(@Param('id', ParseIntPipe) id: number) { return this.svc.findOne(id); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post() create(@Body() dto: CreateRackDto) { return this.svc.create(dto); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id') update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateRackDto) { return this.svc.update(id, dto); }
  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) { return this.svc.remove(id); }
}

@Module({
  controllers: [RacksController],
  providers: [RacksService],
})
export class RacksModule {}
