import { deviceTypeForKey, writeDeviceProfile } from '../equipment/device-profiles';
import { defaultsFor, isRecord, referenceValues, valueErrors, type Values } from '../equipment/validation';
import type { EquipmentField } from '../equipment/catalog';
import { BadRequestException, ConflictException, Body, Controller, Get, Injectable, Module, Post } from '@nestjs/common';
import { DeviceType, Prisma, Role } from '@prisma/client';
import { IsBoolean, IsObject, IsOptional, IsString, MaxLength } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { Roles } from '../common/decorators/roles.decorator';
import { AuditIdContext, AuditObject } from '../common/decorators/audit-object.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { MetricsService } from '../common/metrics/metrics.service';
import { PortStatusService } from '../common/port-status/port-status.service';
import { csvToRecords } from '../common/csv/csv';
import { isValidIpv4, isValidMac } from '../common/validators/network.validator';

// Obergrenzen fuer den CSV-Import (Ressourcenschutz, BACKLOG P1).
const MAX_CSV_CHARS = 1_000_000; // ~1 MB Text
const MAX_CSV_ROWS = 5000;
const NAME_MAX = 100;
const DESC_MAX = 1000;

export class ImportCsvDto {
  @IsString()
  @MaxLength(MAX_CSV_CHARS, { message: `CSV ist zu gross (max. ${MAX_CSV_CHARS} Zeichen).` })
  csv!: string;
  // Probelauf (geführter Workflow): nur prüfen/zählen, nichts anlegen.
  @IsOptional() @IsBoolean() dryRun?: boolean;
  @IsOptional() @IsBoolean() updateExisting?: boolean;
  @IsOptional() @IsBoolean() allowMissingRoom?: boolean;
  @IsOptional() @IsObject() columnMap?: Record<string, string>;
}

export interface ImportMessage {
  /** CSV-Zeile (1 = Kopfzeile); 0 = Meldung betrifft den gesamten Lauf. */
  line: number;
  message: string;
}

export interface ImportResult {
  total: number;
  /** Angelegte Datensätze bzw. (bei Verbindungen) umgesetzte Zeilen; im Probelauf: „würde". */
  created: number;
  updated?: number;
  skipped?: number;
  dryRun: boolean;
  errors: ImportMessage[];
  warnings: ImportMessage[];
  /** Audit-Kennungen der angelegten/geänderten Objekte („device:12", „outlet:7", „port:345"). */
  auditIds: string[];
}

export interface ConnectionsImportResult extends ImportResult {
  /** Dabei neu angelegte Datendosen. */
  createdOutlets: number;
}

const DEVICE_TYPES = new Set<string>(Object.values(DeviceType));

// Spaltenüberschriften der Importvorlagen (Reihenfolge egal, Header zählt).
const DEVICE_TEMPLATE =
  'name,type,ipAddress,macAddress,serialNumber,site,building,floor,room\n' + 'Beispiel-PC,PC,192.168.10.20,00:11:22:33:44:55,SN-101,Standort A,Hauptgebäude,EG,Raum 101\n';
const OUTLET_TEMPLATE = 'label;raum;beschreibung\n' + 'D-101-01;Raum 101;Dose links neben der Tür\n';
const CONNECTION_TEMPLATE =
  'switch;port;patchfeld;panelport;dose;raum\n' + 'SW-OG2-01;Gi1/0/24;PP-OG2-A;24;D-214-02;Raum 214\n';

/** Erste nicht-leere Spalte aus gleichbedeutenden Überschriften (Header sind kleingeschrieben). */
function col(rec: Record<string, string>, ...names: string[]): string {
  for (const n of names) {
    const v = rec[n];
    if (v != null && v.trim() !== '') return v.trim();
  }
  return '';
}

/** Datenbankfehler nie roh (e.message) an den Client durchreichen. */
function dbErrorMessage(e: unknown): string {
  if (e instanceof BadRequestException || e instanceof ConflictException) return e.message;
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    if (e.code === 'P2002') return 'Datensatz existiert bereits (eindeutiger Schlüssel verletzt).';
    if (e.code === 'P2003') return 'Verknüpfter Datensatz fehlt.';
    return `Datenbankfehler (${e.code}).`;
  }
  return 'Datenbankfehler beim Schreiben.';
}

const lower = (s: string) => s.trim().toLowerCase();

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    map.set(k, [...(map.get(k) ?? []), item]);
  }
  return map;
}

