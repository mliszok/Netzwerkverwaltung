import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  Logger,
  Module,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { Prisma, Role } from '@prisma/client';
import { IsObject, IsOptional } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { Roles } from '../common/decorators/roles.decorator';
import { AuditAction } from '../common/decorators/audit-action.decorator';
import { AuditObject } from '../common/decorators/audit-object.decorator';
import { NoAudit } from '../common/decorators/no-audit.decorator';
import { MetricsService } from '../common/metrics/metrics.service';
import { SUPPORTED_BACKUP_VERSION, validateBackupDocument, type BackupIssue } from './backup-validation';
import {
  buildBackupArchive,
  readBackupFile,
  toImageType,
  MAX_ARCHIVE_BYTES,
  type BackupPhoto,
  type ReadBackupResult,
} from './backup-archive';

// Backup eines kompletten Mandanten als ZIP-Archiv (`backup.json` + Rack-Fotos
// unter `photos/`). Benutzer und Audit-Log werden bewusst NICHT mit gesichert
// (Benutzer sind global, E-Mail ist eindeutig → würde beim Import kollidieren);
// dafür ist das Voll-Backup (pg_dump) zuständig, siehe BACKUP.md.
//
// Import und Vorschau nehmen sowohl das Archiv als auch – wie bisher – eine
// reine JSON-Datei entgegen (ältere Sicherungen bleiben lesbar): entweder als
// Datei-Upload (Feld „file", auch JSON) oder als JSON-Body `{ backup: … }`.
class ImportBackupDto {
  @IsOptional() @IsObject() backup?: Record<string, unknown>;
}

// Minimal benoetigte Felder der von Multer (Memory-Storage) gelieferten Datei –
// vermeidet die Abhaengigkeit auf @types/multer (wie beim Rack-Foto-Upload).
interface UploadedBackupFile {
  buffer: Buffer;
  size: number;
}

// Hilfstyp: Zuordnung alte ID -> neue ID je Entität beim Import.
type IdMap = Record<number, number>;
// Rohzeile aus dem (bereits strukturell validierten) Backup-Dokument. Bewusst `any`:
// die Felder wurden in backup-validation.ts geprueft; eine `unknown`-Typisierung
// wuerde hier nur Dutzende Casts ohne Sicherheitsgewinn erzwingen.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

// Zähler für Vorschau und Import-Ergebnis (das Frontend zeigt diese Schlüssel).
const COUNT_KEYS = [
  'sites',
  'racks',
  'vlans',
  'subnets',
  'switches',
  'ports',
  'patchPanels',
  'outlets',
  'devices',
  'rackDevices',
  'ipReservations',
] as const;

function countLists(doc: Row): Record<(typeof COUNT_KEYS)[number], number> {
  const out = {} as Record<(typeof COUNT_KEYS)[number], number>;
  for (const k of COUNT_KEYS) out[k] = Array.isArray(doc[k]) ? doc[k].length : 0;
  return out;
}

function formatIssue(i: BackupIssue): string {
  return `${i.path}: ${i.message}`;
}

/** Rack-IDs, die im Backup-Dokument selbst enthalten sind (Ziel der Fotozuordnung). */
function rackIdsOf(doc: Row): Set<number> {
  return new Set((Array.isArray(doc.racks) ? doc.racks : []).map((r: Row) => r.id as number));
}

/** Für Dateinamen entschärfter Mandantenname. */
function safeName(name: string): string {
  return name.replace(/[^\w.-]+/g, '_').slice(0, 60) || 'mandant';
}

@Injectable()
export class BackupService {
  private readonly logger = new Logger(BackupService.name);

  constructor(private prisma: PrismaService) {}

  async export(tenantId: number) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Mandant nicht gefunden');

