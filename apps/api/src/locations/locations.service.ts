import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { floorChainInclude, roomChainInclude, switchRowSelect } from './location-chain.include';
import { outletDeviceSelect } from '../outlets/outlet-device.select';

/**
 * Gemeinsamer Service für die Standort-Hierarchie
 * Standort -> Gebäude -> Etage -> Raum. Alle Operationen sind auf den aktiven
 * Mandanten beschränkt.
 */
@Injectable()
export class LocationsService {
  constructor(
    private prisma: PrismaService,
    private tenant: TenantContext,
  ) {}

  private get tid() {
    return this.tenant.requireTenantId();
  }

  /**
   * Bereinigt eine Namensliste für Massen-Anlagen: trimmen, leere Einträge und
   * Dubletten innerhalb der Liste (ohne Groß-/Kleinschreibung) ablehnen. Die
   * Reihenfolge bleibt erhalten (wichtig für parallele Arrays wie `levels`).
   */
  private cleanNames(names: string[]): string[] {
    const cleaned = names.map((n) => n.trim());
    const seen = new Set<string>();
    cleaned.forEach((n, i) => {
      if (!n) throw new BadRequestException(`Eintrag ${i + 1} der Namensliste ist leer.`);
      const key = n.toLowerCase();
      if (seen.has(key)) throw new BadRequestException(`„${n}" kommt in der Liste mehrfach vor.`);
      seen.add(key);
    });
    return cleaned;
  }

  /** Bereits vorhandene Namen (ohne Groß-/Kleinschreibung) als 409 melden. */
  private assertNamesNew(names: string[], existing: { name: string }[], what: string, where: string) {
    const taken = new Set(existing.map((e) => e.name.trim().toLowerCase()));
    const dupes = names.filter((n) => taken.has(n.toLowerCase()));
    if (dupes.length) {
      throw new ConflictException(`${what} ${where} bereits vorhanden: ${dupes.join(', ')}.`);
    }
  }

  /**
   * Einzelprüfung für Anlegen, Umbenennen und Verschieben: Der Name darf im Ziel
   * (Gebäude bzw. Etage) noch nicht vorkommen – ohne Groß-/Kleinschreibung und
   * getrimmt, also strenger als der Unique-Index der Datenbank. `exceptId` nimmt
   * den bearbeiteten Datensatz selbst aus. Der Unique-Index fängt zusätzlich
   * gleichzeitige Anfragen ab (P2002 -> 409 im PrismaExceptionFilter).
   */
  private async assertFloorNameFree(buildingId: number, name: string, exceptId?: number) {
    const clash = await this.prisma.floor.findFirst({
      where: {
        buildingId,
        tenantId: this.tid,
        name: { equals: name.trim(), mode: 'insensitive' },
        ...(exceptId !== undefined ? { id: { not: exceptId } } : {}),
      },
      select: { name: true },
    });
    if (clash) {
      throw new ConflictException(`Eine Etage mit dem Namen „${clash.name}" existiert in diesem Gebäude bereits.`);
    }
  }

  private async assertRoomNameFree(floorId: number, name: string, exceptId?: number) {
    const clash = await this.prisma.room.findFirst({
      where: {
        floorId,
        tenantId: this.tid,
        name: { equals: name.trim(), mode: 'insensitive' },
        ...(exceptId !== undefined ? { id: { not: exceptId } } : {}),
      },
      select: { name: true },
    });
    if (clash) {
      throw new ConflictException(`Ein Raum mit dem Namen „${clash.name}" existiert auf dieser Etage bereits.`);
    }
  }

  // ---- Sites ----
  sites() {
    return this.prisma.site.findMany({
      where: { tenantId: this.tid },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: { _count: { select: { buildings: true } } },
    });
  }

  async site(id: number) {
    const site = await this.prisma.site.findFirst({
      where: { id, tenantId: this.tid },
      include: {
        buildings: {
          orderBy: { name: 'asc' },
          include: { _count: { select: { floors: true } } },
        },
      },
    });
    if (!site) throw new NotFoundException('Standort nicht gefunden');
    return site;
  }

  async createSite(data: { name: string; address?: string }) {
    // Neue Standorte ans Ende der manuellen Sortierung hängen.
    const max = await this.prisma.site.aggregate({
      where: { tenantId: this.tid },
      _max: { sortOrder: true },
    });
    return this.prisma.site.create({
      data: { ...data, tenantId: this.tid, sortOrder: (max._max.sortOrder ?? 0) + 1 },
    });
  }