/** Raum per Name auflösen: eindeutig -> id, sonst sprechender Fehler (mit Standorthinweis bei Mehrdeutigkeit). */
type RoomLookup = (name: string) => { id: number } | { error: string };

@Injectable()
export class ImportService {
  constructor(
    private prisma: PrismaService,
    private tenant: TenantContext,
    private metrics: MetricsService,
    private portStatus: PortStatusService,
  ) {}

  private parse(dto: ImportCsvDto): Record<string, string>[] {
    let records = csvToRecords(dto.csv ?? '');
    if (dto.columnMap) {
      const allowed = new Set('id name type typekey equipmentvalues ipaddress macaddress serialnumber room roomid site building floor label raum beschreibung switch port patchfeld panelport dose'.split(' '));
      if (Object.entries(dto.columnMap).some(([key, value]) => !allowed.has(key) || typeof value !== 'string' || value.length > 100)) throw new BadRequestException('Ungültige Spaltenzuordnung.');
      records = records.map((rec) => Object.fromEntries([...Object.entries(rec), ...Object.entries(dto.columnMap!).map(([key, source]) => [key, rec[lower(source)] ?? ''])]));
    }
    if (records.length > MAX_CSV_ROWS) {
      throw new BadRequestException(`Zu viele Zeilen (${records.length}). Maximal ${MAX_CSV_ROWS} pro Import.`);
    }
    return records;
  }

  private newResult(total: number, dryRun: boolean): ImportResult {
    return { total, created: 0, dryRun, errors: [], warnings: [], auditIds: [] };
  }

  // Nur echte Läufe zählen (Probelauf schreibt nichts).
  private countMetrics(result: ImportResult) {
    if (result.dryRun) return;
    this.metrics.inc('import_run');
    if (result.errors.length) this.metrics.inc('import_error', result.errors.length);
  }

  private async roomLookup(tenantId: number): Promise<RoomLookup> {
    const rooms = await this.prisma.room.findMany({ where: { tenantId }, include: { floor: { include: { building: { include: { site: true } } } } } });
    return (name: string) => {
      const parts = name.split('/').map(lower).filter(Boolean);
      const matches = rooms.filter((r) => {
        if (name.startsWith('#')) return r.id === Number(name.slice(1));
        const path = [r.floor.building.site.name, r.floor.building.name, r.floor.name, r.name].map(lower);
        return parts.length <= path.length && parts.every((part, i) => part === path[path.length - parts.length + i]);
      });
      if (matches.length !== 1) return { error: matches.length ? 'Raum ist mehrdeutig. Standort / Gebäude / Etage / Raum oder roomId angeben.' : 'Raum nicht gefunden: ' + name };
      return { id: matches[0].id };
    };
  }

