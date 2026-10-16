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
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { DeviceStatus, DeviceType, Prisma, Role } from '@prisma/client';
import { assertPortAssignment } from '../common/port-status/port-assignment';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
  ValidateIf,
} from 'class-validator';
import { endpointType, withoutProfileInput, writeDeviceProfile, type DeviceProfileInput } from '../equipment/device-profiles';
import { PrismaService } from '../prisma/prisma.service';
import { Roles } from '../common/decorators/roles.decorator';
import { AuditObject } from '../common/decorators/audit-object.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { TenantFkService } from '../common/tenant/tenant-fk.service';
import { IsIpv4OrEmpty, IsMacOrEmpty } from '../common/validators/network.validator';
import { PortStatusService } from '../common/port-status/port-status.service';
import { roomWithChainInclude, roomListSelect } from '../locations/location-chain.include';
import { outletDeviceSelect } from '../outlets/outlet-device.select';
import { deviceNetworkEndpointsSelect, deviceOutletConnectionSelect, withDeviceConnection } from '../common/port-status/connection-status';

const NAME_MAX = 100;
const TEXT_MAX = 200;
/** Obergrenze für Massenänderungen je Aufruf. */
const BULK_MAX = 500;

class ReplaceDeviceDto {
  @IsOptional() @IsDateString() expectedUpdatedAt?: string;
  @IsOptional() @IsDateString() replacementUpdatedAt?: string;
  @IsInt() replacementId!: number;
  @IsOptional() @IsBoolean() transferIp?: boolean;
}
class CreateDeviceDto implements DeviceProfileInput {
  @ValidateIf((_, value) => value !== undefined) @IsBoolean() wiredConnectionExpected?: boolean;
  @IsOptional() @IsInt() equipmentTypeId?: number;
  @IsOptional() @IsObject() equipmentValues?: Record<string, unknown>;
  @IsOptional() @IsDateString() expectedProfileUpdatedAt?: string;
  @IsOptional() @IsInt() rackId?: number | null;
  @IsOptional() @IsInt() rackPosition?: number | null;
  @IsOptional() @IsInt() rackUnits?: number;
  @IsOptional() @IsString() mountMode?: string;

  @IsOptional() @IsInt() reservationId?: number;
  @IsString() @MaxLength(NAME_MAX) name!: string;
  @IsOptional() @IsEnum(DeviceType) type?: DeviceType;
  @IsOptional() @IsEnum(DeviceStatus) status?: DeviceStatus;
  @IsOptional() @IsString() @MaxLength(TEXT_MAX) @IsIpv4OrEmpty() ipAddress?: string;
  @IsOptional() @IsString() @MaxLength(TEXT_MAX) @IsMacOrEmpty() macAddress?: string;
  @IsOptional() @IsInt() roomId?: number;
  @IsOptional() @IsInt() outletId?: number;
  /** Bewusster Anschluss über eine Dose außerhalb des Geräteraums. Kein DB-Feld. */
  @IsOptional() @IsBoolean() keepRoom?: boolean;
  @IsOptional() @IsInt() portId?: number | null;
  // Lifecycle-/Inventar-Felder (alle optional)
  @IsOptional() @IsString() @MaxLength(TEXT_MAX) serialNumber?: string;
  @IsOptional() @IsDateString() commissionedAt?: string | null;
  @IsOptional() @IsDateString() decommissionedAt?: string | null;
  @IsOptional() @IsDateString() warrantyUntil?: string | null;
  @IsOptional() @IsInt() replacedById?: number | null;
}
class UpdateDeviceDto implements DeviceProfileInput {
  @ValidateIf((_, value) => value !== undefined) @IsBoolean() wiredConnectionExpected?: boolean;
  @IsOptional() @IsInt() equipmentTypeId?: number;
  @IsOptional() @IsObject() equipmentValues?: Record<string, unknown>;
  @IsOptional() @IsDateString() expectedProfileUpdatedAt?: string;
  @IsOptional() @IsInt() rackId?: number | null;
  @IsOptional() @IsInt() rackPosition?: number | null;
  @IsOptional() @IsInt() rackUnits?: number;
  @IsOptional() @IsString() mountMode?: string;