    const [
      sites,
      buildings,
      floors,
      rooms,
      racks,
      vlans,
      subnets,
      switches,
      ports,
      portTaggedVlans,
      patchPanels,
      patchPanelPorts,
      outlets,
      devices,
      patchPlans,
      patchPlanItems,
      rackDeviceCategories,
      rackDevices,
      ipReservations,
    ] = await Promise.all([
      this.prisma.site.findMany({ where: { tenantId } }),
      this.prisma.building.findMany({ where: { tenantId } }),
      this.prisma.floor.findMany({ where: { tenantId } }),
      this.prisma.room.findMany({ where: { tenantId } }),
      this.prisma.rack.findMany({ where: { tenantId } }),
      this.prisma.vlan.findMany({ where: { tenantId } }),
      this.prisma.subnet.findMany({ where: { tenantId } }),
      // SNMP-Secrets (*Enc) werden bereits global per Prisma-`omit` entfernt.
      this.prisma.switch.findMany({ where: { tenantId } }),
      this.prisma.port.findMany({ where: { switch: { tenantId } } }),
      this.prisma.portTaggedVlan.findMany({ where: { port: { switch: { tenantId } } } }),
      this.prisma.patchPanel.findMany({ where: { tenantId } }),
      this.prisma.patchPanelPort.findMany({ where: { patchPanel: { tenantId } } }),
      this.prisma.outlet.findMany({ where: { tenantId } }),
      this.prisma.device.findMany({ where: { tenantId } }),
      this.prisma.patchPlan.findMany({ where: { tenantId } }),
      // doneById bleibt draußen: Benutzer sind nicht Teil des Mandanten-Backups (doneAt reicht als Häkchen).
      this.prisma.patchPlanItem.findMany({ where: { plan: { tenantId } }, omit: { doneById: true } }),
      this.prisma.rackDeviceCategory.findMany({ where: { tenantId } }),
      this.prisma.rackDevice.findMany({ where: { tenantId } }),
      this.prisma.ipReservation.findMany({ where: { tenantId } }),
    ]);