  // -------------------------------------------------------------------------
  // Geräte: name,type,ipAddress,macAddress,room
  // -------------------------------------------------------------------------
  async importDevices(dto: ImportCsvDto): Promise<ImportResult> {
    const tenantId = this.tenant.requireTenantId();
    const records = this.parse(dto);
    const dryRun = dto.dryRun ?? false;
    const result = this.newResult(records.length, dryRun);
    const findRoom = await this.roomLookup(tenantId);
    const simulated = dryRun ? await this.prisma.device.findMany({ where: { tenantId } }) : [];
    const definitions = await this.prisma.equipmentTypeDefinition.findMany({ where: { tenantId, target: 'device' } });

    for (let i = 0; i < records.length; i++) {
      const rec = records[i];
      const line = i + 2; // +1 Kopfzeile, +1 für 1-basierte Zeilennummer
      const fail = (message: string) => result.errors.push({ line, message });

      const name = col(rec, 'name');
      if (!name) {
        fail('Spalte „name" fehlt oder ist leer.');
        continue;
      }
      if (name.length > NAME_MAX) {
        fail(`Name länger als ${NAME_MAX} Zeichen.`);
        continue;
      }

      let type: DeviceType = DeviceType.OTHER;
      const rawType = col(rec, 'typekey', 'type', 'typ');
      const matches = definitions.filter(definition => lower(definition.key) === lower(rawType) || lower(definition.name) === lower(rawType));
      const definition = matches.find(definition => lower(definition.key) === lower(rawType)) ?? (matches.length === 1 ? matches[0] : undefined);
      if (rawType && !definition && !DEVICE_TYPES.has(rawType.toUpperCase())) {
        fail('Unbekannter oder mehrdeutiger Endgerätetyp. Typkennung oder eindeutigen Namen eines aktiven Typs verwenden.');
        continue;
      }
      if (definition) type = deviceTypeForKey(definition.key);
      else if (rawType) type = rawType.toUpperCase() as DeviceType;
      let equipmentValues: Values | undefined;
      const rawValues = col(rec, 'equipmentvalues');
      if (rawValues) {
        try {
          const parsed: unknown = JSON.parse(rawValues);
          if (!isRecord(parsed) || rawValues.length > 100_000) throw new Error('Invalid values');
          equipmentValues = parsed;
        } catch { fail('equipmentValues muss ein JSON-Objekt mit maximal 100000 Zeichen enthalten.'); continue; }
      }

      // IP/MAC wie in den Geräte-DTOs prüfen (bisher ungeprüft übernommen, Analyse 1.4).
      const ipAddress = col(rec, 'ipaddress', 'ip');
      if (ipAddress && !isValidIpv4(ipAddress)) {
        fail(`Ungültige IPv4-Adresse „${ipAddress}".`);
        continue;
      }
      const macAddress = col(rec, 'macaddress', 'mac');
      if (macAddress && !isValidMac(macAddress)) {
        fail(`Ungültige MAC-Adresse „${macAddress}" (erwartet z.B. 00:11:22:33:44:55).`);
        continue;
      }

      let roomId: number | undefined;
      const roomName = col(rec, 'roomid') ? '#' + col(rec, 'roomid') : [col(rec, 'site'), col(rec, 'building'), col(rec, 'floor'), col(rec, 'room', 'raum')].filter(Boolean).join('/');
      if (roomName) {
        const r = findRoom(roomName);
        if ('error' in r) {
          if (!dto.allowMissingRoom) { fail(r.error); continue; }
          result.warnings.push({ line, message: r.error + ' Ohne Raum übernommen (ausdrücklich erlaubt).' });
        } else roomId = r.id;
      }
      const serialNumber = col(rec, 'serialnumber');
      if (serialNumber.length > 200) { fail('Seriennummer zu lang.'); continue; }
      const normalize = (mac: string | null) => (mac ?? '').replace(/[^a-f0-9]/gi, '').toLowerCase();
      try {
        await this.prisma.$transaction(async (tx) => {
          // Wiederholte/parallele Importe desselben Mandanten seriell abgleichen.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(7421, ${tenantId})`;
          const existing = dryRun ? simulated : await tx.device.findMany({ where: { tenantId } });
          const rawId = col(rec, 'id');
          const matches = existing.filter((d) => rawId ? d.id === Number(rawId) : serialNumber || macAddress
            ? (serialNumber && lower(d.serialNumber ?? '') === lower(serialNumber)) || (macAddress && normalize(d.macAddress) === normalize(macAddress))
            : lower(d.name) === lower(name) && (d.roomId ?? null) === (roomId ?? null));
          if (matches.length > 1) { fail('Mehrdeutiger Geräteabgleich. Eindeutige Geräte-ID verwenden.'); return; }
          if (rawId && !matches.length) { fail('Geräte-ID gehört nicht zum aktuellen Mandanten.'); return; }
          const previous = matches[0];
          if (previous && !dto.updateExisting) { result.skipped = (result.skipped ?? 0) + 1; return; }
          const data = { name, ...(rawType || !previous ? { type } : {}), ...(col(rec, 'ipaddress', 'ip') || !previous ? { ipAddress: ipAddress || null } : {}), ...(macAddress || !previous ? { macAddress: macAddress || null } : {}), ...(serialNumber ? { serialNumber } : {}), ...(roomId != null ? { roomId } : {}) };
          if (previous && previous.outletId && roomId != null && roomId !== previous.roomId) { fail('Raum eines angeschlossenen Gerätes wird aus der Dose abgeleitet. Bitte die Verkabelung bearbeiten.'); return; }
          const oldProfile = previous ? await tx.equipmentProfile.findUnique({ where: { deviceId: previous.id }, include: { type: true } }) : null;
          const selectedDefinition = definition ?? (!rawType ? oldProfile?.type : undefined);
          if (definition?.archived && definition.id !== oldProfile?.typeId) { fail('Endgerätetyp ist deaktiviert.'); return; }
          if (selectedDefinition) {
            const fields = selectedDefinition.fields as unknown as EquipmentField[];
            const stored = isRecord(oldProfile?.values) ? oldProfile.values : {};
            const values = { ...defaultsFor(fields), ...stored, ...equipmentValues, name, ...(ipAddress ? { managementIp: ipAddress } : {}), ...(macAddress ? { macAddress } : {}), ...(serialNumber ? { serialNumber } : {}) };
            const errors = valueErrors(fields, values, stored, !previous || selectedDefinition.id !== oldProfile?.typeId, '', !previous || selectedDefinition.id !== oldProfile?.typeId);
            if (errors.length) { fail(errors.join(' ')); return; }
            for (const ref of referenceValues(fields, values)) {
              const where = { id: Number(ref.id), tenantId };
              const found = ref.kind === 'device' ? await tx.device.findFirst({ where }) : ref.kind === 'switch' ? await tx.switch.findFirst({ where }) : ref.kind === 'rackdevice' ? await tx.rackDevice.findFirst({ where }) : ref.kind === 'room' ? await tx.room.findFirst({ where }) : ref.kind === 'rack' ? await tx.rack.findFirst({ where }) : null;
              if (!found) { fail('Eine Objektzuordnung ist nicht mehr verfügbar.'); return; }
            }
          }
          if (oldProfile?.rackId && roomId != null && roomId !== previous?.roomId) { fail('Gerät ist in einem Rack eingebaut. Raum über die Rackzuordnung ändern.'); return; }
          if (!dryRun) {
            const saved = previous ? await tx.device.update({ where: { id: previous.id }, data }) : await tx.device.create({ data: { ...data, tenantId } });
            await writeDeviceProfile(tx, saved, { equipmentTypeId: definition?.id, equipmentValues, ...(rawType ? { type } : {}) }, !previous, previous?.type);
            result.auditIds.push('device:' + saved.id);
          }
          if (dryRun) {
            if (previous) Object.assign(previous, data);
            else simulated.push({ id: -(i + 1), tenantId, type, status: 'ACTIVE', wiredConnectionExpected: true, ipAddress: null, macAddress: null, roomId: null, outletId: null, portId: null, hostname: null, vendor: null, model: null, firmware: null, serialNumber: null, commissionedAt: null, decommissionedAt: null, warrantyUntil: null, replacedById: null, createdAt: new Date(), updatedAt: new Date(), ...data });
          }
          if (previous) result.updated = (result.updated ?? 0) + 1; else result.created++;
        });
      } catch (e) { fail(dbErrorMessage(e)); }
    }

    this.countMetrics(result);
    return result;
  }