  @IsOptional() @IsDateString() expectedUpdatedAt?: string;
  @IsOptional() @IsString() @MaxLength(NAME_MAX) name?: string;
  @IsOptional() @IsEnum(DeviceType) type?: DeviceType;
  @IsOptional() @IsEnum(DeviceStatus) status?: DeviceStatus;
  @IsOptional() @IsString() @MaxLength(TEXT_MAX) @IsIpv4OrEmpty() ipAddress?: string;
  @IsOptional() @IsString() @MaxLength(TEXT_MAX) @IsMacOrEmpty() macAddress?: string;
  @IsOptional() @IsInt() roomId?: number;
  @IsOptional() @IsInt() outletId?: number | null;
  @IsOptional() @IsBoolean() keepRoom?: boolean;
  @IsOptional() @IsInt() portId?: number | null;
  @IsOptional() @IsString() @MaxLength(TEXT_MAX) serialNumber?: string;
  @IsOptional() @IsDateString() commissionedAt?: string | null;
  @IsOptional() @IsDateString() decommissionedAt?: string | null;
  @IsOptional() @IsDateString() warrantyUntil?: string | null;
  @IsOptional() @IsInt() replacedById?: number | null;
}

/** Felder, die per Massenänderung auf mehrere Geräte gleichzeitig gesetzt werden können. */
class BulkDeviceDataDto {
  @IsOptional() @IsInt() equipmentTypeId?: number;
  @IsOptional() @IsEnum(DeviceStatus) status?: DeviceStatus;
  @IsOptional() @IsEnum(DeviceType) type?: DeviceType;
  @IsOptional() @IsInt() roomId?: number | null;
  @IsOptional() @IsInt() outletId?: number | null;
}
class BulkUpdateDevicesDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(BULK_MAX) @IsInt({ each: true }) ids!: number[];
  @ValidateNested() @Type(() => BulkDeviceDataDto) data!: BulkDeviceDataDto;
}

// Schlanke Darstellung des direkten Switch-Ports (Liste und Detail).
const portSummarySelect = {
  id: true,
  name: true,
  switchId: true, linkActive: true, linkStatusAt: true,
  switch: { select: { id: true, hostname: true } },
} satisfies Prisma.PortSelect;


/**
 * Feldset der Geräteliste (GET /devices). Enthält alle Skalare, die Liste,
 * Suche, Sammelbearbeitung, QR-Etiketten, Bearbeiten-Dialog und die
 * Auswahlfelder (Verkabelung, Nachfolgegerät) lesen – aber weder Zeitstempel
 * noch Mandant noch vollständige Nachbar-Datensätze.
 */
const deviceListSelect = {
  equipmentProfile: { select: { id: true, typeId: true, type: true, values: true, updatedAt: true, rackId: true, rackPosition: true, rackUnits: true, endpoints: deviceNetworkEndpointsSelect } },
  id: true,
  updatedAt: true,
  name: true,
  type: true,
  status: true,
  wiredConnectionExpected: true,
  ipAddress: true,
  macAddress: true,
  roomId: true,
  outletId: true,
  portId: true,
  serialNumber: true,
  commissionedAt: true,
  decommissionedAt: true,
  warrantyUntil: true,
  replacedById: true,
  room: { select: roomListSelect },
  outlet: { select: { id: true, label: true, defective: true, roomId: true, devices: { select: outletDeviceSelect }, ...deviceOutletConnectionSelect } },
  // Direkter Switch-Port, damit direkt gepatchte Geräte in der Liste nicht „unverbunden" wirken.
  port: { select: portSummarySelect },
} satisfies Prisma.DeviceSelect;

// Vollständige Verbindungskette ausgehend vom Endgerät.
const deviceChainInclude = {
  equipmentProfile: { include: { type: true, rack: true, endpoints: deviceNetworkEndpointsSelect } },
  ...roomWithChainInclude,
  outlet: {
    include: {
      devices: { select: outletDeviceSelect },
      patchPanelPort: {
        include: {
          patchPanel: true,
          linkedPanelPort: { include: { patchPanel: true, switchPort: { include: { switch: { select: { id: true, hostname: true } }, vlan: true, taggedVlans: { include: { vlan: true } } } } } },
          linkedFromPanelPort: { include: { patchPanel: true, switchPort: { include: { switch: { select: { id: true, hostname: true } }, vlan: true, taggedVlans: { include: { vlan: true } } } } } },
          switchPort: {
            include: {
              switch: { select: { id: true, hostname: true } },
              vlan: true,
              taggedVlans: { include: { vlan: true } },
            },
          },
        },
      },
    },
  },
  // direkter Switch-Port-Anschluss (ohne Verkabelung)
  port: {
    include: {
      switch: { select: { id: true, hostname: true } },
      vlan: true,
      taggedVlans: { include: { vlan: true } },
    },
  },
  // Lifecycle: Nachfolgegerät bzw. Geräte, die dieses Gerät ersetzt hat.
  replacedBy: { select: { id: true, name: true, type: true, status: true } },
  replaces: { select: { id: true, name: true, type: true, status: true }, orderBy: { name: 'asc' as const } },
};

