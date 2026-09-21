import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { AuditObject } from '../common/decorators/audit-object.decorator';
import { LocationsService } from './locations.service';
import {
  BulkCreateFloorsDto,
  BulkCreateRoomsDto,
  CreateBuildingDto,
  CreateFloorDto,
  CreateRoomDto,
  CreateSiteDto,
  ReorderSitesDto,
  UpdateBuildingDto,
  UpdateFloorDto,
  UpdateRoomDto,
  UpdateSiteDto,
} from './dto';

const WRITE = [Role.ADMIN, Role.TECHNICIAN];

// Audit-IDs für Massen-Anlagen: ein Eintrag je angelegtem Objekt.
const idsFromResult = (ctx: { result: unknown }) =>
  Array.isArray(ctx.result) ? (ctx.result as { id: number }[]).map((r) => r.id) : [];

// Audit-Objekttyp festgeschrieben (= bisher aus dem Klassennamen abgeleitet) – nicht umbenennen.
@AuditObject('Sites')
@Controller('sites')
export class SitesController {
  constructor(private readonly svc: LocationsService) {}

  @Get() findAll() {
    return this.svc.sites();
  }
  // Vor ':id' deklarieren, damit /sites/reorder nicht als ID interpretiert wird.
  // Audit: die Antwort ist eine Liste ohne `id`, daher IDs aus dem Body ableiten.
  @Roles(...WRITE)
  @Patch('reorder')
  @AuditObject('Sites', { idFrom: (ctx) => (ctx.req.body as ReorderSitesDto | undefined)?.ids ?? [] })
  reorder(@Body() dto: ReorderSitesDto) {
    return this.svc.reorderSites(dto.ids);
  }
  @Get(':id') findOne(@Param('id', ParseIntPipe) id: number) {
    return this.svc.site(id);
  }
  @Roles(...WRITE) @Post() create(@Body() dto: CreateSiteDto) {
    return this.svc.createSite(dto);
  }
  @Roles(...WRITE) @Patch(':id') update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateSiteDto) {
    return this.svc.updateSite(id, dto);
  }
  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.deleteSite(id);
  }
}

// Audit-Objekttyp festgeschrieben (= bisher aus dem Klassennamen abgeleitet) – nicht umbenennen.
@AuditObject('Buildings')
@Controller('buildings')
export class BuildingsController {
  constructor(private readonly svc: LocationsService) {}

  @Get() findAll(@Query('siteId', new ParseIntPipe({ optional: true })) siteId?: number) {
    return this.svc.buildings(siteId);
  }
  @Get(':id') findOne(@Param('id', ParseIntPipe) id: number) {
    return this.svc.building(id);
  }
  @Roles(...WRITE) @Post() create(@Body() dto: CreateBuildingDto) {
    return this.svc.createBuilding(dto);
  }
  @Roles(...WRITE) @Patch(':id') update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateBuildingDto) {
    return this.svc.updateBuilding(id, dto);
  }
  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.deleteBuilding(id);
  }
}

// Audit-Objekttyp festgeschrieben (= bisher aus dem Klassennamen abgeleitet) – nicht umbenennen.
@AuditObject('Floors')
@Controller('floors')
export class FloorsController {
  constructor(private readonly svc: LocationsService) {}

  @Get() findAll(@Query('buildingId', new ParseIntPipe({ optional: true })) buildingId?: number) {
    return this.svc.floors(buildingId);
  }
  @Roles(...WRITE)
  @Post('bulk')
  @AuditObject('Floors', { idFrom: idsFromResult })
  createMany(@Body() dto: BulkCreateFloorsDto) {
    return this.svc.createFloors(dto);
  }
  @Get(':id') findOne(@Param('id', ParseIntPipe) id: number) {
    return this.svc.floor(id);
  }
  @Roles(...WRITE) @Post() create(@Body() dto: CreateFloorDto) {
    return this.svc.createFloor(dto);
  }
  @Roles(...WRITE) @Patch(':id') update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateFloorDto) {
    return this.svc.updateFloor(id, dto);
  }
  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.deleteFloor(id);
  }
}

// Audit-Objekttyp festgeschrieben (= bisher aus dem Klassennamen abgeleitet) – nicht umbenennen.
@AuditObject('Rooms')
@Controller('rooms')
export class RoomsController {
  constructor(private readonly svc: LocationsService) {}

  @Get() findAll(@Query('floorId', new ParseIntPipe({ optional: true })) floorId?: number) {
    return this.svc.rooms(floorId);
  }
  @Roles(...WRITE)
  @Post('bulk')
  @AuditObject('Rooms', { idFrom: idsFromResult })
  createMany(@Body() dto: BulkCreateRoomsDto) {
    return this.svc.createRooms(dto);
  }
  @Get(':id') findOne(@Param('id', ParseIntPipe) id: number) {
    return this.svc.room(id);
  }
  @Roles(...WRITE) @Post() create(@Body() dto: CreateRoomDto) {
    return this.svc.createRoom(dto);
  }
  @Roles(...WRITE) @Patch(':id') update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateRoomDto) {
    return this.svc.updateRoom(id, dto);
  }
  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.deleteRoom(id);
  }
}