  // -------------------------------------------------------------------------
  // Datendosen: label;raum;beschreibung
  // -------------------------------------------------------------------------
  async importOutlets(dto: ImportCsvDto): Promise<ImportResult> {
    const tenantId = this.tenant.requireTenantId();
    const records = this.parse(dto);
    const dryRun = dto.dryRun ?? false;
    const result = this.newResult(records.length, dryRun);
    const findRoom = await this.roomLookup(tenantId);

    // Bezeichnung ist je Raum eindeutig (Dosen ohne Raum bilden eine eigene Gruppe).
    const existing = await this.prisma.outlet.findMany({ where: { tenantId }, select: { label: true, roomId: true } });
    const outletKey = (roomId: number | null, label: string) => `${roomId ?? 'null'}|${lower(label)}`;
    const taken = new Set(existing.map((o) => outletKey(o.roomId, o.label)));
    const planned = new Map<string, { label: string; roomId: number | null; description: string | null }>();

    for (let i = 0; i < records.length; i++) {
      const rec = records[i];
      const line = i + 2;
      const fail = (message: string) => result.errors.push({ line, message });

      const label = col(rec, 'label', 'bezeichnung', 'dose');
      if (!label) {
        fail('Spalte „label" fehlt oder ist leer.');
        continue;
      }
      if (label.length > NAME_MAX) {
        fail(`Bezeichnung länger als ${NAME_MAX} Zeichen.`);
        continue;
      }

      let roomId: number | null = null;
      const roomName = col(rec, 'raum', 'room');
      if (roomName) {
        const r = findRoom(roomName);
        if ('error' in r) {
          fail(r.error);
          continue;
        }
        roomId = r.id;
      } else {
        result.warnings.push({ line, message: `Datendose „${label}" wird ohne Raum angelegt.` });
      }

      const description = col(rec, 'beschreibung', 'description') || null;
      if (description && description.length > DESC_MAX) {
        fail(`Beschreibung länger als ${DESC_MAX} Zeichen.`);
        continue;
      }

      const key = outletKey(roomId, label);
      const where = roomName ? `im Raum „${roomName}"` : 'ohne Raumzuordnung';
      if (taken.has(key)) {
        fail(`Datendose „${label}" existiert bereits ${where}.`);
        continue;
      }
      if (planned.has(key)) {
        fail(`Datendose „${label}" kommt in der Datei mehrfach vor (${where}).`);
        continue;
      }
      planned.set(key, { label, roomId, description });
    }

    result.created = planned.size;
    if (!dryRun && planned.size) {
      try {
        // Alles oder nichts: eine Transaktion über alle gültigen Zeilen.
        const rows = await this.prisma.$transaction(
          [...planned.values()].map((p) =>
            this.prisma.outlet.create({ data: { ...p, tenantId }, select: { id: true } }),
          ),
        );
        result.auditIds = rows.map((r) => `outlet:${r.id}`);
      } catch (e) {
        result.created = 0;
        result.errors.push({ line: 0, message: `Import abgebrochen, es wurde nichts angelegt: ${dbErrorMessage(e)}` });
      }
    }

    this.countMetrics(result);
    return result;
  }