/** Liefert `undefined` für leer/nicht gesetzt, sonst den geprüften Enum-Wert (400 bei Unbekanntem). */
function parseEnumParam<T extends Record<string, string>>(
  e: T,
  value: string | undefined,
  name: string,
): T[keyof T] | undefined {
  if (value == null || value === '') return undefined;
  if (!Object.values(e).includes(value)) {
    throw new BadRequestException(`Ungültiger Wert für „${name}": ${value}. Erlaubt: ${Object.values(e).join(', ')}.`);
  }
  return value as T[keyof T];
}

@Injectable()
export class DevicesService {
  constructor(
    private prisma: PrismaService,
    private tenant: TenantContext,
    private fk: TenantFkService,
    private portStatus: PortStatusService,
  ) {}

  // Aktualisiert den abgeleiteten Status der Ports, die von einem Gerät
  // (direkt über portId oder über die Dose) betroffen sind.
  private async refreshPorts(d: { portId?: number | null; outletId?: number | null }) {
    await this.portStatus.recompute(d.portId);
    await this.portStatus.recomputeForOutlet(d.outletId);
  }

  async findAll(roomId?: number, type?: DeviceType, status?: DeviceStatus) {
    const devices = await this.prisma.device.findMany({
      where: {
        tenantId: this.tenant.requireTenantId(),
        roomId: roomId ?? undefined,
        type: type ?? undefined,
        status: status ?? undefined,
      },
      orderBy: { name: 'asc' },
      select: deviceListSelect,
    });
    return devices.map(withDeviceConnection);
  }

  async findOne(id: number) {
    const device = await this.prisma.device.findFirst({
      where: { id, tenantId: this.tenant.requireTenantId() },
      include: deviceChainInclude,
    });
    if (!device) throw new NotFoundException('Gerät nicht gefunden');
    return withDeviceConnection(device);
  }

  /**
   * Prüft einen direkt zuzuordnenden Switch-Port: Mandantenzugehörigkeit,
   * keine bestehende Patchkette (Port ist über ein Patchfeld verkabelt) und
   * kein anderes direkt angeschlossenes Gerät (Exklusivität, Analyse 3.9).
   * `selfId` ist das gerade bearbeitete Gerät – es darf „seinen" Port behalten.
   */
  private async assertPortFree(portId: number | null | undefined, tenantId: number, selfId?: number) {
    if (portId == null) return;
    const port = await this.prisma.port.findFirst({
      where: { id: portId, switch: { tenantId } },
      select: {
        id: true,
        name: true,
        switch: { select: { hostname: true } },
        patchPanelPort: { select: { number: true, patchPanel: { select: { name: true } } } },
        device: { select: { id: true, name: true } },
        linkedPortId: true,
        linkedFrom: { select: { id: true } },
      },
    });
    if (!port) throw new NotFoundException('Switch-Port nicht gefunden');
    const label = `${port.switch.hostname} ${port.name}`;
    if (port.linkedPortId || port.linkedFrom)
      throw new ConflictException(`Der Switch-Port ${label} ist bereits als Uplink verbunden.`);
    if (port.patchPanelPort) {
      throw new ConflictException(
        `Der Switch-Port ${label} ist bereits über Patchfeld „${port.patchPanelPort.patchPanel.name}" ` +
          `Port ${port.patchPanelPort.number} verkabelt. Ein direkt angeschlossenes Gerät ist dort nicht möglich.`,
      );
    }
    if (port.device && port.device.id !== selfId) {
      throw new ConflictException(`Am Switch-Port ${label} ist bereits das Gerät „${port.device.name}" angeschlossen.`);
    }
  }