    return {
      version: SUPPORTED_BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      tenant: { name: tenant.name, patchPlanningEnabled: tenant.patchPlanningEnabled },
      sites,
      buildings,
      floors,
      rooms,
      racks,
      vlans,
      subnets,
      switches,
      ports,
      portTaggedVlans,
      patchPanels,
      patchPanelPorts,
      outlets,
      devices,
      patchPlans,
      patchPlanItems,
      rackDeviceCategories,
      rackDevices,
      ipReservations,
    };
  }

  /**
   * Export als ZIP-Archiv: `backup.json` plus die Rack-Fotos des Mandanten.
   * Fotos ohne erkennbaren Bildtyp werden übersprungen (Altbestand).
   */
  async exportArchive(tenantId: number) {
    const doc = await this.export(tenantId);
    const stored = await this.prisma.rackPhoto.findMany({
      where: { rack: { tenantId } },
      select: { rackId: true, mimeType: true, data: true },
    });
    const photos: BackupPhoto[] = [];
    for (const p of stored) {
      const mimeType = toImageType(p.mimeType);
      if (!mimeType) {
        this.logger.warn(`Rack-Foto ${p.rackId} übersprungen: unbekannter Typ „${p.mimeType}".`);
        continue;
      }
      photos.push({ rackId: p.rackId, mimeType, data: new Uint8Array(p.data) });
    }
    const date = new Date().toISOString().slice(0, 10);
    return {
      fileName: `backup-${safeName(doc.tenant.name)}-${date}.zip`,
      data: buildBackupArchive(doc, photos),
      photoCount: photos.length,
    };
  }

  /**
   * Vorschau eines Backups vor dem Import (geführter Workflow): prüft Struktur/
   * Version/Verweise und zählt die Datensätze je Typ, ohne etwas anzulegen.
   * Fotos werden nur gezählt – Fotos zu unbekannten Racks sind ein Hinweis,
   * kein Fehler.
   */
  preview({ doc, photos, notes }: ReadBackupResult) {
    const issues = validateBackupDocument(doc).map(formatIssue);
    const d = (doc && typeof doc === 'object' ? doc : {}) as Row;
    if (!Array.isArray(d.sites)) return { valid: false, issues, notes };
    const racks = rackIdsOf(d);
    const assignable = photos.filter((p) => racks.has(p.rackId)).length;
    const hints = [...notes];
    if (photos.length > assignable) {
      hints.push(`${photos.length - assignable} Foto(s) gehören zu keinem Rack der Sicherung und werden übergangen.`);
    }
    return {
      valid: issues.length === 0,
      version: d.version ?? null,
      tenantName: d.tenant?.name ?? null,
      exportedAt: d.exportedAt ?? null,
      counts: countLists(d),
      photos: { total: photos.length, assignable },
      issues,
      notes: hints,
    };
  }

  /**
   * Importiert ein Backup als NEUEN Mandanten (konfliktfrei, mit ID-Remapping).
   * Das Dokument wird vor der Transaktion strukturell validiert (400 mit
   * Pfadangabe); Datenbankfehler innerhalb der Transaktion werden nicht 1:1
   * an den Client gegeben.
   */
  async import({ doc, photos }: ReadBackupResult) {
    const issues = validateBackupDocument(doc);
    if (issues.length > 0) {
      const shown = issues.slice(0, 5).map(formatIssue).join('; ');
      throw new BadRequestException({
        statusCode: HttpStatus.BAD_REQUEST,
        error: 'Bad Request',
        message: `Backup-Datei ungültig (${issues.length}${issues.length >= 50 ? '+' : ''} Befunde): ${shown}`,
        issues: issues.map(formatIssue),
      });
    }
    const d = doc as Row;

    const baseName = `${d.tenant?.name ?? 'Import'} (Import)`;
    let name = baseName;
    for (let i = 2; await this.prisma.tenant.findUnique({ where: { name } }); i++) {
      name = `${baseName} ${i}`;
    }

    try {
      return await this.prisma.$transaction(async (tx) => this.importInto(tx, d, name, photos), {
        timeout: 120000,
        maxWait: 120000,
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError || e instanceof Prisma.PrismaClientValidationError) {
        const code = e instanceof Prisma.PrismaClientKnownRequestError ? e.code : 'Validation';
        const detail =
          e.message
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean)
            .pop() ?? '';
        this.logger.error(`Backup-Import fehlgeschlagen (${code}): ${detail}`);
        throw new BadRequestException(
          'Import fehlgeschlagen: Die Daten konnten nicht angelegt werden (Datenbankfehler, Details im Server-Log). Es wurde nichts importiert.',
        );
      }
      throw e;
    }
  }

  /** Eigentlicher Import innerhalb der Transaktion. Reihenfolge = FK-Abhängigkeiten. */
  private async importInto(tx: Prisma.TransactionClient, doc: Row, name: string, photos: BackupPhoto[]) {
    const tenant = await tx.tenant.create({
      data: { name, patchPlanningEnabled: !!doc.tenant?.patchPlanningEnabled },
    });
    const tid = tenant.id;

    const site: IdMap = {},
      building: IdMap = {},
      floor: IdMap = {},
      room: IdMap = {};
    const rack: IdMap = {},
      vlan: IdMap = {},
      sw: IdMap = {},
      panel: IdMap = {};
    const outlet: IdMap = {},
      panelPort: IdMap = {},
      port: IdMap = {},
      plan: IdMap = {};
    const category: IdMap = {},
      device: IdMap = {};
    const list = (k: string): Row[] => (Array.isArray(doc[k]) ? doc[k] : []);

    for (const s of list('sites')) {
      const c = await tx.site.create({
        data: { name: s.name, address: s.address ?? null, sortOrder: s.sortOrder ?? 0, tenantId: tid },
      });
      site[s.id] = c.id;
    }
    for (const b of list('buildings')) {
      const c = await tx.building.create({ data: { name: b.name, siteId: site[b.siteId], tenantId: tid } });
      building[b.id] = c.id;
    }
    for (const f of list('floors')) {
      const c = await tx.floor.create({
        data: { name: f.name, level: f.level ?? null, buildingId: building[f.buildingId], tenantId: tid },
      });
      floor[f.id] = c.id;
    }
    for (const r of list('rooms')) {
      const c = await tx.room.create({
        data: { name: r.name, description: r.description ?? null, floorId: floor[r.floorId], tenantId: tid },
      });
      room[r.id] = c.id;
    }
    for (const r of list('racks')) {
      const c = await tx.rack.create({
        data: {
          name: r.name,
          heightUnits: r.heightUnits ?? 42,
          description: r.description ?? null,
          roomId: r.roomId != null ? room[r.roomId] : null,
          tenantId: tid,
        },
      });
      rack[r.id] = c.id;
    }
    // Rack-Fotos aus dem Archiv. Die Zuordnung läuft über die IM BACKUP
    // enthaltene Rack-ID, die hier bereits auf die neu vergebene ID abgebildet
    // ist (`rack`-Map wie bei allen anderen Verweisen). Fotos zu unbekannten
    // Racks werden gezählt und gemeldet, brechen den Import aber nicht ab.
    // `upsert` statt `create`: ein Archiv könnte zwei Dateien zum selben Rack
    // enthalten (rackId ist eindeutig), die letzte gewinnt.
    let photosImported = 0;
    for (const p of photos) {
      const rackId = rack[p.rackId];
      if (rackId == null) continue;
      await tx.rackPhoto.upsert({
        where: { rackId },
        create: { rackId, mimeType: p.mimeType, data: p.data },
        update: { mimeType: p.mimeType, data: p.data },
      });
      photosImported++;
    }
    for (const c of list('rackDeviceCategories')) {
      const created = await tx.rackDeviceCategory.create({
        data: { name: c.name, color: c.color ?? '#607d8b', isBuiltin: !!c.isBuiltin, tenantId: tid },
      });
      category[c.id] = created.id;
    }
    for (const d of list('rackDevices')) {
      await tx.rackDevice.create({
        data: {
          name: d.name,
          categoryId: category[d.categoryId],
          rackId: d.rackId != null ? rack[d.rackId] : null,
          rackPosition: d.rackPosition ?? null,
          rackUnits: d.rackUnits ?? 1,
          managementIp: d.managementIp ?? null,
          serialNumber: d.serialNumber ?? null,
          description: d.description ?? null,
          tenantId: tid,
        },
      });
    }
    for (const v of list('vlans')) {
      const c = await tx.vlan.create({
        data: {
          vlanId: v.vlanId,
          name: v.name,
          color: v.color ?? '#1976d2',
          description: v.description ?? null,
          tenantId: tid,
        },
      });
      vlan[v.id] = c.id;
    }
    for (const s of list('subnets')) {
      await tx.subnet.create({
        data: {
          name: s.name,
          cidr: s.cidr,
          gateway: s.gateway ?? null,
          description: s.description ?? null,
          vlanId: s.vlanId != null ? vlan[s.vlanId] : null,
          tenantId: tid,
        },
      });
    }
    for (const s of list('switches')) {
      // SNMP-Zugangsdaten werden bewusst nicht importiert (nach Import neu konfigurieren).
      const c = await tx.switch.create({
        data: {
          hostname: s.hostname,
          kind: s.kind ?? 'SWITCH',
          vendor: s.vendor ?? null,
          model: s.model ?? null,
          managementIp: s.managementIp ?? null,
          serialNumber: s.serialNumber ?? null,
          firmware: s.firmware ?? null,
          rackId: s.rackId != null ? rack[s.rackId] : null,
          rackPosition: s.rackPosition ?? null,
          rackUnits: s.rackUnits ?? 1,
          portCount: s.portCount ?? 0,
          description: s.description ?? null,
          tenantId: tid,
        },
      });
      sw[s.id] = c.id;
    }
    for (const p of list('patchPanels')) {
      const c = await tx.patchPanel.create({
        data: {
          name: p.name,
          description: p.description ?? null,
          medium: p.medium ?? 'COPPER',
          rackId: p.rackId != null ? rack[p.rackId] : null,
          rackPosition: p.rackPosition ?? null,
          rackUnits: p.rackUnits ?? 1,
          portCount: p.portCount ?? 0,
          tenantId: tid,
        },
      });
      panel[p.id] = c.id;
    }
    for (const o of list('outlets')) {
      const c = await tx.outlet.create({
        data: {
          label: o.label,
          description: o.description ?? null,
          defective: !!o.defective,
          roomId: o.roomId != null ? room[o.roomId] : null,
          tenantId: tid,
        },
      });
      outlet[o.id] = c.id;
    }
    for (const pp of list('patchPanelPorts')) {
      const c = await tx.patchPanelPort.create({
        data: {
          number: pp.number,
          patchPanelId: panel[pp.patchPanelId],
          outletId: pp.outletId != null ? outlet[pp.outletId] : null,
          note: pp.note ?? null,
          color: pp.color ?? null,
          foreignUse: !!pp.foreignUse,
        },
      });
      panelPort[pp.id] = c.id;
    }
    // Zweiter Durchgang: Strecken zwischen Patchfeld-Ports (LWL, Self-Relation).
    for (const pp of list('patchPanelPorts')) {
      if (pp.linkedPanelPortId == null || panelPort[pp.id] == null || panelPort[pp.linkedPanelPortId] == null) continue;
      await tx.patchPanelPort.update({
        where: { id: panelPort[pp.id] },
        data: { linkedPanelPortId: panelPort[pp.linkedPanelPortId] },
      });
    }
    for (const p of list('ports')) {
      const c = await tx.port.create({
        data: {
          name: p.name,
          description: p.description ?? null,
          mode: p.mode ?? 'ACCESS',
          status: p.status ?? 'FREE',
          medium: p.medium ?? 'COPPER',
          speed: p.speed ?? null,
          duplex: p.duplex ?? null,
          macAddresses: p.macAddresses ?? [],
          switchId: sw[p.switchId],
          vlanId: p.vlanId != null ? vlan[p.vlanId] : null,
          patchPanelPortId: p.patchPanelPortId != null ? panelPort[p.patchPanelPortId] : null,
        },
      });
      port[p.id] = c.id;
    }
    // Zweiter Durchgang: Uplink-Gegenstellen (Self-Relation Port <-> Port).
    for (const p of list('ports')) {
      if (p.linkedPortId == null || port[p.id] == null || port[p.linkedPortId] == null) continue;
      await tx.port.update({
        where: { id: port[p.id] },
        data: {
          linkedPortId: port[p.linkedPortId],
          linkDiscoverySource: p.linkDiscoverySource ?? null,
          linkLastSeenAt: p.linkLastSeenAt ?? null,
        },
      });
    }
    for (const t of list('portTaggedVlans')) {
      await tx.portTaggedVlan.create({ data: { portId: port[t.portId], vlanId: vlan[t.vlanId] } });
    }
    for (const d of list('devices')) {
      const c = await tx.device.create({
        data: {
          name: d.name,
          type: d.type ?? 'OTHER',
          status: d.status ?? 'ACTIVE',
          ipAddress: d.ipAddress ?? null,
          macAddress: d.macAddress ?? null,
          roomId: d.roomId != null ? room[d.roomId] : null,
          outletId: d.outletId != null ? outlet[d.outletId] : null,
          portId: d.portId != null ? port[d.portId] : null,
          tenantId: tid,
          // Lifecycle-/Inventar-Metadaten
          serialNumber: d.serialNumber ?? null,
          commissionedAt: d.commissionedAt ?? null,
          decommissionedAt: d.decommissionedAt ?? null,
          warrantyUntil: d.warrantyUntil ?? null,
        },
      });
      device[d.id] = c.id;
    }
    // Zweiter Durchgang: Nachfolgegerät (Self-Relation Device -> Device).
    for (const d of list('devices')) {
      if (d.replacedById == null || device[d.id] == null || device[d.replacedById] == null) continue;
      await tx.device.update({ where: { id: device[d.id] }, data: { replacedById: device[d.replacedById] } });
    }
    for (const pl of list('patchPlans')) {
      const c = await tx.patchPlan.create({
        data: {
          title: pl.title,
          description: pl.description ?? null,
          status: pl.status ?? 'DRAFT',
          tenantId: tid,
          createdById: null,
          approvedAt: pl.approvedAt ?? null,
          implementedAt: pl.implementedAt ?? null,
        },
      });
      plan[pl.id] = c.id;
    }
    for (const it of list('patchPlanItems')) {
      await tx.patchPlanItem.create({
        data: {
          planId: plan[it.planId],
          action: it.action ?? 'CONNECT',
          switchPortId: port[it.switchPortId],
          patchPanelPortId: it.patchPanelPortId != null ? panelPort[it.patchPanelPortId] : null,
          // „Erledigt"-Häkchen: Zeitpunkt wird übernommen (alte Dateien: null), der Benutzer
          // nie – Benutzer sind nicht im Backup, eine fremde ID würde ins Leere zeigen.
          doneAt: it.doneAt ?? null,
          doneById: null,
          note: it.note ?? null,
        },
      });
    }
    const reservations = list('ipReservations');
    if (reservations.length > 0) {
      await tx.ipReservation.createMany({
        data: reservations.map((r) => ({
          ipAddress: r.ipAddress,
          hostname: r.hostname ?? null,
          description: r.description ?? null,
          tenantId: tid,
        })),
      });
    }

    return {
      tenantId: tid,
      name,
      counts: countLists(doc),
      photos: { imported: photosImported, skipped: photos.length - photosImported },
    };
  }
}