  // -------------------------------------------------------------------------
  // Verbindungen: switch;port;patchfeld;panelport;dose;raum
  // Setzt Port.patchPanelPortId (Switch-Port <-> Patchfeld-Port) und
  // PatchPanelPort.outletId (Patchfeld-Port <-> Dose). Fehlende Dosen werden
  // angelegt, wenn ein Raum angegeben ist. Konflikte sind Zeilenfehler.
  // -------------------------------------------------------------------------
  async importConnections(dto: ImportCsvDto): Promise<ConnectionsImportResult> {
    const tenantId = this.tenant.requireTenantId();
    const records = this.parse(dto);
    const dryRun = dto.dryRun ?? false;
    const result: ConnectionsImportResult = { ...this.newResult(records.length, dryRun), createdOutlets: 0 };
    const findRoom = await this.roomLookup(tenantId);

    const [switches, ports, panels, panelPorts, outlets] = await Promise.all([
      this.prisma.switch.findMany({ where: { tenantId }, select: { id: true, hostname: true } }),
      this.prisma.port.findMany({
        where: { switch: { tenantId } },
        select: {
          id: true,
          name: true,
          switchId: true,
          patchPanelPortId: true,
          device: { select: { name: true } },
          patchPanelPort: { select: { number: true, patchPanel: { select: { name: true } } } },
        },
      }),
      this.prisma.patchPanel.findMany({ where: { tenantId }, select: { id: true, name: true } }),
      this.prisma.patchPanelPort.findMany({
        where: { patchPanel: { tenantId } },
        select: {
          id: true,
          number: true,
          patchPanelId: true,
          outletId: true,
          linkedPanelPortId: true,
          outlet: { select: { label: true } },
          switchPort: { select: { id: true, name: true, switch: { select: { hostname: true } } } },
        },
      }),
      this.prisma.outlet.findMany({
        where: { tenantId },
        select: {
          id: true,
          label: true,
          roomId: true,
          patchPanelPort: { select: { id: true, number: true, patchPanel: { select: { name: true } } } },
        },
      }),
    ]);
    const switchesByName = groupBy(switches, (s) => lower(s.hostname));
    const panelsByName = groupBy(panels, (p) => lower(p.name));
    const portByKey = new Map(ports.map((p) => [`${p.switchId}|${lower(p.name)}`, p] as const));
    const panelPortByKey = new Map(panelPorts.map((p) => [`${p.patchPanelId}|${p.number}`, p] as const));
    const outletByKey = new Map(outlets.map((o) => [`${o.roomId ?? 'null'}|${lower(o.label)}`, o] as const));
    const outletsByLabel = groupBy(outlets, (o) => lower(o.label));

    // Geplante Änderungen (auch für Konflikte innerhalb der Datei).
    interface Op {
      ppId: number;
      portId?: number;
      outletId?: number;
      newOutletKey?: string;
    }
    const ops: Op[] = [];
    const newOutlets = new Map<string, { label: string; roomId: number }>();
    const plannedPortTarget = new Map<number, number>(); // Switch-Port -> Patchfeld-Port
    const plannedPpPort = new Map<number, number>(); // Patchfeld-Port -> Switch-Port
    const plannedPpOutlet = new Map<number, string>(); // Patchfeld-Port -> Dosen-Referenz
    const plannedOutletPp = new Map<string, number>(); // Dosen-Referenz -> Patchfeld-Port

    for (let i = 0; i < records.length; i++) {
      const rec = records[i];
      const line = i + 2;
      const fail = (message: string) => result.errors.push({ line, message });
      const warn = (message: string) => result.warnings.push({ line, message });

      const swName = col(rec, 'switch', 'hostname');
      const portName = col(rec, 'port', 'switchport');
      const panelName = col(rec, 'patchfeld', 'patchpanel', 'panel');
      const ppNumRaw = col(rec, 'panelport', 'patchfeldport', 'panel_port', 'ppport');
      const outletLabel = col(rec, 'dose', 'outlet', 'datendose');
      const roomName = col(rec, 'raum', 'room');

      if (!panelName || !ppNumRaw) {
        fail('Spalten „patchfeld" und „panelport" sind Pflicht.');
        continue;
      }
      if (!!swName !== !!portName) {
        fail('„switch" und „port" müssen gemeinsam angegeben werden.');
        continue;
      }
      if (!swName && !outletLabel) {
        fail('Weder Switch-Port noch Dose angegeben – nichts zu verbinden.');
        continue;
      }

      // Patchfeld-Port auflösen.
      const panelMatches = panelsByName.get(lower(panelName)) ?? [];
      if (panelMatches.length === 0) {
        fail(`Patchfeld „${panelName}" nicht gefunden.`);
        continue;
      }
      if (panelMatches.length > 1) {
        fail(`Patchfeld „${panelName}" ist mehrdeutig – bitte eindeutig benennen.`);
        continue;
      }
      const panel = panelMatches[0];
      const ppNum = Number(ppNumRaw);
      if (!Number.isInteger(ppNum) || ppNum < 1) {
        fail(`Ungültige Panel-Portnummer „${ppNumRaw}".`);
        continue;
      }
      const pp = panelPortByKey.get(`${panel.id}|${ppNum}`);
      if (!pp) {
        fail(`Patchfeld „${panel.name}" hat keinen Port ${ppNum}.`);
        continue;
      }
      const ppLabel = `Patchfeld „${panel.name}" Port ${ppNum}`;

      // Switch-Port auflösen und auf Konflikte prüfen.
      let port: (typeof ports)[number] | undefined;
      let linkPort = false;
      if (swName) {
        const swMatches = switchesByName.get(lower(swName)) ?? [];
        if (swMatches.length === 0) {
          fail(`Switch „${swName}" nicht gefunden.`);
          continue;
        }
        if (swMatches.length > 1) {
          fail(`Switch „${swName}" ist mehrdeutig – bitte eindeutigen Hostnamen vergeben.`);
          continue;
        }
        const sw = swMatches[0];
        port = portByKey.get(`${sw.id}|${lower(portName)}`);
        if (!port) {
          fail(`Switch „${sw.hostname}" hat keinen Port „${portName}".`);
          continue;
        }
        const portLabel = `${sw.hostname} ${port.name}`;
        if (port.patchPanelPortId != null && port.patchPanelPortId !== pp.id) {
          fail(
            `${portLabel} ist bereits mit Patchfeld „${port.patchPanelPort?.patchPanel.name}" Port ${port.patchPanelPort?.number} verbunden.`,
          );
          continue;
        }
        if (port.device) {
          fail(
            `${portLabel} hat ein direkt angeschlossenes Gerät („${port.device.name}"); eine Patchverbindung ist dort nicht möglich.`,
          );
          continue;
        }
        if (pp.switchPort && pp.switchPort.id !== port.id) {
          fail(`${ppLabel} ist bereits mit ${pp.switchPort.switch.hostname} ${pp.switchPort.name} verbunden.`);
          continue;
        }
        const plannedTarget = plannedPortTarget.get(port.id);
        if (plannedTarget != null && plannedTarget !== pp.id) {
          fail(`${portLabel} kommt in der Datei bereits mit einem anderen Ziel vor.`);
          continue;
        }
        const plannedSource = plannedPpPort.get(pp.id);
        if (plannedSource != null && plannedSource !== port.id) {
          fail(`${ppLabel} kommt in der Datei bereits mit einem anderen Switch-Port vor.`);
          continue;
        }
        if (port.patchPanelPortId === pp.id) warn(`${portLabel} ist bereits mit ${ppLabel} verbunden – übersprungen.`);
        else if (plannedTarget === pp.id)
          warn(`${portLabel} → ${ppLabel} steht bereits weiter oben in der Datei – übersprungen.`);
        else linkPort = true;
      }

      // Dose auflösen (ggf. neu anlegen) und auf Konflikte prüfen.
      let outletRef: string | undefined;
      let outletId: number | undefined;
      let newOutletKey: string | undefined;
      let newOutletRoomId: number | null = null;
      let linkOutlet = false;
      if (outletLabel) {
        if (outletLabel.length > NAME_MAX) {
          fail(`Dosenbezeichnung länger als ${NAME_MAX} Zeichen.`);
          continue;
        }
        let roomId: number | null = null;
        if (roomName) {
          const r = findRoom(roomName);
          if ('error' in r) {
            fail(r.error);
            continue;
          }
          roomId = r.id;
        }
        let existing: (typeof outlets)[number] | undefined;
        if (roomId != null) {
          existing = outletByKey.get(`${roomId}|${lower(outletLabel)}`);
        } else {
          const candidates = outletsByLabel.get(lower(outletLabel)) ?? [];
          if (candidates.length > 1) {
            fail(`Dose „${outletLabel}" ist mehrdeutig – bitte Spalte „raum" angeben.`);
            continue;
          }
          if (candidates.length === 0) {
            fail(`Dose „${outletLabel}" nicht gefunden – Spalte „raum" angeben, damit sie angelegt wird.`);
            continue;
          }
          existing = candidates[0];
        }
        // Dose und Strecke zu einem anderen Patchfeld-Port schließen sich aus (Analyse 3.9).
        if (pp.linkedPanelPortId != null && pp.outletId !== existing?.id) {
          fail(`${ppLabel} hat eine Strecke zu einem anderen Patchfeld-Port; eine Dose ist dort nicht möglich.`);
          continue;
        }
        if (pp.outletId != null && pp.outletId !== existing?.id) {
          fail(`${ppLabel} ist bereits mit Dose „${pp.outlet?.label}" verbunden.`);
          continue;
        }
        if (existing) {
          outletRef = `id:${existing.id}`;
          outletId = existing.id;
          if (existing.patchPanelPort && existing.patchPanelPort.id !== pp.id) {
            fail(
              `Dose „${existing.label}" ist bereits mit Patchfeld „${existing.patchPanelPort.patchPanel.name}" Port ${existing.patchPanelPort.number} verbunden.`,
            );
            continue;
          }
        } else {
          // Neue Dose: Raum ist hier sicher bekannt (sonst oben Fehler).
          newOutletKey = `${roomId}|${lower(outletLabel)}`;
          newOutletRoomId = roomId;
          outletRef = `new:${newOutletKey}`;
        }
        const plannedRef = plannedPpOutlet.get(pp.id);
        if (plannedRef != null && plannedRef !== outletRef) {
          fail(`${ppLabel} kommt in der Datei bereits mit einer anderen Dose vor.`);
          continue;
        }
        const plannedPp = plannedOutletPp.get(outletRef);
        if (plannedPp != null && plannedPp !== pp.id) {
          fail(`Dose „${outletLabel}" kommt in der Datei bereits an einem anderen Patchfeld-Port vor.`);
          continue;
        }
        if (existing && pp.outletId === existing.id)
          warn(`Dose „${existing.label}" ist bereits mit ${ppLabel} verbunden – übersprungen.`);
        else if (plannedRef === outletRef)
          warn(`Dose „${outletLabel}" → ${ppLabel} steht bereits weiter oben in der Datei – übersprungen.`);
        else linkOutlet = true;
      }

      if (!linkPort && !linkOutlet) continue; // nur Wiederholungen – bereits als Warnung gemeldet

      // Zustand erst merken, wenn die ganze Zeile fehlerfrei ist.
      if (linkPort && port) {
        plannedPortTarget.set(port.id, pp.id);
        plannedPpPort.set(pp.id, port.id);
      }
      if (linkOutlet && outletRef) {
        plannedPpOutlet.set(pp.id, outletRef);
        plannedOutletPp.set(outletRef, pp.id);
        if (newOutletKey && newOutletRoomId != null && !newOutlets.has(newOutletKey)) {
          newOutlets.set(newOutletKey, { label: outletLabel, roomId: newOutletRoomId });
        }
      }
      ops.push({
        ppId: pp.id,
        portId: linkPort ? port?.id : undefined,
        outletId: linkOutlet ? outletId : undefined,
        newOutletKey: linkOutlet ? newOutletKey : undefined,
      });
      result.created++;
    }

    result.createdOutlets = newOutlets.size;
    if (dryRun || ops.length === 0) {
      this.countMetrics(result);
      return result;
    }

    // Schreiben: alles oder nichts (neue Dosen, Dosen-Zuordnung, Switch-Port-Zuordnung).
    const touchedPorts = new Set<number>();
    const touchedPanelPorts = new Set<number>();
    try {
      const newIds = await this.prisma.$transaction(
        async (tx) => {
          const ids = new Map<string, number>();
          for (const [key, o] of newOutlets) {
            const created = await tx.outlet.create({
              data: { label: o.label, roomId: o.roomId, tenantId },
              select: { id: true },
            });
            ids.set(key, created.id);
          }
          for (const op of ops) {
            const outletId = op.outletId ?? (op.newOutletKey ? ids.get(op.newOutletKey) : undefined);
            if (outletId != null) await tx.patchPanelPort.update({ where: { id: op.ppId }, data: { outletId } });
            if (op.portId != null)
              await tx.port.update({ where: { id: op.portId }, data: { patchPanelPortId: op.ppId } });
          }
          return ids;
        },
        { timeout: 120_000 },
      );
      for (const id of newIds.values()) result.auditIds.push(`outlet:${id}`);
      for (const op of ops) {
        if (op.portId != null) {
          result.auditIds.push(`port:${op.portId}`);
          touchedPorts.add(op.portId);
        } else {
          touchedPanelPorts.add(op.ppId);
        }
      }
    } catch (e) {
      result.created = 0;
      result.createdOutlets = 0;
      result.errors.push({ line: 0, message: `Import abgebrochen, es wurde nichts geschrieben: ${dbErrorMessage(e)}` });
      this.countMetrics(result);
      return result;
    }

    // Port-Status neu ableiten – auch hinter Patchfeld-Ports, deren Dose sich geändert hat
    // (Dose kann bereits Geräte haben -> Switch-Port wird ACTIVE).
    for (const id of touchedPorts) await this.portStatus.recompute(id);
    for (const id of touchedPanelPorts) await this.portStatus.recomputeForPatchPanelPort(id);

    this.countMetrics(result);
    return result;
  }
}