  /**
   * Lädt eine Dose des Mandanten für eine Neu-Belegung. Eine als defekt
   * markierte Dose darf nicht neu belegt werden. Liefert die Dose (mit Raum),
   * damit der Geräte-Raum daraus übernommen werden kann.
   */
  private async loadUsableOutlet(outletId: number | null | undefined, tenantId: number, db: Prisma.TransactionClient | PrismaService = this.prisma) {
    if (outletId == null) return null;
    const outlet = await db.outlet.findFirst({
      where: { id: outletId, tenantId },
      select: { id: true, roomId: true, defective: true },
    });
    if (!outlet) throw new NotFoundException('Datendose nicht gefunden');
    if (outlet.defective) {
      throw new BadRequestException('Die Datendose ist als defekt markiert und kann nicht belegt werden.');
    }
    return outlet;
  }

  // Ein Gerät ist entweder über eine Dose ODER direkt am Switch-Port verbunden,
  // niemals beides gleichzeitig.
  private assertSingleConnection(portId: number | null, outletId: number | null) {
    if (portId != null && outletId != null) {
      throw new BadRequestException(
        'Ein Gerät kann nicht gleichzeitig an einer Dose und direkt an einem Switch-Port angeschlossen sein.',
      );
    }
  }

  // Das als Ersatz gewählte Nachfolgegerät muss zum Mandanten gehören und darf
  // nicht das Gerät selbst sein (Selbstreferenz).
  private async assertReplacedBy(
    replacedById: number | null | undefined,
    selfId: number | undefined,
    tenantId: number,
  ) {
    if (replacedById == null) return;
    if (selfId != null && replacedById === selfId) {
      throw new BadRequestException('Ein Gerät kann sich nicht selbst ersetzen.');
    }
    const target = await this.prisma.device.findFirst({ where: { id: replacedById, tenantId } });
    if (!target) throw new NotFoundException('Nachfolgegerät nicht gefunden');
  }

  // Wandelt die optionalen Datumsfelder (ISO-Strings vom Client) in Date-Werte
  // um; leere Strings/null werden zu null (Feld löschen), undefined bleibt unberührt.
  private toDeviceData<
    T extends {
      commissionedAt?: string | null;
      decommissionedAt?: string | null;
      warrantyUntil?: string | null;
    },
  >(dto: T) {
    const { commissionedAt, decommissionedAt, warrantyUntil, ...rest } = dto;
    const toDate = (v?: string | null) => (v == null || v === '' ? null : new Date(v));
    return {
      ...rest,
      ...(commissionedAt !== undefined ? { commissionedAt: toDate(commissionedAt) } : {}),
      ...(decommissionedAt !== undefined ? { decommissionedAt: toDate(decommissionedAt) } : {}),
      ...(warrantyUntil !== undefined ? { warrantyUntil: toDate(warrantyUntil) } : {}),
    };
  }

