import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { TenantContext } from '../common/tenant/tenant-context.service';

/**
 * Gemeinsamer Service fuer die Standort-Hierarchie
 * Standort -> Gebaeude -> Etage -> Raum. Alle Operationen sind auf den aktiven
 * Mandanten beschraenkt.
 */
@Injectable()
export class LocationsService {
  constructor(private prisma: PrismaService, private tenant: TenantContext) {}

  private get tid() {
    return this.tenant.requireTenantId();
  }

  // ---- Sites ----
  sites() {
    return this.prisma.site.findMany({
      where: { tenantId: this.tid },
      orderBy: { name: 'asc' },
      include: { _count: { select: { buildings: true } } },
    });
  }

  async site(id: number) {
    const site = await this.prisma.site.findFirst({
      where: { id, tenantId: this.tid },
      include: { buildings: { orderBy: { name: 'asc' } } },
    });
    if (!site) throw new NotFoundException('Standort nicht gefunden');
    return site;
  }

  createSite(data: { name: string; address?: string }) {
    return this.prisma.site.create({ data: { ...data, tenantId: this.tid } });
  }

  async updateSite(id: number, data: { name?: string; address?: string }) {
    await this.site(id);
    return this.prisma.site.update({ where: { id }, data });
  }

  async deleteSite(id: number) {
    await this.site(id);
    return this.prisma.site.delete({ where: { id } });
  }

  // ---- Buildings ----
  buildings(siteId?: number) {
    return this.prisma.building.findMany({
      where: { tenantId: this.tid, siteId: siteId ?? undefined },
      orderBy: { name: 'asc' },
      include: { site: true, _count: { select: { floors: true } } },
    });
  }

  async building(id: number) {
    const b = await this.prisma.building.findFirst({
      where: { id, tenantId: this.tid },
      include: { site: true, floors: { orderBy: { level: 'asc' } } },
    });
    if (!b) throw new NotFoundException('Gebaeude nicht gefunden');
    return b;
  }

  async createBuilding(data: { name: string; siteId: number }) {
    await this.site(data.siteId); // Standort muss zum Mandanten gehoeren
    return this.prisma.building.create({ data: { ...data, tenantId: this.tid } });
  }

  async updateBuilding(id: number, data: { name?: string; siteId?: number }) {
    await this.building(id);
    if (data.siteId !== undefined) await this.site(data.siteId);
    return this.prisma.building.update({ where: { id }, data });
  }

  async deleteBuilding(id: number) {
    await this.building(id);
    return this.prisma.building.delete({ where: { id } });
  }

  // ---- Floors ----
  floors(buildingId?: number) {
    return this.prisma.floor.findMany({
      where: { tenantId: this.tid, buildingId: buildingId ?? undefined },
      orderBy: { level: 'asc' },
      include: { building: true, _count: { select: { rooms: true } } },
    });
  }

  async floor(id: number) {
    const f = await this.prisma.floor.findFirst({
      where: { id, tenantId: this.tid },
      include: { building: { include: { site: true } }, rooms: { orderBy: { name: 'asc' } } },
    });
    if (!f) throw new NotFoundException('Etage nicht gefunden');
    return f;
  }

  async createFloor(data: { name: string; level?: number; buildingId: number }) {
    await this.building(data.buildingId);
    return this.prisma.floor.create({ data: { ...data, tenantId: this.tid } });
  }

  async updateFloor(id: number, data: { name?: string; level?: number; buildingId?: number }) {
    await this.floor(id);
    if (data.buildingId !== undefined) await this.building(data.buildingId);
    return this.prisma.floor.update({ where: { id }, data });
  }

  async deleteFloor(id: number) {
    await this.floor(id);
    return this.prisma.floor.delete({ where: { id } });
  }

  // ---- Rooms ----
  rooms(floorId?: number) {
    return this.prisma.room.findMany({
      where: { tenantId: this.tid, floorId: floorId ?? undefined },
      orderBy: { name: 'asc' },
      include: {
        floor: { include: { building: { include: { site: true } } } },
        _count: { select: { outlets: true, devices: true, racks: true } },
      },
    });
  }

  async room(id: number) {
    const r = await this.prisma.room.findFirst({
      where: { id, tenantId: this.tid },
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

  async createRoom(data: { name: string; description?: string; floorId: number }) {
    await this.floor(data.floorId);
    return this.prisma.room.create({ data: { ...data, tenantId: this.tid } });
  }

  async updateRoom(id: number, data: { name?: string; description?: string; floorId?: number }) {
    await this.room(id);
    if (data.floorId !== undefined) await this.floor(data.floorId);
    return this.prisma.room.update({ where: { id }, data });
  }

  async deleteRoom(id: number) {
    await this.room(id);
    return this.prisma.room.delete({ where: { id } });
  }
}
