import { syncEndpointGroups } from './endpoint-groups';
import { isDeepStrictEqual } from 'node:util';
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
  Res,
  Query,
} from '@nestjs/common';
import { DeviceStatus, NodeKind, PortMedium, PortMode, PortStatus, Prisma, Role } from '@prisma/client';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { Roles } from '../common/decorators/roles.decorator';
import { AuditAction } from '../common/decorators/audit-action.decorator';
import type { Response } from 'express';
import { contentType, render, type ExportReport } from '../export/export.formatters';
import { AuditObject, type AuditIdContext } from '../common/decorators/audit-object.decorator';
import { assertRackPositionFree } from '../racks/rack-layout';
import { applyPortPattern, isValidPortPattern } from '../switches/port-naming';
import {
  CONNECTORS,
  EMPTY_CAPABILITIES,
  ENDPOINT_CATEGORIES,
  EQUIPMENT_PRESETS,
  FIELD_CATALOG,
  TARGETS,
  type EquipmentField,
} from './catalog';
import {
  capabilities,
  defaultsFor,
  definitionErrors,
  isRecord,
  referenceValues,
  valueErrors,
  type Values,
} from './validation';
import { connectionError, endpointErrors } from './endpoints';
import { DEVICE_TYPE_KEYS, deviceTypeForKey, writeDeviceProfile } from './device-profiles';
import { equipmentTransactionError } from './transaction-conflict';

class TypeDto {
  @IsString() @MaxLength(100) name!: string;
  @IsString() @IsIn(TARGETS) target!: string;
  @IsString() icon!: string;
  @IsString() color!: string;
  @IsArray() fields!: EquipmentField[];
  @IsObject() capabilities!: Values;
  @IsOptional() @IsBoolean() archived?: boolean;
  @IsOptional() @IsDateString() expectedUpdatedAt?: string;
}
class EquipmentDto {
  @IsInt() typeId!: number;
  @IsObject() values!: Values;
  @IsOptional() @IsInt() roomId?: number | null;
  @IsOptional() @IsInt() rackId?: number | null;
  @IsOptional() @IsInt() rackPosition?: number | null;
  @IsOptional() @IsDateString() expectedUpdatedAt?: string;
  @IsOptional() @IsDateString() expectedObjectUpdatedAt?: string;
}
class PlacementDto {
  @IsOptional() @IsInt() rackId?: number | null;
  @IsOptional() @IsInt() roomId?: number | null;
  @IsOptional() @IsInt() rackPosition?: number | null;
  @IsInt() rackUnits!: number;
  @IsString() @IsIn(['HE-belegend', 'Seitlich / 0U', 'Wandmontage', 'Freistehend', 'Virtuell']) mountMode!: string;
  @IsDateString() expectedUpdatedAt!: string;
  @IsDateString() expectedObjectUpdatedAt!: string;
}
class EndpointDto {
  @IsString() @MaxLength(100) name!: string;
  @IsString() @IsIn(ENDPOINT_CATEGORIES) category!: string;
  @IsString() @MaxLength(100) connector!: string;
  @IsString() @MaxLength(100) role!: string;
  @IsString() @IsIn(['INPUT', 'OUTPUT', 'BIDIRECTIONAL']) direction!: string;
  @IsObject() attributes!: Values;
  @IsOptional() @IsDateString() expectedUpdatedAt?: string;
}
class ConnectionDto {
  @IsInt() aId!: number;
  @IsInt() bId!: number;
  @IsOptional() @IsString() @MaxLength(200) cableId?: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}
const json = (v: unknown) => v as Prisma.InputJsonValue;
const asValues = (v: unknown): Values => (isRecord(v) ? v : {});
const transactionOptions = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000 };
const profileAuditId = ({ req }: AuditIdContext) => req.params?.id;
const connectionAuditIds = ({ result }: AuditIdContext) =>
  isRecord(result) && Array.isArray(result.profileIds)
    ? result.profileIds.filter((id): id is number => typeof id === 'number')
    : [];
const roomInclude = { floor: { include: { building: { include: { site: true } } } } } as const;
const includes = {
  type: true,
  switch: {
    include: { rack: { include: { room: { include: roomInclude } } }, ports: { select: { medium: true, name: true } } },
  },
  rackDevice: { include: { rack: { include: { room: { include: roomInclude } } }, category: true } },
  device: { include: { room: { include: roomInclude } } },
  rack: { include: { room: { include: roomInclude } } },
  room: { include: { floor: { include: { building: { include: { site: true } } } } } },
} satisfies Prisma.EquipmentProfileInclude;
type Profile = Prisma.EquipmentProfileGetPayload<{ include: typeof includes }>;
type Tx = Prisma.TransactionClient;