  async create(dto: CreateDeviceDto) {
    const tenantId = this.tenant.requireTenantId();
    this.assertSingleConnection(dto.portId ?? null, dto.outletId ?? null);
    await this.fk.assertRoom(dto.roomId);
    await this.assertPortFree(dto.portId, tenantId);
    await this.loadUsableOutlet(dto.outletId, tenantId);
    await this.assertReplacedBy(dto.replacedById, undefined, tenantId);
    const { reservationId, keepRoom, ...values } = withoutProfileInput(dto);
    const device = await this.prisma.$transaction(
      async (tx) => {
        const outlet = await this.loadUsableOutlet(dto.outletId, tenantId, tx);
        await assertPortAssignment(tx, dto.portId, tenantId, 'DEVICE');
        const reservation = reservationId
          ? await tx.ipReservation.findFirst({ where: { id: reservationId, tenantId } })
          : null;
        if (reservationId && !reservation) throw new NotFoundException('IP-Reservierung nicht gefunden');
        if (reservation && dto.ipAddress !== reservation.ipAddress)
          throw new ConflictException('Die Geräte-IP stimmt nicht mit der Reservierung überein.');
        if (reservation) {
          const occupied =
            (await tx.device.count({ where: { tenantId, ipAddress: reservation.ipAddress } })) +
            (await tx.switch.count({ where: { tenantId, managementIp: reservation.ipAddress } }));
          if (occupied) throw new ConflictException('Die reservierte IP-Adresse ist inzwischen belegt.');
        }
        const created = await tx.device.create({
          data: {
            ...this.toDeviceData(values),
            ...(outlet && !(keepRoom && dto.roomId != null) ? { roomId: outlet.roomId } : {}),
            tenantId,
          },
        });
        await writeDeviceProfile(tx, created, dto, true);
        if (reservation) await tx.ipReservation.delete({ where: { id: reservation.id } });
        return created;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    await this.refreshPorts(device);
    return this.findOne(device.id);
  }

  async update(id: number, dto: UpdateDeviceDto) {
    const { expectedUpdatedAt, keepRoom: requestedKeepRoom, ...values } = withoutProfileInput(dto);
    const before = await this.findOne(id);
    const tenantId = this.tenant.requireTenantId();
    // Effektive Anschlusswerte nach dem Update gegen Doppelanschluss prüfen.
    const effPort = dto.portId !== undefined ? dto.portId : before.portId;
    const effOutlet = dto.outletId !== undefined ? dto.outletId : before.outletId;
    // Eine bewusst gespeicherte externe Verbindung bei reinen Inventaränderungen
    // erhalten. Neue abweichende Raum-/Dosen-Kombinationen brauchen das Opt-in.
    const keepRoom = requestedKeepRoom === true || (requestedKeepRoom === undefined &&
      effOutlet === before.outletId && before.outlet != null && before.roomId != null &&
      before.roomId !== before.outlet.roomId && (dto.roomId === undefined || dto.roomId === before.roomId));
    if (!keepRoom && effOutlet != null && dto.roomId !== undefined) {
      const connected = await this.prisma.outlet.findFirst({ where: { id: effOutlet, tenantId }, select: { roomId: true } });
      if (connected && dto.roomId !== connected.roomId) throw new ConflictException('Der Raum wird aus der Datendose abgeleitet. Für den Umzug einen passenden Anschluss wählen oder die Verbindung trennen.');
    }
    this.assertSingleConnection(effPort, effOutlet);
    await this.fk.assertRoom(dto.roomId);
    await this.assertPortFree(dto.portId, tenantId, id);
    // Nur bei aktiver Neu-Zuordnung prüfen – bestehende Belegungen bleiben unberührt.
    if (dto.outletId != null) await this.loadUsableOutlet(dto.outletId, tenantId);
    await this.assertReplacedBy(dto.replacedById, id, tenantId);
    const updated = await this.prisma.$transaction(
      async (tx) => {
        const outlet = dto.outletId != null ? await this.loadUsableOutlet(dto.outletId, tenantId, tx) : effOutlet != null ? await tx.outlet.findFirst({ where: { id: effOutlet, tenantId }, select: { roomId: true } }) : null;
        if (!keepRoom && outlet && dto.roomId !== undefined && dto.roomId !== outlet.roomId) throw new ConflictException('Raum und Datendose passen nicht zusammen. Den Umzug erneut prüfen.');
        await assertPortAssignment(tx, effPort, tenantId, 'DEVICE', id);
        const current = await tx.device.findFirst({ where: { id, tenantId }, select: { updatedAt: true } });
        if (!current || current.updatedAt.toISOString() !== (expectedUpdatedAt ?? before.updatedAt.toISOString())) throw new ConflictException('Das Gerät wurde inzwischen geändert. Bitte den aktuellen Stand laden und die Änderungen vergleichen.');
        const saved = await tx.device.update({
          where: { id },
          data: { ...this.toDeviceData(values), ...(outlet && !keepRoom ? { roomId: outlet.roomId } : {}) },
        });
        await writeDeviceProfile(tx, saved, dto, false, before.type);
        return saved;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    // alte und neue Anschlussstellen aktualisieren
    await this.refreshPorts(before);
    await this.refreshPorts(updated);
    return this.findOne(updated.id);
  }

  /**
   * Massenänderung (Status/Typ/Raum/Dose) für bis zu BULK_MAX Geräte in einem
   * Schritt – ersetzt N parallele PATCHes aus dem Frontend (Teilfehler =
   * inkonsistenter Zustand). Alle IDs müssen zum Mandanten gehören.
   */
  async bulkUpdate(dto: BulkUpdateDevicesDto) {
    const tenantId = this.tenant.requireTenantId();
    const ids = [...new Set(dto.ids)];
    const { status, type, roomId, outletId, equipmentTypeId } = dto.data;
    if (status === undefined && type === undefined && equipmentTypeId === undefined && roomId === undefined && outletId === undefined) {
      throw new BadRequestException('Keine Änderung angegeben.');
    }

    const devices = await this.prisma.device.findMany({
      where: { id: { in: ids }, tenantId },
      select: { id: true, name: true, portId: true, outletId: true },
    });
    if (devices.length !== ids.length) {
      throw new NotFoundException('Mindestens ein Gerät wurde nicht gefunden.');
    }

    await this.fk.assertRoom(roomId);
    const outlet = await this.loadUsableOutlet(outletId, tenantId);
    if (roomId !== undefined && outletId === undefined) {
      const attached = await this.prisma.outlet.findMany({ where: { tenantId, id: { in: devices.flatMap(d => d.outletId == null ? [] : [d.outletId]) } }, select: { roomId: true } });
      if (attached.some(o => o.roomId !== roomId)) throw new ConflictException('Für angeschlossene Geräte muss der Zielraum zum Raum der Dose passen. Beim Umzug die Verbindung ausdrücklich trennen oder neu zuordnen.');
    }
    if (outletId != null) {
      // Dose und direkter Switch-Port schließen sich aus.
      const direct = devices.filter((d) => d.portId != null);
      if (direct.length) {
        throw new BadRequestException(
          `Direkt am Switch-Port angeschlossene Geräte können keiner Dose zugeordnet werden: ${direct.map((d) => d.name).join(', ')}.`,
        );
      }
    }

    const data: Prisma.DeviceUncheckedUpdateManyInput = {};
    if (status !== undefined) data.status = status;
    if (type !== undefined) data.type = type;
    if (roomId !== undefined) data.roomId = roomId;
    if (outletId !== undefined) data.outletId = outletId;
    // Raum der Dose gewinnt (kein Auseinanderdriften von Gerät und Dose).
    if (outlet) data.roomId = outlet.roomId;

    // Ein einzelnes updateMany ist atomar; die Transaktion hält den Rahmen für
    // spätere Erweiterungen (z.B. Verlauf je Gerät) offen.
    const res = await this.prisma.$transaction(async tx => {
      const current = await tx.device.findMany({ where: { id: { in: ids }, tenantId }, select: { portId: true, outletId: true } });
      if (current.length !== ids.length) throw new ConflictException('Die Auswahl wurde zwischenzeitlich geändert.');
      if (outletId != null && current.some(d => d.portId != null)) throw new ConflictException('Ein Gerät ist inzwischen direkt angeschlossen.');
      if (roomId !== undefined && outletId === undefined) {
        const connected = await tx.outlet.findMany({ where: { tenantId, id: { in: current.flatMap(d => d.outletId == null ? [] : [d.outletId]) } }, select: { roomId: true } });
        if (connected.some(o => o.roomId !== roomId)) throw new ConflictException('Zielraum und bestehender Anschluss passen nicht zusammen.');
      }
      const selectedOutlet = await this.loadUsableOutlet(outletId, tenantId, tx);
      if (selectedOutlet) data.roomId = selectedOutlet.roomId;
      if (equipmentTypeId !== undefined) await endpointType(tx, tenantId, DeviceType.OTHER, equipmentTypeId);
      const result = await tx.device.updateMany({ where: { id: { in: ids }, tenantId }, data });
      const saved = await tx.device.findMany({ where: { id: { in: ids }, tenantId } });
      for (const item of saved) await writeDeviceProfile(tx, item, { type, equipmentTypeId });
      return result;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    // Port-Status hinter alten und neuer Dose neu ableiten.
    if (outletId !== undefined) {
      const affected = new Set<number>();
      for (const d of devices) if (d.outletId != null) affected.add(d.outletId);
      if (outletId != null) affected.add(outletId);
      for (const oid of affected) await this.portStatus.recomputeForOutlet(oid);
    }
    return { updated: res.count, ids };
  }

  async replace(id: number, dto: ReplaceDeviceDto) {
    const tenantId = this.tenant.requireTenantId();
    if (id === dto.replacementId) throw new BadRequestException('Ein Gerät kann sich nicht selbst ersetzen.');
    const result = await this.prisma.$transaction(
      async (tx) => {
        const before = await tx.device.findFirst({ where: { id, tenantId } });
        const target = await tx.device.findFirst({ where: { id: dto.replacementId, tenantId } });
        if (!before || !target) throw new NotFoundException('Gerät nicht gefunden');
        if (dto.expectedUpdatedAt && before.updatedAt.toISOString() !== dto.expectedUpdatedAt || dto.replacementUpdatedAt && target.updatedAt.toISOString() !== dto.replacementUpdatedAt) throw new ConflictException('Ein Gerät wurde inzwischen geändert. Bitte den Tausch neu prüfen.');
        if (dto.transferIp && before.ipAddress) {
          if (target.ipAddress && target.ipAddress !== before.ipAddress) throw new ConflictException('Das Ersatzgerät besitzt bereits eine andere IP-Adresse. Vor dem Tausch bewusst bereinigen oder die IP-Übernahme deaktivieren.');
          const conflicts = await tx.device.count({ where: { tenantId, ipAddress: before.ipAddress, id: { notIn: [id, target.id] } } }) + await tx.switch.count({ where: { tenantId, managementIp: before.ipAddress } }) + await tx.ipReservation.count({ where: { tenantId, ipAddress: before.ipAddress } });
          if (conflicts) throw new ConflictException('Die zu übernehmende IP-Adresse ist zusätzlich belegt oder reserviert.');
        }
        if (
          before.replacedById ||
          target.replacedById ||
          target.portId ||
          target.outletId ||
          ['REPLACED', 'RETIRED'].includes(target.status)
        )
          throw new ConflictException(
            'Das Ersatzgerät muss verfügbar und ohne Anschluss sein. Bereits ersetzte Geräte können nicht erneut getauscht werden.',
          );
        if (before.portId) await assertPortAssignment(tx, before.portId, tenantId, 'DEVICE', id);
        await tx.device.update({
          where: { id },
          data: {
            portId: null,
            outletId: null,
            status: DeviceStatus.REPLACED,
            decommissionedAt: new Date(),
            replacedById: target.id,
            ...(dto.transferIp ? { ipAddress: null } : {}),
          },
        });
        const after = await tx.device.update({
          where: { id: target.id },
          data: {
            portId: before.portId,
            outletId: before.outletId,
            roomId: before.roomId,
            status: DeviceStatus.ACTIVE,
            commissionedAt: target.commissionedAt ?? new Date(),
            ...(dto.transferIp ? { ipAddress: before.ipAddress } : {}),
          },
        });
        return { before, after };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    await this.refreshPorts(result.before);
    await this.refreshPorts(result.after);
    return this.findOne(result.after.id);
  }

  async remove(id: number) {
    const before = await this.findOne(id);
    await this.prisma.device.delete({ where: { id } });
    await this.refreshPorts(before);
    return { success: true };
  }
}

@Controller('devices')
@AuditObject('Devices')
class DevicesController {
  constructor(private readonly svc: DevicesService) {}

  @Get() findAll(
    @Query('roomId', new ParseIntPipe({ optional: true })) roomId?: number,
    @Query('type') type?: string,
    @Query('status') status?: string,
  ) {
    return this.svc.findAll(
      roomId,
      parseEnumParam(DeviceType, type, 'type'),
      parseEnumParam(DeviceStatus, status, 'status'),
    );
  }
  // Vor ':id' deklarieren, damit /devices/bulk nicht als ID interpretiert wird.
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Patch('bulk')
  @AuditObject('Devices', { idFrom: (ctx) => (ctx.req.body as BulkUpdateDevicesDto | undefined)?.ids ?? [] })
  bulkUpdate(@Body() dto: BulkUpdateDevicesDto) {
    return this.svc.bulkUpdate(dto);
  }
  @Get(':id') findOne(@Param('id', ParseIntPipe) id: number) {
    return this.svc.findOne(id);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post() create(@Body() dto: CreateDeviceDto) {
    return this.svc.create(dto);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id') update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateDeviceDto,
  ) {
    return this.svc.update(id, dto);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Post(':id/replace')
  @AuditObject('Devices', {
    idFrom: (ctx) => [Number(ctx.req.params?.id), Number((ctx.req.body as ReplaceDeviceDto).replacementId)],
  })
  replace(@Param('id', ParseIntPipe) id: number, @Body() dto: ReplaceDeviceDto) {
    return this.svc.replace(id, dto);
  }
  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.remove(id);
  }
}

@Module({
  controllers: [DevicesController],
  providers: [DevicesService],
  exports: [DevicesService],
})
export class DevicesModule {}