// Audit-Objekttyp festgeschrieben (= bisher aus dem Klassennamen abgeleitet) – nicht umbenennen.
@AuditObject('Backup')
@Controller('backup')
class BackupController {
  constructor(
    private readonly svc: BackupService,
    private readonly metrics: MetricsService,
  ) {}

  /**
   * Eingabe für Vorschau/Import: hochgeladene Datei (ZIP oder JSON) hat Vorrang,
   * sonst der bisherige JSON-Body `{ backup: … }` (Kompatibilität für Skripte).
   */
  private read(file: UploadedBackupFile | undefined, dto: ImportBackupDto): ReadBackupResult {
    if (file?.buffer) return readBackupFile(file.buffer);
    if (dto.backup) return { doc: dto.backup, photos: [], notes: [] };
    throw new BadRequestException('Keine Sicherungsdatei empfangen.');
  }

  // Lesezugriff auf die Massendaten eines Mandanten – als EXPORT protokolliert
  // (DSGVO: Nachvollziehbarkeit, wer wann welchen Mandanten exportiert hat).
  // Antwort ist ein ZIP-Archiv (backup.json + photos/), deshalb als Datei.
  @Roles(Role.ADMIN)
  @AuditAction('EXPORT')
  @AuditObject('Backup')
  @Get('tenant/:id/export')
  async export(@Param('id', ParseIntPipe) id: number, @Res({ passthrough: true }) res: Response) {
    const { fileName, data } = await this.svc.exportArchive(id);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    this.metrics.inc('backup_export');
    return new StreamableFile(data);
  }