@Injectable()
export class EquipmentService {
  constructor(
    private db: PrismaService,
    private tenant: TenantContext,
  ) {}
  private transaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.$transaction(work, transactionOptions).catch(equipmentTransactionError);
  }
  private get tid() {
    return this.tenant.requireTenantId();
  }
  async initialize() {
    const tenantId = this.tid;
    await this.db.equipmentTypeDefinition.createMany({
      data: EQUIPMENT_PRESETS.map((p) => ({
        ...p,
        tenantId,
        fields: json(p.fields),
        capabilities: json(p.capabilities),
        builtin: true,
        archived: ['rack-server', 'rack-storage'].includes(p.key),
      })),
      skipDuplicates: true,
    });
    const types = await this.db.equipmentTypeDefinition.findMany({ where: { tenantId } });
    const typeId = (key: string) => types.find((t) => t.key === key)!.id;
    const [nodes, racks, devices] = await Promise.all([
      this.db.switch.findMany({ where: { tenantId, equipmentProfile: null }, include: { rack: true } }),
      this.db.rackDevice.findMany({
        where: { tenantId, equipmentProfile: null },
        include: { rack: true, category: true },
      }),
      this.db.device.findMany({ where: { tenantId, equipmentProfile: null } }),
    ]);
    const data: Prisma.EquipmentProfileCreateManyInput[] = [
      ...nodes.map((s) => ({
        tenantId,
        typeId: typeId(s.kind === 'SD_RED' ? 'sd-red' : 'switch'),
        switchId: s.id,
        roomId: s.rack?.roomId,
        values: {},
      })),
      ...racks.map((d) => ({
        tenantId,
        typeId: typeId(
          /usv|ups/i.test(d.category.name)
            ? 'ups'
            : /kvm/i.test(d.category.name)
              ? 'kvm'
              : /pdu|stromleiste/i.test(d.category.name)
                ? 'pdu'
                : 'other',
        ),
        rackDeviceId: d.id,
        roomId: d.rack?.roomId,
        values: { mountMode: d.rackUnits === 0 ? 'Seitlich / 0U' : 'HE-belegend' },
      })),
      ...devices.map((d) => ({
        tenantId,
        typeId: typeId(DEVICE_TYPE_KEYS[d.type]),
        deviceId: d.id,
        roomId: d.roomId,
        values: { mountMode: 'Freistehend' },
      })),
    ];
    // OTHER-Vorlage für Alt-Endgeräte in ihrem bestehenden Erfassungsbereich erhalten.
    // Ein leeres Upsert-Update wird von Prisma als Lesen + Schreiben emuliert.
    // Parallele erste Katalogabrufe würden um denselben Schlüssel konkurrieren
    // und zusätzlich mehrere Verbindungen pro Request für Transaktionen belegen.
    await this.db.equipmentTypeDefinition.createMany({
      data: [
        {
          tenantId,
          key: 'legacy-device',
          name: 'Endgerät',
          target: 'device',
          icon: 'equipment',
          color: '#607d8b',
          builtin: true,
          archived: true,
          fields: json(EQUIPMENT_PRESETS.find((p) => p.key === 'other')!.fields),
          capabilities: json(EMPTY_CAPABILITIES),
        },
      ],
      skipDuplicates: true,
    });
    const legacyDeviceType = await this.db.equipmentTypeDefinition.findUniqueOrThrow({
      where: { tenantId_key: { tenantId, key: 'legacy-device' } },
    });
    for (const row of data)
      if (row.deviceId && types.find((t) => t.id === row.typeId)?.target !== 'device') row.typeId = legacyDeviceType.id;
    if (data.length) await this.db.equipmentProfile.createMany({ data, skipDuplicates: true });
    // Den bisherigen Sammeltyp nur dort präzisieren, wo der feste Standardtyp bekannt ist.
    if (!legacyDeviceType.archived)
      await this.db.equipmentTypeDefinition.updateMany({
        where: { id: legacyDeviceType.id, archived: false },
        data: { archived: true },
      });
    if (
      legacyDeviceType.name === 'Endgerät' &&
      isDeepStrictEqual(
        legacyDeviceType.fields,
        JSON.parse(JSON.stringify(EQUIPMENT_PRESETS.find((preset) => preset.key === 'other')!.fields)),
      )
    ) {
      const legacy = await this.db.equipmentProfile.findMany({
        where: { tenantId, typeId: legacyDeviceType.id, deviceId: { not: null } },
        select: { id: true, device: { select: { type: true } } },
      });
      for (const entry of legacy)
        if (entry.device)
          await this.db.equipmentProfile.updateMany({
            where: { id: entry.id, typeId: legacyDeviceType.id },
            data: { typeId: typeId(DEVICE_TYPE_KEYS[entry.device.type]) },
          });
    }
  }
  async types() {
    await this.initialize();
    return this.db.equipmentTypeDefinition.findMany({
      where: { tenantId: this.tid },
      orderBy: [{ archived: 'asc' }, { name: 'asc' }],
      include: { _count: { select: { profiles: true } } },
    });
  }
  async saveType(dto: TypeDto, id?: number) {
    const errors = definitionErrors(dto);
    if (errors.length) throw new BadRequestException(errors.join(' '));
    return this.transaction(async (tx) => {
      const old = id
        ? await tx.equipmentTypeDefinition.findFirst({
            where: { id, tenantId: this.tid },
            include: { _count: { select: { profiles: true } } },
          })
        : null;
      if (id && !old) throw new NotFoundException('Gerätetyp nicht gefunden.');
      if (old && (!dto.expectedUpdatedAt || new Date(dto.expectedUpdatedAt).getTime() !== old.updatedAt.getTime()))
        throw new ConflictException('Vorlage wurde geändert. Neu laden und vergleichen.');
      if (old && old.target !== dto.target && old._count.profiles)
        throw new BadRequestException('Erfassungsbereich eines verwendeten Typs kann nicht geändert werden.');
      if (
        old &&
        capabilities(old.capabilities).vlans &&
        !capabilities(dto.capabilities).vlans &&
        (await tx.port.count({
          where: {
            switch: { equipmentProfile: { typeId: old.id } },
            OR: [{ vlanId: { not: null } }, { taggedVlans: { some: {} } }],
          },
        }))
      )
        throw new ConflictException('Vorhandene VLAN-Zuordnungen zuerst lösen, bevor die Funktion deaktiviert wird.');
      const fields = [...dto.fields];
      for (const prior of (old?.fields ?? []) as unknown as EquipmentField[]) {
        const next = fields.find((f) => f.key === prior.key);
        if (
          next &&
          old?._count.profiles &&
          (next.kind !== prior.kind ||
            next.binding !== prior.binding ||
            JSON.stringify(next.columns?.map((c) => [c.key, c.kind])) !==
              JSON.stringify(prior.columns?.map((c) => [c.key, c.kind])))
        )
          throw new BadRequestException(
            `Feld „${prior.label}“ wird verwendet. Datentyp erhalten oder ein neues Feld hinzufügen.`,
          );
        if (!next) fields.push({ ...prior, archived: true });
      }
      const data = {
        name: dto.name.trim(),
        target: dto.target,
        icon: dto.icon,
        color: dto.color,
        fields: json(fields),
        capabilities: json(dto.capabilities),
        archived: dto.archived ?? false,
      };
      if (old)
        return tx.equipmentTypeDefinition.update({
          where: { id: old.id },
          data: { ...data, updatedAt: new Date(Math.max(Date.now(), old.updatedAt.getTime() + 1)) },
        });
      return tx.equipmentTypeDefinition.create({
        data: { ...data, tenantId: this.tid, key: 'custom-' + crypto.randomUUID() },
      });
    });
  }
  async removeType(id: number) {
    return this.transaction(async (tx) => {
      const type = await tx.equipmentTypeDefinition.findFirst({
        where: { id, tenantId: this.tid },
        include: { _count: { select: { profiles: true } } },
      });
      if (!type) throw new NotFoundException('Gerätetyp nicht gefunden.');
      if (type.builtin || type._count.profiles)
        throw new BadRequestException('Vorlagen in Benutzung und Standardvorlagen bitte deaktivieren statt löschen.');
      return tx.equipmentTypeDefinition.delete({ where: { id } });
    });
  }
  private async own(id: number, tx: Tx = this.db) {
    const p = await tx.equipmentProfile.findFirst({ where: { id, tenantId: this.tid }, include: includes });
    if (!p) throw new NotFoundException('Gerät nicht gefunden.');
    return p;
  }
  private view(p: Profile) {
    const object = p.switch ?? p.rackDevice ?? p.device!;
    const stored = asValues(p.values);
    const common = {
      hostname: object.hostname ?? '',
      vendor: object.vendor ?? '',
      model: object.model ?? '',
      firmware: object.firmware ?? '',
      serialNumber: object.serialNumber ?? '',
      macAddress: p.device ? (p.device.macAddress ?? '') : (stored.macAddress ?? ''),
    };
    const values: Values = {
      ...defaultsFor(p.type.fields as unknown as EquipmentField[]),
      ...stored,
      ...common,
      name: p.switch ? p.switch.displayName || p.switch.hostname : (p.rackDevice?.name ?? p.device!.name),
      managementIp: p.switch?.managementIp ?? p.rackDevice?.managementIp ?? p.device?.ipAddress ?? '',
      rackUnits:
        p.switch?.rackUnits ?? p.rackDevice?.rackUnits ?? (p.device ? p.rackUnits : undefined) ?? stored.rackUnits ?? 1,
      portCount: p.switch?.portCount ?? 0,
      ...(p.switch
        ? {
            sfpPortCount: p.switch.ports.filter(
              (port) => port.medium === 'SFP' && !(p.switch!.kind === 'SD_RED' && port.name.startsWith('WAN')),
            ).length,
            wanPortCount:
              p.switch.kind === 'SD_RED' ? p.switch.ports.filter((port) => port.name.startsWith('WAN')).length : 0,
          }
        : {}),
      description: p.switch?.description ?? p.rackDevice?.description ?? stored.description ?? '',
    };
    const kind = p.switch ? 'switch' : p.rackDevice ? 'rackdevice' : 'device';
    const room = p.device
      ? p.device.room
      : p.switch?.rack
        ? p.switch.rack.room
        : p.rackDevice?.rack
          ? p.rackDevice.rack.room
          : p.room;
    if (p.device) {
      const statusMap: Record<string, string> = {
        ACTIVE: 'Aktiv',
        PLANNED: 'Geplant',
        SPARE: 'Reserve',
        MAINTENANCE: 'In Wartung',
        DEFECTIVE: 'Defekt',
        REPLACED: 'Ersetzt',
        RETIRED: 'Außer Betrieb',
      };
      if (!(stored.status === 'Reserve' && p.device.status === 'PLANNED')) values.status = statusMap[p.device.status];
      values.commissionedAt = p.device.commissionedAt?.toISOString().slice(0, 10) ?? '';
      values.warrantyUntil = p.device.warrantyUntil?.toISOString().slice(0, 10) ?? '';
    }
    return {
      ...p,
      room,
      roomId: room?.id ?? null,
      values,
      kind,
      objectId: object.id,
      objectUpdatedAt: object.updatedAt,
      name: String(values.name),
      rackId: p.switch?.rackId ?? p.rackDevice?.rackId ?? p.rackId ?? null,
      rackPosition: p.switch?.rackPosition ?? p.rackDevice?.rackPosition ?? p.rackPosition ?? null,
      objectUrl:
        kind === 'switch'
          ? `/switches/${object.id}`
          : kind === 'device'
            ? `/devices/${object.id}`
            : p.rackDevice?.rackId
              ? `/racks/${p.rackDevice.rackId}`
              : null,
    };
  }
  async list() {
    await this.initialize();
    return (
      await this.db.equipmentProfile.findMany({
        where: { tenantId: this.tid },
        include: includes,
        orderBy: { id: 'asc' },
      })
    ).map((p) => this.view(p));
  }
  async detail(id: number) {
    const p = this.view(await this.own(id));
    const endpoints = await this.endpoints(id);
    return { ...p, endpoints };
  }
  async forObject(kind: string, id: number) {
    if (!TARGETS.includes(kind as (typeof TARGETS)[number])) throw new BadRequestException('Ungültiger Objektbereich.');
    await this.initialize();
    const p = await this.db.equipmentProfile.findFirst({
      where: {
        tenantId: this.tid,
        ...(kind === 'switch' ? { switchId: id } : kind === 'rackdevice' ? { rackDeviceId: id } : { deviceId: id }),
      },
      select: { id: true },
    });
    if (!p) throw new NotFoundException('Gerät nicht gefunden.');
    return this.detail(p.id);
  }
  private async checkReferences(tx: Tx, fields: EquipmentField[], values: Values) {
    for (const ref of referenceValues(fields, values)) {
      const id = Number(ref.id),
        where = { id, tenantId: this.tid };
      const object =
        ref.kind === 'switch'
          ? await tx.switch.findFirst({ where })
          : ref.kind === 'rackdevice'
            ? await tx.rackDevice.findFirst({ where })
            : ref.kind === 'device'
              ? await tx.device.findFirst({ where })
              : ref.kind === 'room'
                ? await tx.room.findFirst({ where })
                : await tx.rack.findFirst({ where });
      if (!object)
        throw new BadRequestException(
          'Eine Objektzuordnung ist nicht mehr verfügbar oder gehört zu einem anderen Mandanten.',
        );
    }
  }
  async save(dto: EquipmentDto, id?: number, convert = false) {
    const result = await this.transaction(async (tx) => {
      const previous = id ? await this.own(id, tx) : null;
      const type = await tx.equipmentTypeDefinition.findFirst({ where: { id: dto.typeId, tenantId: this.tid } });
      if (!type || (type.archived && previous?.typeId !== type.id))
        throw new BadRequestException('Gerätetyp nicht verfügbar.');
      const kind = convert ? type.target : previous ? this.view(previous).kind : type.target;
      if (kind !== type.target)
        throw new BadRequestException(
          'Typwechsel in einen anderen Erfassungsbereich erfordert eine ausdrückliche Umwandlung.',
        );
      if (
        previous?.switchId &&
        !capabilities(type.capabilities).vlans &&
        (await tx.port.count({
          where: { switchId: previous.switchId, OR: [{ vlanId: { not: null } }, { taggedVlans: { some: {} } }] },
        }))
      )
        throw new ConflictException(
          'Vorhandene VLAN-Zuordnungen zuerst lösen, bevor ein Typ ohne VLAN-Funktion gewählt wird.',
        );
      if (
        previous &&
        (!dto.expectedUpdatedAt ||
          previous.updatedAt.getTime() !== new Date(dto.expectedUpdatedAt).getTime() ||
          !dto.expectedObjectUpdatedAt ||
          new Date(dto.expectedObjectUpdatedAt).getTime() !==
            (previous.switch ?? previous.rackDevice ?? previous.device!).updatedAt.getTime())
      )
        throw new ConflictException('Gerät wurde geändert. Neu laden und vergleichen.');
      if (JSON.stringify(dto.values).length > 100_000) throw new BadRequestException('Gerätedaten zu groß.');
      const fields = type.fields as unknown as EquipmentField[];
      const before = previous ? this.view(previous).values : {};
      const values = { ...defaultsFor(fields), ...before, ...dto.values };
      const errors = valueErrors(fields, values, before, true, '', !previous || previous.typeId !== type.id);
      if (errors.length) throw new BadRequestException(errors.join(' '));
      if (
        previous?.switchId &&
        ['sfpPortCount', 'wanPortCount'].some(
          (key) => dto.values[key] !== undefined && Number(dto.values[key]) !== Number(before[key]),
        )
      )
        throw new BadRequestException(
          'Bestehende Portmedien und WAN-Ports am Netzwerkgerät bearbeiten. Die Anzahl hier gilt für die Neuanlage.',
        );
      if (
        String(values.name ?? '').trim().length > 100 ||
        String(values.hostname ?? '').length > 100 ||
        ['vendor', 'model', 'firmware', 'serialNumber'].some((key) => String(values[key] ?? '').length > 200)
      )
        throw new BadRequestException(
          'Bezeichnung/Hostname maximal 100 Zeichen; Hersteller, Modell, Firmware und Seriennummer maximal 200 Zeichen.',
        );
      await this.checkReferences(tx, fields, values);
      const converting = !!previous && this.view(previous).kind !== kind;
      if (converting) {
        if (!convert) throw new BadRequestException('Umwandlung ausdrücklich bestätigen.');
        if (
          previous.device &&
          (previous.device.outletId ||
            previous.device.portId ||
            previous.device.replacedById ||
            (await tx.device.count({ where: { replacedById: previous.deviceId } })))
        )
          throw new ConflictException('Geräteanschluss oder Nachfolgezuordnung vor der Umwandlung lösen.');
        if (previous.switchId) {
          const ports = await tx.port.findMany({
            where: { switchId: previous.switchId },
            include: {
              device: true,
              patchPlanItems: true,
              equipmentEndpoint: { include: { connectionsA: true, connectionsB: true } },
            },
          });
          if (
            ports.some(
              (p) =>
                p.device ||
                p.patchPanelPortId ||
                p.linkedPortId ||
                p.patchPlanItems.length ||
                p.equipmentEndpoint?.connectionsA.length ||
                p.equipmentEndpoint?.connectionsB.length,
            )
          )
            throw new ConflictException('Verbundene oder geplante Netzwerkports verhindern die Umwandlung.');
          await tx.switch.update({ where: { id: previous.switchId }, data: { rackPosition: null } });
        }
        if (previous.rackDeviceId)
          await tx.rackDevice.update({ where: { id: previous.rackDeviceId }, data: { rackPosition: null } });
      }
      const rackId = dto.rackId ?? null;
      const rack = rackId ? await tx.rack.findFirst({ where: { id: rackId, tenantId: this.tid } }) : null;
      if (rackId && !rack) throw new BadRequestException('Rack nicht verfügbar.');
      const roomId = rack?.roomId ?? dto.roomId ?? null;
      if (dto.roomId && rack && dto.roomId !== rack.roomId)
        throw new BadRequestException('Rack und Raum passen nicht zusammen.');
      if (roomId && !(await tx.room.findFirst({ where: { id: roomId, tenantId: this.tid } })))
        throw new BadRequestException('Raum nicht verfügbar.');
      const mode = String(values.mountMode ?? (rack ? 'HE-belegend' : 'Freistehend'));
      const rackUnits = mode === 'HE-belegend' ? Number(values.rackUnits ?? 1) : 0;
      const position = rack && mode === 'HE-belegend' ? (dto.rackPosition ?? null) : null;
      if (
        rackUnits < 0 ||
        !Number.isInteger(rackUnits) ||
        rackUnits > 100 ||
        (mode === 'HE-belegend' && rackUnits < 1) ||
        (position !== null && (!Number.isInteger(position) || position < 1))
      )
        throw new BadRequestException('Ungültige Rackbelegung.');
      if (mode === 'Virtuell' && (rackId || dto.rackPosition))
        throw new BadRequestException('Virtuelle Geräte belegen keinen Rackeinbau.');
      if (rackId && !['HE-belegend', 'Seitlich / 0U'].includes(mode))
        throw new BadRequestException('Diese Aufstellung ist keinem Rack zugeordnet.');
      values.mountMode = mode;
      values.rackUnits = rackUnits;
      if (mode === 'Virtuell' && (previous?.device?.portId || previous?.device?.outletId))
        throw new ConflictException('Physische Anschlüsse zuerst trennen, bevor das Gerät virtuell aufgestellt wird.');
      if (rack && position)
        await assertRackPositionFree(tx, rack.id, {
          type: kind === 'switch' ? 'switch' : kind === 'device' ? 'device' : 'rackdevice',
          id: converting ? 0 : (previous?.switchId ?? previous?.rackDeviceId ?? previous?.deviceId ?? 0),
          name: String(values.name),
          position,
          units: rackUnits,
        });
      const text = (key: string) =>
        typeof values[key] === 'string' && String(values[key]).trim() ? String(values[key]).trim() : null;
      const common = {
        hostname: text('hostname'),
        vendor: text('vendor'),
        model: text('model'),
        firmware: text('firmware'),
        serialNumber: text('serialNumber'),
      };
      let switchId = kind === 'switch' ? (previous?.switchId ?? null) : null,
        rackDeviceId = kind === 'rackdevice' ? (previous?.rackDeviceId ?? null) : null,
        deviceId = kind === 'device' ? (previous?.deviceId ?? null) : null;
      if (kind === 'switch') {
        const count = Number(values.portCount ?? 0),
          pattern = String(values.portNamePattern || 'Port{n}');
        if (!Number.isInteger(count) || count < 0 || count > 512 || !isValidPortPattern(pattern))
          throw new BadRequestException('Ungültige Portanzahl oder Port-Namensschema.');
        const data = {
          ...common,
          hostname: common.hostname || String(values.name).trim(),
          displayName: String(values.name).trim(),
          managementIp: text('managementIp'),
          description: text('description'),
          rackId,
          rackPosition: position,
          rackUnits,
          portCount: count,
          kind:
            type.key === 'sd-red'
              ? NodeKind.SD_RED
              : ['switch', 'poe-switch'].includes(type.key)
                ? NodeKind.SWITCH
                : NodeKind.CUSTOM,
        };
        const other = await tx.switch.findFirst({
          where: { tenantId: this.tid, hostname: data.hostname, ...(switchId ? { id: { not: switchId } } : {}) },
        });
        if (other) throw new ConflictException('Hostname ist bereits vergeben.');
        const node = switchId
          ? await tx.switch.update({ where: { id: switchId }, data })
          : await tx.switch.create({
              data: {
                ...data,
                tenantId: this.tid,
                kind:
                  type.key === 'sd-red'
                    ? NodeKind.SD_RED
                    : ['switch', 'poe-switch'].includes(type.key)
                      ? NodeKind.SWITCH
                      : NodeKind.CUSTOM,
              },
            });
        switchId = node.id;
        await this.adjustPorts(tx, node.id, count, pattern, previous?.switch?.kind ?? node.kind);
        if (!previous) {
          const sfp = Number(values.sfpPortCount ?? 0);
          if (!Number.isInteger(sfp) || sfp < 0 || sfp > count)
            throw new BadRequestException('SFP-Portanzahl muss zwischen 0 und der Gesamtzahl liegen.');
          const ordered = await tx.port.findMany({ where: { switchId: node.id }, orderBy: { id: 'asc' } });
          if (sfp)
            await tx.port.updateMany({
              where: { id: { in: ordered.slice(-sfp).map((p) => p.id) } },
              data: { medium: PortMedium.SFP },
            });
          if (node.kind === NodeKind.SD_RED) {
            const wan = Number(values.wanPortCount ?? 1);
            if (!Number.isInteger(wan) || wan < 0 || wan > 16)
              throw new BadRequestException('Ungültige WAN-Portanzahl.');
            if (wan)
              await tx.port.createMany({
                data: Array.from({ length: wan }, (_, i) => ({ switchId: node.id, name: `WAN${i + 1}` })),
              });
          }
        }
      } else if (kind === 'rackdevice') {
        let category = await tx.rackDeviceCategory.findFirst({ where: { tenantId: this.tid, name: type.name } });
        if (!category)
          category = await tx.rackDeviceCategory.create({
            data: { tenantId: this.tid, name: type.name, color: type.color },
          });
        const data = {
          ...common,
          name: String(values.name).trim(),
          managementIp: text('managementIp'),
          description: text('description'),
          rackId,
          rackPosition: position,
          rackUnits,
          categoryId: category.id,
        };
        const obj = rackDeviceId
          ? await tx.rackDevice.update({ where: { id: rackDeviceId }, data })
          : await tx.rackDevice.create({ data: { ...data, tenantId: this.tid } });
        rackDeviceId = obj.id;
      } else {
        const status =
          (
            {
              Aktiv: DeviceStatus.ACTIVE,
              Geplant: DeviceStatus.PLANNED,
              Reserve: DeviceStatus.SPARE,
              'In Wartung': DeviceStatus.MAINTENANCE,
              Ersetzt: DeviceStatus.REPLACED,
              Defekt: DeviceStatus.DEFECTIVE,
              'Außer Betrieb': DeviceStatus.RETIRED,
            } as Record<string, DeviceStatus>
          )[String(values.status)] ?? DeviceStatus.ACTIVE;
        const data = {
          ...common,
          macAddress: text('macAddress'),
          type: deviceTypeForKey(type.key),
          name: String(values.name).trim(),
          ipAddress: text('managementIp'),
          roomId,
          status,
          commissionedAt: text('commissionedAt') ? new Date(text('commissionedAt')!) : null,
          warrantyUntil: text('warrantyUntil') ? new Date(text('warrantyUntil')!) : null,
        };
        const obj = deviceId
          ? await tx.device.update({ where: { id: deviceId }, data })
          : await tx.device.create({
              data: {
                ...data,
                tenantId: this.tid,
                type: deviceTypeForKey(type.key),
              },
            });
        deviceId = obj.id;
      }
      const data = {
        typeId: type.id,
        values: json(values),
        roomId,
        rackId: kind === 'device' ? rackId : null,
        rackPosition: kind === 'device' ? position : null,
        rackUnits: kind === 'device' ? rackUnits : 1,
      };
      const profile = previous
        ? await tx.equipmentProfile.update({
            where: { id: previous.id },
            data: {
              ...data,
              switchId,
              rackDeviceId,
              deviceId,
              updatedAt: new Date(Math.max(Date.now(), previous.updatedAt.getTime() + 1)),
            },
          })
        : await tx.equipmentProfile.create({ data: { ...data, tenantId: this.tid, switchId, rackDeviceId, deviceId } });
      if (switchId) await this.syncNetworkEndpoints(tx, profile.id, switchId);
      await syncEndpointGroups(tx, this.tid, profile.id, fields, values);
      if (converting && previous) {
        const from = this.view(previous);
        const toId = switchId ?? rackDeviceId ?? deviceId!;
        const profiles = await tx.equipmentProfile.findMany({ where: { tenantId: this.tid }, include: { type: true } });
        for (const other of profiles) {
          const otherValues = asValues(structuredClone(other.values));
          let changed = false;
          for (const ref of referenceValues(other.type.fields as unknown as EquipmentField[], otherValues))
            if (ref.kind === from.kind && ref.id === from.objectId) {
              ref.kind = kind;
              ref.id = toId;
              ref.label = String(values.name);
              changed = true;
            }
          if (changed)
            await tx.equipmentProfile.update({ where: { id: other.id }, data: { values: json(otherValues) } });
        }
        await tx.objectResource.updateMany({
          where: { tenantId: this.tid, kind: from.kind, objectId: from.objectId },
          data: { kind, objectId: toId },
        });
        if (previous.switchId) await tx.switch.delete({ where: { id: previous.switchId } });
        if (previous.rackDeviceId) await tx.rackDevice.delete({ where: { id: previous.rackDeviceId } });
        if (previous.deviceId) await tx.device.delete({ where: { id: previous.deviceId } });
      }
      return profile.id;
    });
    return this.detail(result);
  }
  async place(id: number, dto: PlacementDto) {
    await this.transaction(async (tx) => {
      const before = await this.own(id, tx);
      const object = before.switch ?? before.rackDevice ?? before.device!;
      if (
        before.updatedAt.toISOString() !== dto.expectedUpdatedAt ||
        object.updatedAt.toISOString() !== dto.expectedObjectUpdatedAt
      )
        throw new ConflictException('Das Gerät wurde inzwischen geändert. Bitte neu laden.');
      const mount = (before.type.fields as unknown as EquipmentField[]).find(
        (field) => field.key === 'mountMode' && !field.archived,
      );
      if (mount?.options && !mount.options.includes(dto.mountMode))
        throw new BadRequestException('Diese Aufstellung ist für den Gerätetyp nicht vorgesehen.');
      const physical = ['HE-belegend', 'Seitlich / 0U'].includes(dto.mountMode);
      const rackId = physical ? (dto.rackId ?? null) : null;
      const rack = rackId ? await tx.rack.findFirst({ where: { id: rackId, tenantId: this.tid } }) : null;
      if (rackId && !rack) throw new BadRequestException('Rack nicht verfügbar.');
      const roomId = rack ? rack.roomId : (dto.roomId ?? before.roomId);
      if (roomId && !(await tx.room.findFirst({ where: { id: roomId, tenantId: this.tid } })))
        throw new BadRequestException('Raum nicht verfügbar.');
      const units = dto.mountMode === 'HE-belegend' ? dto.rackUnits : 0;
      const position = rack && dto.mountMode === 'HE-belegend' ? (dto.rackPosition ?? null) : null;
      if (!Number.isInteger(units) || units < 0 || units > 100 || (dto.mountMode === 'HE-belegend' && units < 1))
        throw new BadRequestException('Ungültige Bauhöhe.');
      const type = before.switchId ? 'switch' : before.rackDeviceId ? 'rackdevice' : 'device';
      if (rack && position !== null)
        await assertRackPositionFree(tx, rack.id, {
          type,
          id: object.id,
          name: this.view(before).name,
          position,
          units,
        });
      if (before.device) {
        const device = await tx.device.update({ where: { id: before.deviceId! }, data: { roomId } });
        await writeDeviceProfile(tx, device, {
          rackId,
          rackPosition: position,
          rackUnits: units,
          mountMode: dto.mountMode,
          roomId,
          keepRoom: true,
        });
      } else {
        if (before.switchId)
          await tx.switch.update({
            where: { id: before.switchId },
            data: { rackId, rackPosition: position, rackUnits: units },
          });
        else
          await tx.rackDevice.update({
            where: { id: before.rackDeviceId! },
            data: { rackId, rackPosition: position, rackUnits: units },
          });
        await tx.equipmentProfile.update({
          where: { id },
          data: { roomId, values: json({ ...asValues(before.values), mountMode: dto.mountMode, rackUnits: units }) },
        });
      }
    });
    return this.detail(id);
  }
  private async adjustPorts(tx: Tx, id: number, count: number, pattern: string, kind: NodeKind) {
    const ports = await tx.port.findMany({
      where: { switchId: id },
      include: {
        device: true,
        patchPanelPort: true,
        equipmentEndpoint: { include: { connectionsA: true, connectionsB: true } },
        patchPlanItems: true,
      },
      orderBy: { id: 'asc' },
    });
    const data = ports.filter((p) => !(kind === 'SD_RED' && p.name.startsWith('WAN')));
    if (count < data.length) {
      const removing = data.slice(count);
      if (
        removing.some(
          (p) =>
            p.device ||
            p.patchPanelPort ||
            p.linkedPortId ||
            p.patchPlanItems.length ||
            p.equipmentEndpoint?.connectionsA.length ||
            p.equipmentEndpoint?.connectionsB.length ||
            p.status !== 'FREE',
        )
      )
        throw new ConflictException('Belegte oder geplante Ports können nicht entfernt werden.');
      await tx.port.deleteMany({ where: { id: { in: removing.map((p) => p.id) } } });
    } else if (count > data.length) {
      const taken = new Set(ports.map((p) => p.name));
      const rows: Prisma.PortCreateManyInput[] = [];
      for (let i = data.length + 1; i <= count; i++) {
        const name = applyPortPattern(pattern, i);
        if (taken.has(name)) throw new ConflictException('Port-Namensschema erzeugt doppelte Namen.');
        taken.add(name);
        rows.push({ switchId: id, name });
      }
      await tx.port.createMany({ data: rows });
    }
  }
  private async syncNetworkEndpoints(tx: Tx, profileId: number, switchId: number) {
    const ports = await tx.port.findMany({ where: { switchId }, orderBy: { id: 'asc' } });
    const existing = await tx.equipmentEndpoint.findMany({
      where: { profileId },
      select: { id: true, name: true, portId: true, connector: true },
    });
    const changed = ports.filter((port) => existing.some((e) => e.portId === port.id && e.name !== port.name));
    if (ports.some((port) => existing.some((e) => e.name === port.name && e.portId === null)))
      throw new ConflictException('Ein anderer Anschluss verwendet bereits einen Netzwerkportnamen. Bitte umbenennen.');
    for (const port of changed)
      await tx.equipmentEndpoint.update({ where: { portId: port.id }, data: { name: '~network-sync~' + port.id } });
    for (const port of changed)
      await tx.equipmentEndpoint.update({ where: { portId: port.id }, data: { name: port.name } });
    const optical = ['SFP', 'SFP+', 'SFP28', 'LC', 'SC', 'QSFP', 'QSFP28'];
    for (const port of ports) {
      const endpoint = existing.find((e) => e.portId === port.id);
      if (endpoint && (port.medium === 'SFP') !== optical.includes(endpoint.connector))
        await tx.equipmentEndpoint.update({
          where: { id: endpoint.id },
          data: { connector: port.medium === 'SFP' ? 'SFP' : 'RJ45' },
        });
    }
    const missing = ports.filter((port) => !existing.some((e) => e.portId === port.id));
    if (missing.length)
      await tx.equipmentEndpoint.createMany({
        data: missing.map((port) => ({
          tenantId: this.tid,
          profileId,
          name: port.name,
          category: 'NETWORK',
          connector: port.medium === 'SFP' ? 'SFP' : 'RJ45',
          role: port.name.startsWith('WAN') ? 'WAN' : 'LAN',
          direction: 'BIDIRECTIONAL',
          attributes: {},
          portId: port.id,
        })),
        skipDuplicates: true,
      });
  }

  async endpoints(id: number) {
    const p = await this.own(id);
    if (p.switchId) await this.transaction((tx) => this.syncNetworkEndpoints(tx, id, p.switchId!));
    return this.db.equipmentEndpoint.findMany({
      where: { profileId: id, tenantId: this.tid },
      include: {
        port: { include: { patchPanelPort: true, device: true } },
        connectionsA: { include: { b: { include: { profile: { include: includes } } } } },
        connectionsB: { include: { a: { include: { profile: { include: includes } } } } },
      },
      orderBy: { id: 'asc' },
    });
  }
  async allEndpoints() {
    await this.initialize();
    const profiles = await this.db.equipmentProfile.findMany({
      where: { tenantId: this.tid, switchId: { not: null } },
    });
    for (const p of profiles) await this.transaction((tx) => this.syncNetworkEndpoints(tx, p.id, p.switchId!));
    return this.db.equipmentEndpoint.findMany({
      where: { tenantId: this.tid },
      include: {
        profile: { include: includes },
        connectionsA: true,
        connectionsB: true,
        port: { include: { device: true } },
      },
      orderBy: { name: 'asc' },
    });
  }
  async saveEndpoint(profileId: number, dto: EndpointDto, id?: number) {
    const errors = endpointErrors({ ...dto });
    if (errors.length) throw new BadRequestException(errors.join(' '));
    if (
      !dto.name.trim() ||
      !CONNECTORS[dto.category]?.includes(dto.connector) ||
      JSON.stringify(dto.attributes).length > 8000
    )
      throw new BadRequestException('Ungültiger Anschluss.');
    if (
      Object.values(dto.attributes).some(
        (v) =>
          !['string', 'number', 'boolean'].includes(typeof v) ||
          (typeof v === 'string' && v.length > 500) ||
          (typeof v === 'number' && !Number.isFinite(v)),
      )
    )
      throw new BadRequestException('Ungültige Anschlussangaben.');
    return this.transaction(async (tx) => {
      const p = await this.own(profileId, tx);
      const old = id
        ? await tx.equipmentEndpoint.findFirst({
            where: { id, profileId, tenantId: this.tid },
            include: { connectionsA: true, connectionsB: true },
          })
        : null;
      if (id && !old) throw new NotFoundException('Anschluss nicht gefunden.');
      if (old && (!dto.expectedUpdatedAt || new Date(dto.expectedUpdatedAt).getTime() !== old.updatedAt.getTime()))
        throw new ConflictException('Anschluss wurde geändert.');
      if (
        old &&
        (old.connectionsA.length || old.connectionsB.length) &&
        (old.category !== dto.category || old.direction !== dto.direction || old.connector !== dto.connector)
      )
        throw new ConflictException('Anschluss zuerst trennen, bevor Anschlussart oder Richtung geändert werden.');
      if (dto.category === 'NETWORK' && p.switchId && !old?.portId)
        throw new BadRequestException('Netzwerkports über die Port-Anzahl anlegen.');
      if (old?.portId) {
        if (dto.category !== 'NETWORK')
          throw new BadRequestException('Ein Netzwerkport kann nicht in einen anderen Anschluss umgewandelt werden.');
        await tx.port.update({
          where: { id: old.portId },
          data: {
            name: dto.name.trim(),
            medium: ['SFP', 'SFP+', 'SFP28', 'LC', 'SC', 'QSFP', 'QSFP28'].includes(dto.connector)
              ? PortMedium.SFP
              : PortMedium.COPPER,
          },
        });
      }
      const data = {
        name: dto.name.trim(),
        category: dto.category,
        connector: dto.connector,
        role: dto.role.trim(),
        direction: dto.direction,
        attributes: json(dto.attributes),
      };
      return old
        ? tx.equipmentEndpoint.update({ where: { id }, data })
        : tx.equipmentEndpoint.create({ data: { ...data, profileId, tenantId: this.tid } });
    });
  }
  async removeEndpoint(profileId: number, id: number) {
    return this.transaction(async (tx) => {
      await this.own(profileId, tx);
      const endpoint = await tx.equipmentEndpoint.findFirst({
        where: { id, profileId, tenantId: this.tid },
        include: { connectionsA: true, connectionsB: true },
      });
      if (!endpoint) throw new NotFoundException('Anschluss nicht gefunden.');
      if (endpoint.sourceField)
        throw new ConflictException('Diesen Anschluss über die Anzahl in der Gerätevorlage entfernen.');
      if (endpoint.portId || endpoint.connectionsA.length || endpoint.connectionsB.length)
        throw new ConflictException('Belegte Anschlüsse erst trennen; Netzwerkports über die Port-Anzahl verwalten.');
      return tx.equipmentEndpoint.delete({ where: { id } });
    });
  }
  async connect(dto: ConnectionDto) {
    return this.transaction(async (tx) => {
      const endpoints = await tx.equipmentEndpoint.findMany({
        where: { id: { in: [dto.aId, dto.bId] }, tenantId: this.tid },
        include: { port: { include: { device: true, patchPanelPort: true } } },
      });
      const a = endpoints.find((e) => e.id === dto.aId),
        b = endpoints.find((e) => e.id === dto.bId);
      if (!a || !b || a.id === b.id || a.profileId === b.profileId)
        throw new BadRequestException('Zwei Anschlüsse unterschiedlicher Geräte auswählen.');
      if (a.category !== b.category || (a.direction === b.direction && a.direction !== 'BIDIRECTIONAL'))
        throw new BadRequestException('Anschlussfunktion oder Richtung passen nicht zusammen.');
      const connectorIssue = connectionError({ ...a }, { ...b });
      if (connectorIssue) throw new BadRequestException(connectorIssue);
      if (
        await tx.equipmentConnection.count({
          where: { OR: [{ aId: { in: [a.id, b.id] } }, { bId: { in: [a.id, b.id] } }] },
        })
      )
        throw new ConflictException('Ein Anschluss ist bereits verbunden.');
      if (a.category === 'NETWORK') {
        const consumerIds = [a, b].filter((e) => !e.portId).map((e) => e.profileId);
        if (
          consumerIds.length &&
          (await tx.equipmentProfile.count({ where: { id: { in: consumerIds }, deviceId: { not: null } } }))
        )
          throw new BadRequestException(
            'Endgeräte über Datendose oder direkten Netzwerkport verbinden. Infrastruktur-/Rack-Geräte können hier ihre Netzwerkschnittstellen zuordnen.',
          );
        for (const e of [a, b])
          if (
            e.port?.device ||
            e.port?.patchPanelPort ||
            e.port?.linkedPortId ||
            (e.port && e.port.status !== PortStatus.FREE) ||
            (e.portId && (await tx.patchPlanItem.count({ where: { switchPortId: e.portId } })))
          )
            throw new ConflictException('Netzwerkport ist bereits belegt.');
        if (a.portId && b.portId) {
          await tx.port.update({
            where: { id: a.portId },
            data: { linkedPortId: b.portId, mode: PortMode.TRUNK, status: PortStatus.UPLINK },
          });
          await tx.port.update({
            where: { id: b.portId },
            data: { linkedPortId: a.portId, mode: PortMode.TRUNK, status: PortStatus.UPLINK },
          });
        } else
          for (const e of [a, b])
            if (e.portId) await tx.port.update({ where: { id: e.portId }, data: { status: PortStatus.ACTIVE } });
      }
      const connection = await tx.equipmentConnection.create({
        data: {
          tenantId: this.tid,
          aId: a.id,
          bId: b.id,
          cableId: dto.cableId?.trim() || null,
          note: dto.note?.trim() || null,
        },
      });
      return { ...connection, profileIds: [a.profileId, b.profileId] };
    });
  }
  async disconnect(id: number) {
    return this.transaction(async (tx) => {
      const c = await tx.equipmentConnection.findFirst({
        where: { id, tenantId: this.tid },
        include: { a: true, b: true },
      });
      if (!c) throw new NotFoundException('Verbindung nicht gefunden.');
      if (c.a.portId && c.b.portId) {
        await tx.port.updateMany({
          where: { id: c.a.portId, linkedPortId: c.b.portId },
          data: { linkedPortId: null, mode: PortMode.ACCESS, status: 'FREE' },
        });
        await tx.port.updateMany({
          where: { id: c.b.portId, linkedPortId: c.a.portId },
          data: { linkedPortId: null, mode: PortMode.ACCESS, status: 'FREE' },
        });
      } else
        for (const endpoint of [c.a, c.b])
          if (endpoint.portId)
            await tx.port.update({ where: { id: endpoint.portId }, data: { status: PortStatus.FREE } });
      const deleted = await tx.equipmentConnection.delete({ where: { id } });
      return { ...deleted, profileIds: [c.a.profileId, c.b.profileId] };
    });
  }
  async references() {
    const [equipment, rooms, racks] = await Promise.all([
      this.list(),
      this.db.room.findMany({
        where: { tenantId: this.tid },
        include: { floor: { include: { building: { include: { site: true } } } } },
      }),
      this.db.rack.findMany({ where: { tenantId: this.tid }, include: { room: true } }),
    ]);
    return [
      ...equipment.map((e) => ({ kind: e.kind, id: e.objectId, label: e.name, profileId: e.id })),
      ...rooms.map((r) => ({
        kind: 'room',
        id: r.id,
        label: `${r.floor.building.site.name} / ${r.floor.building.name} / ${r.floor.name} / ${r.name}`,
      })),
      ...racks.map((r) => ({ kind: 'rack', id: r.id, label: `${r.name} / ${r.room?.name ?? ''}` })),
    ];
  }
  async remove(id: number, expectedUpdatedAt?: string) {
    return this.transaction(async (tx) => {
      const p = await this.own(id, tx);
      if (!expectedUpdatedAt || p.updatedAt.getTime() !== new Date(expectedUpdatedAt).getTime())
        throw new ConflictException('Gerät wurde geändert. Neu laden und prüfen.');
      if (await tx.equipmentConnection.count({ where: { OR: [{ a: { profileId: id } }, { b: { profileId: id } }] } }))
        throw new ConflictException('Dokumentierte Verbindungen zuerst trennen.');
      if (p.device && (p.device.outletId || p.device.portId))
        throw new ConflictException('Geräteanschluss zuerst lösen.');
      if (
        p.switchId &&
        (await tx.port.count({
          where: {
            switchId: p.switchId,
            OR: [
              { patchPanelPortId: { not: null } },
              { linkedPortId: { not: null } },
              { device: { isNot: null } },
              { patchPlanItems: { some: {} } },
            ],
          },
        }))
      )
        throw new ConflictException('Verkabelung und Patchplanung zuerst lösen.');
      const target = this.view(p);
      await tx.objectResource.deleteMany({
        where: { tenantId: this.tid, kind: target.kind, objectId: target.objectId },
      });
      if (p.switchId) await tx.switch.delete({ where: { id: p.switchId } });
      if (p.rackDeviceId) await tx.rackDevice.delete({ where: { id: p.rackDeviceId } });
      if (p.deviceId) await tx.device.delete({ where: { id: p.deviceId } });
      return { id };
    });
  }
  async report(typeId?: number): Promise<ExportReport> {
    const rows = (await this.list()).filter((e) => !typeId || e.typeId === typeId);
    if (rows.length > 10000)
      throw new BadRequestException('Export bitte nach Gerätetyp eingrenzen (maximal 10000 Geräte).');
    const safe = (v: unknown) => {
      const text = String(v ?? '');
      return /^[=+@-]/.test(text) ? "'" + text : text;
    };
    return {
      title: 'Infrastruktur & Inventar',
      columns: [
        { key: 'id', header: 'Inventar-ID' },
        { key: 'name', header: 'Bezeichnung' },
        { key: 'type', header: 'Gerätetyp' },
        { key: 'location', header: 'Raum / Standort' },
        { key: 'values', header: 'Felder mit Einheiten und Werten (JSON)', width: 60 },
      ],
      rows: rows.map((e) => ({
        id: e.id,
        name: safe(e.name),
        type: safe(e.type.name),
        location: safe(e.room?.name),
        values: JSON.stringify(
          (e.type.fields as unknown as EquipmentField[]).map((f) => ({
            key: f.key,
            label: f.label,
            unit: f.unit,
            archived: f.archived,
            value: e.values[f.key] ?? null,
          })),
        ),
      })),
    };
  }
}