// Audit: ein Sammel-Eintrag je Importlauf (objectId z.B. „connections:24" = Art:Anzahl).
// Bewusst kein Eintrag je Objekt: Der Audit-Interceptor legt den Request-Body
// (bis 1 MB CSV) als newValue ab – je Objekt würde das vertausendfacht. Die
// Einzel-IDs stehen weiterhin in `auditIds` der Antwort. Probelauf: kein Eintrag.
const importAuditId = (kind: string) => (ctx: AuditIdContext) => {
  const r = ctx.result as ImportResult | undefined;
  return r && !r.dryRun && r.auditIds.length ? `${kind}:${r.auditIds.length}` : [];
};

// Audit-Objekttyp festgeschrieben (= bisher aus dem Klassennamen abgeleitet) – nicht umbenennen.
@AuditObject('Import')
@Controller('import')
class ImportController {
  constructor(private readonly svc: ImportService) {}

  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Post('devices')
  @AuditObject('Import', { idFrom: importAuditId('devices') })
  devices(@Body() dto: ImportCsvDto) {
    return this.svc.importDevices(dto);
  }

  // CSV-Vorlage für den Geräte-Import (Header + Beispielzeile).
  @Get('devices/template')
  devicesTemplate(): { filename: string; csv: string } {
    return { filename: 'geraete-import-vorlage.csv', csv: DEVICE_TEMPLATE };
  }

  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Post('outlets')
  @AuditObject('Import', { idFrom: importAuditId('outlets') })
  outlets(@Body() dto: ImportCsvDto) {
    return this.svc.importOutlets(dto);
  }

  @Get('outlets/template')
  outletsTemplate(): { filename: string; csv: string } {
    return { filename: 'dosen-import-vorlage.csv', csv: OUTLET_TEMPLATE };
  }

  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Post('connections')
  @AuditObject('Import', { idFrom: importAuditId('connections') })
  connections(@Body() dto: ImportCsvDto) {
    return this.svc.importConnections(dto);
  }

  @Get('connections/template')
  connectionsTemplate(): { filename: string; csv: string } {
    return { filename: 'verbindungen-import-vorlage.csv', csv: CONNECTION_TEMPLATE };
  }
}

@Module({
  controllers: [ImportController],
  providers: [ImportService],
  exports: [ImportService],
})
export class ImportModule {}
