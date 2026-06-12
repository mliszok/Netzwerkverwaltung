import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Gemeinsamer Service fuer die Standort-Hierarchie
 * Standort -> Gebaeude -> Etage -> Raum.
 */
@Injectable()
export class LocationsService {
  constructor(private prisma: PrismaService) {}

  // ---- Sites ----
  sites() {
    return this.prisma.site.findMany({
      orderBy: { name: 'asc' },
      include: { _count: { select: { buildings: true } } },
    });
  }

  async site(id: number) {
    const site = await this.prisma.site.findUnique({
      where: { id },
      include: { buildings: { orderBy: { name: 'asc' } } },
    });
    if (!site) throw new NotFoundException('Standort nicht gefunden');
    return site;
  }

  createSite(data: { name: string; address?: string }) {
    return this.prisma.site.create({ data });
  }

  updateSite(id: number, data: { name?: string; address?: string }) {
    return this.prisma.site.update({ where: { id }, data });
  }

  deleteSite(id: number) {
    return this.prisma.site.delete({ where: { id } });
  }

  // ---- Buildings ----
  buildings(siteId?: number) {
    return this.prisma.building.findMany({
      where: siteId ? { siteId } : undefined,
      orderBy: { name: 'asc' },
      include: { site: true, _count: { select: { floors: true } } },
    });
  }

  async building(id: number) {
    const b = await this.prisma.building.findUnique({
      where: { id },
      include: { site: true, floors: { orderBy: { level: 'asc' } } },
    });
    if (!b) throw new NotFoundException('Gebaeude nicht gefunden');
    return b;
  }

  createBuilding(data: { name: string; siteId: number }) {
    return this.prisma.building.create({ data });
  }

  updateBuilding(id: number, data: { name?: string; siteId?: number }) {
    return this.prisma.building.update({ where: { id }, data });
  }

  deleteBuilding(id: number) {
    return this.prisma.building.delete({ where: { id } });
  }

  // ---- Floors ----
  floors(buildingId?: number) {
    return this.prisma.floor.findMany({
      where: buildingId ? { buildingId } : undefined,
      orderBy: { level: 'asc' },
      include: { building: true, _count: { select: { rooms: true } } },
    });
  }

  async floor(id: number) {
    const f = await this.prisma.floor.findUnique({
      where: { id },
      include: { building: { include: { site: true } }, rooms: { orderBy: { name: 'asc' } } },
    });
    if (!f) throw new NotFoundException('Etage nicht gefunden');
    return f;
  }

  createFloor(data: { name: string; level?: number; buildingId: number }) {
    return this.prisma.floor.create({ data });
  }

  updateFloor(id: number, data: { name?: string; level?: number; buildingId?: number }) {
    return this.prisma.floor.update({ where: { id }, data });
  }

  deleteFloor(id: number) {
    return this.prisma.floor.delete({ where: { id } });
  }

  // ---- Rooms ----
  rooms(floorId?: number) {
    return this.prisma.room.findMany({
      where: floorId ? { floorId } : undefined,
      orderBy: { name: 'asc' },
      include: {
        floor: { include: { building: { include: { site: true } } } },
        _count: { select: { outlets: true, devices: true, racks: true } },
      },
    });
  }

  async room(id: number) {
    const r = await this.prisma.room.findUnique({
      where: { id },
      include: {
        floor: { include: { building: { include: { site: true } } } },
        racks: true,
        outlets: true,
        devices: true,
      },
    });
    if (!r) throw new NotFoundException('Raum nicht gefunden');
    return r;
  }

  createRoom(data: { name: string; description?: string; floorId: number }) {
    return this.prisma.room.create({ data });
  }

  updateRoom(id: number, data: { name?: string; description?: string; floorId?: number }) {
    return this.prisma.room.update({ where: { id }, data });
  }

  deleteRoom(id: number) {
    return this.prisma.room.delete({ where: { id } });
  }
}