  // Reine Prüfung ohne Schreibzugriff – kein Audit (und keine Maskierung des
  // großen Bodys). Der FileInterceptor greift nur bei multipart-Anfragen; ein
  // reiner JSON-Body läuft unverändert durch.
  @Roles(Role.ADMIN)
  @NoAudit()
  @Post('preview')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_ARCHIVE_BYTES, files: 1 } }))
  preview(@Body() dto: ImportBackupDto, @UploadedFile() file?: UploadedBackupFile) {
    return this.svc.preview(this.read(file, dto));
  }

  // Import legt einen neuen Mandanten an: objectId = neue Mandanten-ID,
  // newValue = Zusammenfassung (Name + Zähler) statt des kompletten Dokuments.
  @Roles(Role.ADMIN)
  @AuditObject('Backup', {
    idFrom: ({ result }) => (result as { tenantId?: number } | undefined)?.tenantId,
    newValueFrom: ({ result }) => result,
  })
  @Post('import')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_ARCHIVE_BYTES, files: 1 } }))
  async import(@Body() dto: ImportBackupDto, @UploadedFile() file?: UploadedBackupFile) {
    const res = await this.svc.import(this.read(file, dto));
    this.metrics.inc('backup_import');
    return res;
  }
}

@Module({
  controllers: [BackupController],
  providers: [BackupService],
  exports: [BackupService],
})
export class BackupModule {}