  /** Setzt die Anzeigereihenfolge der Standorte gemäß der übergebenen ID-Liste. */
  async reorderSites(ids: number[]) {
    const tid = this.tid;
    const own = await this.prisma.site.findMany({ where: { tenantId: tid }, select: { id: true } });
    const ownIds = new Set(own.map((s) => s.id));
    const ops = ids
      .filter((id) => ownIds.has(id))
      .map((id, index) => this.prisma.site.update({ where: { id }, data: { sortOrder: index + 1 } }));
    if (ops.length) await this.prisma.$transaction(ops);
    return this.sites();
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
      include: {
        site: true,
        floors: {
          orderBy: { level: 'asc' },
          include: { _count: { select: { rooms: true } } },
        },
      },
    });
    if (!b) throw new NotFoundException('Gebäude nicht gefunden');
    return b;
  }

  async createBuilding(data: { name: string; siteId: number }) {
    await this.site(data.siteId); // Standort muss zum Mandanten gehören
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
      include: {
        ...floorChainInclude,
        rooms: {
          orderBy: { name: 'asc' },
          include: { _count: { select: { outlets: true, devices: true, racks: true } } },
        },
      },
    });
    if (!f) throw new NotFoundException('Etage nicht gefunden');
    return f;
  }

  async createFloor(data: { name: string; level?: number; buildingId: number }) {
    await this.building(data.buildingId);
    const name = data.name.trim();
    await this.assertFloorNameFree(data.buildingId, name);
    return this.prisma.floor.create({ data: { ...data, name, tenantId: this.tid } });
  }

  /**
   * Mehrere Etagen in einem Gebäude anlegen (Analyse 3.1: „Etagen EG–3. OG
   * anlegen"). `levels[i]` gehört zu `names[i]`; alles oder nichts.
   */
  async createFloors(dto: { buildingId: number; names: string[]; levels?: (number | null)[] }) {
    await this.building(dto.buildingId);
    const names = this.cleanNames(dto.names);
    const levels = dto.levels;
    if (levels !== undefined) {
      if (levels.length !== names.length) {
        throw new BadRequestException('„levels" muss genauso viele Einträge haben wie „names".');
      }
      if (levels.some((l) => l !== null && !Number.isInteger(l))) {
        throw new BadRequestException('„levels" darf nur ganze Zahlen oder null enthalten.');
      }
    }
    const existing = await this.prisma.floor.findMany({
      where: { buildingId: dto.buildingId, tenantId: this.tid },
      select: { name: true },
    });
    this.assertNamesNew(names, existing, 'Etagen', 'im Gebäude');
    const tenantId = this.tid;
    return this.prisma.$transaction(
      names.map((name, i) =>
        this.prisma.floor.create({
          data: { name, level: levels?.[i] ?? null, buildingId: dto.buildingId, tenantId },
        }),
      ),
    );
  }

  async updateFloor(id: number, data: { name?: string; level?: number; buildingId?: number }) {
    const current = await this.floor(id);
    if (data.buildingId !== undefined) await this.building(data.buildingId);
    const name = data.name?.trim();
    // Umbenennen ODER Verschieben in ein anderes Gebäude: Name muss im Ziel frei sein.
    if (name !== undefined || (data.buildingId !== undefined && data.buildingId !== current.buildingId)) {
      await this.assertFloorNameFree(data.buildingId ?? current.buildingId, name ?? current.name, id);
    }
    return this.prisma.floor.update({ where: { id }, data: { ...data, ...(name !== undefined ? { name } : {}) } });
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
        ...roomChainInclude,
        _count: { select: { outlets: true, devices: true, racks: true } },
      },
    });
  }

  async room(id: number) {
    const r = await this.prisma.room.findFirst({
      where: { id, tenantId: this.tid },
      include: {
        ...roomChainInclude,
        // Racks inkl. der darin montierten Switches/Patchfelder (für die Raum-Detailseite).
        // Switches bewusst nur als schlanke Zeile – keine SNMP-Spalten in Standort-Antworten.
        racks: {
          orderBy: { name: 'asc' },
          include: {
            switches: { orderBy: { hostname: 'asc' }, select: switchRowSelect },
            patchPanels: { orderBy: { name: 'asc' } },
          },
        },
        outlets: { orderBy: { label: 'asc' }, include: { devices: { select: outletDeviceSelect } } },
        devices: { orderBy: { name: 'asc' }, include: { equipmentProfile: { select: { type: { select: { name: true } } } } } },
      },
    });
    if (!r) throw new NotFoundException('Raum nicht gefunden');
    return r;
  }

  async createRoom(data: { name: string; description?: string; floorId: number }) {
    await this.floor(data.floorId);
    const name = data.name.trim();
    await this.assertRoomNameFree(data.floorId, name);
    return this.prisma.room.create({ data: { ...data, name, tenantId: this.tid } });
  }

  /** Mehrere Räume auf einer Etage anlegen; alles oder nichts. */
  async createRooms(dto: { floorId: number; names: string[] }) {
    await this.floor(dto.floorId);
    const names = this.cleanNames(dto.names);
    const existing = await this.prisma.room.findMany({
      where: { floorId: dto.floorId, tenantId: this.tid },
      select: { name: true },
    });
    this.assertNamesNew(names, existing, 'Räume', 'auf der Etage');
    const tenantId = this.tid;
    return this.prisma.$transaction(
      names.map((name) => this.prisma.room.create({ data: { name, floorId: dto.floorId, tenantId } })),
    );
  }

  async updateRoom(id: number, data: { name?: string; description?: string; floorId?: number }) {
    const current = await this.room(id);
    if (data.floorId !== undefined) await this.floor(data.floorId);
    const name = data.name?.trim();
    // Umbenennen ODER Verschieben auf eine andere Etage: Name muss im Ziel frei sein.
    if (name !== undefined || (data.floorId !== undefined && data.floorId !== current.floorId)) {
      await this.assertRoomNameFree(data.floorId ?? current.floorId, name ?? current.name, id);
    }
    return this.prisma.$transaction(async tx => {
      if (data.floorId !== undefined) await tx.floorPlanArea.deleteMany({ where: { roomId: id, plan: { floorId: { not: data.floorId } } } });
      return tx.room.update({ where: { id }, data: { ...data, ...(name !== undefined ? { name } : {}) } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async deleteRoom(id: number) {
    await this.room(id);
    return this.prisma.room.delete({ where: { id } });
  }
}