@Controller('equipment-types')
@AuditObject('EquipmentTypes')
class EquipmentTypesController {
  constructor(private svc: EquipmentService) {}
  @Get('catalog') catalog() {
    return {
      fields: FIELD_CATALOG,
      presets: EQUIPMENT_PRESETS.filter((preset) => !['rack-server', 'rack-storage'].includes(preset.key)),
      capabilities: Object.keys(EMPTY_CAPABILITIES),
      connectors: CONNECTORS,
    };
  }
  @Get() types() {
    return this.svc.types();
  }
  @Post() @Roles(Role.ADMIN) create(@Body() dto: TypeDto) {
    return this.svc.saveType(dto);
  }
  @Patch(':id') @Roles(Role.ADMIN) update(@Param('id', ParseIntPipe) id: number, @Body() dto: TypeDto) {
    return this.svc.saveType(dto, id);
  }
  @Delete(':id') @Roles(Role.ADMIN) remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.removeType(id);
  }
}
@Controller('equipment')
@AuditObject('Equipment')
class EquipmentController {
  constructor(private svc: EquipmentService) {}
  @Get() list() {
    return this.svc.list();
  }
  @Get('export') @AuditAction('EXPORT') async export(
    @Res() res: Response,
    @Query('typeId', new ParseIntPipe({ optional: true })) typeId?: number,
    @Query('format') format?: string,
  ) {
    const selected = format === 'xlsx' ? 'xlsx' : 'csv';
    const buffer = await render(await this.svc.report(typeId), selected);
    res.setHeader('Content-Type', contentType[selected]);
    res.setHeader('Content-Disposition', `attachment; filename="infrastruktur.${selected}"`);
    res.send(buffer);
  }
  @Get('references') references() {
    return this.svc.references();
  }
  @Get('endpoints') endpoints() {
    return this.svc.allEndpoints();
  }
  @Get('object/:kind/:id') object(@Param('kind') kind: string, @Param('id', ParseIntPipe) id: number) {
    return this.svc.forObject(kind, id);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Patch(':id/placement')
  placement(@Param('id', ParseIntPipe) id: number, @Body() dto: PlacementDto) {
    return this.svc.place(id, dto);
  }
  @Get(':id') detail(@Param('id', ParseIntPipe) id: number) {
    return this.svc.detail(id);
  }
  @Delete(':id') @Roles(Role.ADMIN) remove(
    @Param('id', ParseIntPipe) id: number,
    @Query('expectedUpdatedAt') version?: string,
  ) {
    return this.svc.remove(id, version);
  }
  @Post() @Roles(Role.ADMIN, Role.TECHNICIAN) create(@Body() dto: EquipmentDto) {
    return this.svc.save(dto);
  }
  @Post(':id/convert') @Roles(Role.ADMIN) @AuditAction('UPDATE') convert(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: EquipmentDto,
  ) {
    return this.svc.save(dto, id, true);
  }
  @Patch(':id') @Roles(Role.ADMIN, Role.TECHNICIAN) update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: EquipmentDto,
  ) {
    return this.svc.save(dto, id);
  }
  @Post(':id/endpoints')
  @AuditAction('UPDATE')
  @AuditObject('Equipment', { idFrom: profileAuditId })
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  endpoint(@Param('id', ParseIntPipe) id: number, @Body() dto: EndpointDto) {
    return this.svc.saveEndpoint(id, dto);
  }
  @Patch(':id/endpoints/:endpointId')
  @AuditObject('Equipment', { idFrom: profileAuditId })
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  updateEndpoint(
    @Param('id', ParseIntPipe) id: number,
    @Param('endpointId', ParseIntPipe) endpointId: number,
    @Body() dto: EndpointDto,
  ) {
    return this.svc.saveEndpoint(id, dto, endpointId);
  }
  @Delete(':id/endpoints/:endpointId')
  @AuditAction('UPDATE')
  @AuditObject('Equipment', {
    idFrom: profileAuditId,
    newValueFrom: ({ req }) => ({ removedEndpointId: req.params?.endpointId }),
  })
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  removeEndpoint(@Param('id', ParseIntPipe) id: number, @Param('endpointId', ParseIntPipe) endpointId: number) {
    return this.svc.removeEndpoint(id, endpointId);
  }
  @Post('connections')
  @AuditAction('UPDATE')
  @AuditObject('Equipment', {
    idFrom: connectionAuditIds,
    newValueFrom: ({ result }) => ({ ...asValues(result), operation: 'connect' }),
  })
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  connect(@Body() dto: ConnectionDto) {
    return this.svc.connect(dto);
  }
  @Delete('connections/:id')
  @AuditAction('UPDATE')
  @AuditObject('Equipment', {
    idFrom: connectionAuditIds,
    newValueFrom: ({ result }) => ({ ...asValues(result), operation: 'disconnect' }),
  })
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  disconnect(@Param('id', ParseIntPipe) id: number) {
    return this.svc.disconnect(id);
  }
}
@Module({
  controllers: [EquipmentTypesController, EquipmentController],
  providers: [EquipmentService],
  exports: [EquipmentService],
})
export class EquipmentModule {}
