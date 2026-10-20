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
import { CurrentUser, JwtUser } from '../common/decorators/current-user.decorator';
import { checkViewState, isSavedViewScope, normalizeViewName } from '../saved-views/saved-view-validation';
import { MetricsService } from '../common/metrics/metrics.service';
import { SUPPORTED_BACKUP_VERSION, validateBackupDocument, type BackupIssue } from './backup-validation';
import { referenceValues } from '../equipment/validation';
import { rackPhotoMetadata } from '../racks/racks.module';
import { derivePortStatus, portStatusSelect } from '../common/port-status/port-status.service';
import type { EquipmentField } from '../equipment/catalog';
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
  'buildings',
  'floors',
  'rooms',
  'racks',
  'rackPhotos', 'rackPhotoChecks', 'rackPhotoChanges',
  'vlans',
  'subnets',
  'switches',
  'ports',
  'patchPanels',
  'patchPanelPorts',
  'outlets',
  'devices',
  'rackDevices',
  'rackDeviceCategories',
  'patchPlans',
  'patchPlanItems',
  'ipReservations',
  'documentationRecords',
  'documentationEvents',
  'walkthroughDrafts',
  'savedViews',
  'objectResources',
  'issueWorkflows',
  'floorPlans',
  'floorPlanAreas',
  'equipmentTypes', 'equipmentProfiles', 'equipmentEndpoints', 'equipmentConnections',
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
  async exportOutcome(tenantId: number, status: 'DONE' | 'FAILED') {
    try {
      const value = { status, at: new Date().toISOString() };
      await this.prisma.maintenanceRecord.upsert({ where: { key: 'backup:tenant:' + tenantId }, create: { key: 'backup:tenant:' + tenantId, value }, update: { value } });
    } catch { this.logger.warn('Sicherungsstatus konnte nicht gespeichert werden.'); }
  }

  async export(tenantId: number, db: Prisma.TransactionClient | PrismaService = this.prisma) {
    const tenant = await db.tenant.findUnique({ where: { id: tenantId } });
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
      documentationRecords,
      documentationEvents,
      walkthroughDrafts,
      savedViews,
      objectResources,
      issueWorkflows,
      floorPlans,
      floorPlanAreas,
      equipmentTypes, equipmentProfiles, equipmentEndpoints, equipmentConnections,
      rackPhotos, rackPhotoChecks, rackPhotoChanges,
    ] = await Promise.all([
      db.site.findMany({ where: { tenantId } }),
      db.building.findMany({ where: { tenantId } }),
      db.floor.findMany({ where: { tenantId } }),
      db.room.findMany({ where: { tenantId } }),
      db.rack.findMany({ where: { tenantId } }),
      db.vlan.findMany({ where: { tenantId } }),
      db.subnet.findMany({ where: { tenantId } }),
      // SNMP-Secrets (*Enc) werden bereits global per Prisma-`omit` entfernt.
      db.switch.findMany({ where: { tenantId } }),
      db.port.findMany({ where: { switch: { tenantId } } }),
      db.portTaggedVlan.findMany({ where: { port: { switch: { tenantId } } } }),
      db.patchPanel.findMany({ where: { tenantId } }),
      db.patchPanelPort.findMany({ where: { patchPanel: { tenantId } } }),
      db.outlet.findMany({ where: { tenantId } }),
      db.device.findMany({ where: { tenantId } }),
      db.patchPlan.findMany({ where: { tenantId } }),
      // doneById bleibt draußen: Benutzer sind nicht Teil des Mandanten-Backups (doneAt reicht als Häkchen).
      db.patchPlanItem.findMany({ where: { plan: { tenantId } }, omit: { doneById: true } }),
      db.rackDeviceCategory.findMany({ where: { tenantId } }),
      db.rackDevice.findMany({ where: { tenantId } }),
      db.ipReservation.findMany({ where: { tenantId } }),
      db.documentationRecord.findMany({ where: { tenantId } }),
      db.documentationEvent.findMany({ where: { tenantId } }),
      db.walkthroughDraft.findMany({ where: { tenantId } }),
      db.savedView.findMany({ where: { tenantId }, select: { scope: true, name: true, state: true, user: { select: { name: true } } } }),
      db.objectResource.findMany({ where: { tenantId } }),
      db.issueWorkflow.findMany({ where: { tenantId } }),
      db.floorPlan.findMany({ where: { tenantId } }),
      db.floorPlanArea.findMany({ where: { plan: { tenantId } } }),
      db.equipmentTypeDefinition.findMany({ where: { tenantId } }),
      db.equipmentProfile.findMany({ where: { tenantId } }),
      db.equipmentEndpoint.findMany({ where: { tenantId } }),
      db.equipmentConnection.findMany({ where: { tenantId } }),
      db.rackPhoto.findMany({ where: { rack: { tenantId } }, select: { ...rackPhotoMetadata, rackId: true } }),
      db.rackPhotoCheck.findMany({ where: { photo: { rack: { tenantId } } } }),
      db.rackPhotoChange.findMany({ where: { rack: { tenantId } } }),
    ]);

    const current: Record<string, Set<number>> = { room: new Set(rooms.map(x => x.id)), rack: new Set(racks.map(x => x.id)), rackdevice: new Set(rackDevices.map(x => x.id)), patchplan: new Set(patchPlans.map(x => x.id)), switch: new Set(switches.map(x => x.id)), device: new Set(devices.map(x => x.id)), outlet: new Set(outlets.map(x => x.id)), patchpanel: new Set(patchPanels.map(x => x.id)), port: new Set(ports.map(x => x.id)), panelport: new Set(patchPanelPorts.map(x => x.id)), tenant: new Set([tenantId]) };
    // Restore allocates new IDs in export order. Preserve source order so room
    // checks/drafts that enumerate by ID do not change solely during restore.
    outlets.sort((a, b) => a.id - b.id);
    devices.sort((a, b) => a.id - b.id);
    current.rackdevice = new Set(rackDevices.map(x => x.id));
    return {
      version: SUPPORTED_BACKUP_VERSION,
      rackPhotos, rackPhotoChecks, rackPhotoChanges,
      floorPlans,
      floorPlanAreas,
      equipmentTypes, equipmentProfiles, equipmentEndpoints, equipmentConnections,
      exportedAt: new Date().toISOString(),
      tenant: { name: tenant.name, patchPlanningEnabled: tenant.patchPlanningEnabled, topologyScanEnabled: tenant.topologyScanEnabled, topologyScanInterval: tenant.topologyScanInterval },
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
      documentationRecords: documentationRecords.filter(r => current[r.kind]?.has(r.objectId)),
      documentationEvents,
      walkthroughDrafts,
      savedViews,
      objectResources: objectResources.filter(r => current[r.kind]?.has(r.objectId)),
      issueWorkflows,
    };
  }

  /**
   * Export als ZIP-Archiv: `backup.json` plus die Rack-Fotos des Mandanten.
   * Fotos ohne erkennbaren Bildtyp werden übersprungen (Altbestand).
   */
  async exportArchive(tenantId: number) {
    const { doc, stored } = await this.prisma.$transaction(async tx => ({
      doc: await this.export(tenantId, tx),
      stored: await tx.rackPhoto.findMany({ where: { rack: { tenantId } }, select: { id: true, rackId: true, mimeType: true, data: true } }),
    }), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30000 });
    const photos: BackupPhoto[] = [];
    for (const p of stored) {
      const mimeType = toImageType(p.mimeType);
      if (!mimeType) {
        this.logger.warn(`Rack-Foto ${p.rackId} übersprungen: unbekannter Typ „${p.mimeType}".`);
        continue;
      }
      photos.push({ rackId: p.rackId, photoId: p.id, mimeType, data: new Uint8Array(p.data) });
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
    if (Array.isArray(d.rackPhotos) && d.rackPhotos.some((meta: Row) => photos.filter(p => p.photoId === meta.id && p.rackId === meta.rackId).length !== 1)) issues.push('rackPhotos: Die Fotohistorie benötigt das vollständige ZIP-Archiv mit allen Bilddateien.');
    const hints = [...notes];
    if (d.documentationRecords?.length) hints.push('Prüfzeitpunkte und Bemerkungen werden erhalten; globale Benutzer-IDs werden nicht übernommen.');
    if (d.savedViews?.length) hints.push('Gespeicherte Ansichten werden dem importierenden Benutzer zugeordnet.');
    if (d.issueWorkflows?.length) hints.push('Zuständigkeiten bleiben nur für vorhandene Administratoren erhalten. Hinweise auf nicht mitgesicherte Scans werden ausgelassen.');
    hints.push('SNMP-Geheimnisse, Benutzer, MFA-/SSO-Geheimnisse und allgemeine Auditdaten werden nicht übernommen. Nach dem Import Zugangsdaten neu einrichten.');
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
  async import({ doc, photos }: ReadBackupResult, ownerId?: number) {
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
    if (Array.isArray(d.rackPhotos) && d.rackPhotos.some((meta: Row) => photos.filter(p => p.photoId === meta.id && p.rackId === meta.rackId).length !== 1)) {
      throw new BadRequestException('Die Fotohistorie benötigt das vollständige ZIP-Archiv mit allen Bilddateien.');
    }

    const baseName = `${d.tenant?.name ?? 'Import'} (Import)`;
    let name = baseName;
    for (let i = 2; await this.prisma.tenant.findUnique({ where: { name } }); i++) {
      name = `${baseName} ${i}`;
    }

    try {
      return await this.prisma.$transaction(async (tx) => this.importInto(tx, d, name, photos, ownerId), {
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
  private async importInto(tx: Prisma.TransactionClient, doc: Row, name: string, photos: BackupPhoto[], ownerId?: number) {
    // Preserve the backup revision/history instead of creating synthetic
    // changes for every restored row. Local to this one import transaction.
    await tx.$executeRaw`SELECT set_config('nv.rack_photo_restore', 'on', true)`;
    const tenant = await tx.tenant.create({
      data: { name, patchPlanningEnabled: !!doc.tenant?.patchPlanningEnabled, topologyScanEnabled: !!doc.tenant?.topologyScanEnabled, topologyScanInterval: doc.tenant?.topologyScanInterval ?? 24 },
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
      device: IdMap = {}, subnet: IdMap = {}, rackDevice: IdMap = {};
    const list = (k: string): Row[] => (Array.isArray(doc[k]) ? doc[k] : []);
    const importedCounts: Record<string, number> = countLists(doc);
    for (const key of ['objectResources', 'issueWorkflows', 'documentationRecords', 'savedViews']) importedCounts[key] = 0;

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
          photoRevision: r.photoRevision ?? 0,
        },
      });
      rack[r.id] = c.id;
    }
    // Rack-Fotos aus dem Archiv. Die Zuordnung läuft über die IM BACKUP
    // enthaltene Rack-ID, die hier bereits auf die neu vergebene ID abgebildet
    // ist (`rack`-Map wie bei allen anderen Verweisen). Fotos zu unbekannten
    // Racks werden gezählt und gemeldet, brechen den Import aber nicht ab.
    // Jede Version bekommt eine neue ID; die aktive Version und Prüfnachweise
    // werden über dieselbe Foto-ID-Abbildung wieder verbunden.
    let photosImported = 0;
    const photoMap: IdMap = {};
    for (const p of photos) {
      const rackId = rack[p.rackId];
      if (rackId == null) continue;
      const meta = p.photoId == null ? null : list('rackPhotos').find(item => item.id === p.photoId && item.rackId === p.rackId);
      const created = await tx.rackPhoto.create({ data: {
        rackId, mimeType: p.mimeType, data: p.data,
        uploadedAt: meta?.uploadedAt ?? new Date(), capturedAt: meta?.capturedAt ?? null,
        uploadedByName: meta?.uploadedByName ?? null, comment: meta?.comment ?? null,
        baselineRevision: meta ? meta.baselineRevision ?? null : 0,
        checkedRevision: meta?.checkedRevision ?? null, checkedAt: meta?.checkedAt ?? null, checkedByName: meta?.checkedByName ?? null,
      } });
      if (p.photoId != null) photoMap[p.photoId] = created.id;
      else await tx.rack.update({ where: { id: rackId }, data: { activePhotoId: created.id } });
      photosImported++;
    }
    for (const r of list('racks')) if (r.activePhotoId != null && photoMap[r.activePhotoId]) await tx.rack.update({ where: { id: rack[r.id] }, data: { activePhotoId: photoMap[r.activePhotoId] } });
    for (const item of list('rackPhotoChecks')) await tx.rackPhotoCheck.create({ data: { photoId: photoMap[item.photoId], revision: item.revision, checkedAt: item.checkedAt ?? new Date(), checkedByName: item.checkedByName ?? null, note: item.note ?? null } });
    for (const c of list('rackDeviceCategories')) {
      const created = await tx.rackDeviceCategory.create({
        data: { name: c.name, color: c.color ?? '#607d8b', isBuiltin: !!c.isBuiltin, tenantId: tid },
      });
      category[c.id] = created.id;
    }
    for (const d of list('rackDevices')) {
      const created = await tx.rackDevice.create({
        data: {
          name: d.name,
          hostname: d.hostname ?? null, vendor: d.vendor ?? null, model: d.model ?? null, firmware: d.firmware ?? null,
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
      rackDevice[d.id] = created.id;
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
      const created = await tx.subnet.create({
        data: {
          name: s.name,
          cidr: s.cidr,
          gateway: s.gateway ?? null,
          description: s.description ?? null,
          vlanId: s.vlanId != null ? vlan[s.vlanId] : null,
          tenantId: tid,
        },
      });
      subnet[s.id] = created.id;
    }
    for (const s of list('switches')) {
      // SNMP-Zugangsdaten werden bewusst nicht importiert (nach Import neu konfigurieren).
      const c = await tx.switch.create({
        data: {
          hostname: s.hostname,
          displayName: s.displayName ?? null,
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
          hostname: d.hostname ?? null, vendor: d.vendor ?? null, model: d.model ?? null, firmware: d.firmware ?? null,
          status: d.status ?? 'ACTIVE',
          wiredConnectionExpected: d.wiredConnectionExpected ?? true,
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
          completionNote: pl.completionNote ?? null,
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
          macAddress: r.macAddress ?? null,
          hostname: r.hostname ?? null,
          description: r.description ?? null,
          tenantId: tid,
        })),
      });
    }

    const floorPlan: IdMap = {};
    for (const p of list('floorPlans')) {
      const created = await tx.floorPlan.create({ data: { tenantId: tid, floorId: floor[p.floorId], name: p.name, fileName: p.fileName, contentType: p.contentType, content: p.content, preview: p.preview, page: p.page, width: p.width, height: p.height, ...(p.createdAt ? { createdAt: p.createdAt } : {}) } });
      floorPlan[p.id] = created.id;
    }
    for (const a of list('floorPlanAreas')) {
      await tx.floorPlanArea.create({ data: { planId: floorPlan[a.planId], roomId: room[a.roomId], x: a.x, y: a.y, width: a.width, height: a.height } });
    }
    const targets: Record<string, IdMap> = { room, rack, switch: sw, rackdevice: rackDevice, device, outlet, patchpanel: panel, port, panelport: panelPort, patchplan: plan };
    const equipmentType: IdMap = {}, equipmentProfile: IdMap = {}, equipmentEndpoint: IdMap = {}, equipmentConnection: IdMap = {};
    for (const t of list('equipmentTypes')) {
      const created = await tx.equipmentTypeDefinition.create({ data: { tenantId: tid, key: t.key, name: t.name, icon: t.icon, color: t.color, target: t.target, builtin: !!t.builtin, archived: !!t.archived, fields: t.fields, capabilities: t.capabilities } });
      equipmentType[t.id] = created.id;
    }
    for (const p of list('equipmentProfiles')) {
      const definition = list('equipmentTypes').find(t => t.id === p.typeId);
      const values = structuredClone(p.values);
      for (const ref of referenceValues(definition!.fields as EquipmentField[], values)) ref.id = targets[String(ref.kind)][Number(ref.id)];
      const created = await tx.equipmentProfile.create({ data: { tenantId: tid, typeId: equipmentType[p.typeId], switchId: p.switchId != null ? sw[p.switchId] : null, rackDeviceId: p.rackDeviceId != null ? rackDevice[p.rackDeviceId] : null, deviceId: p.deviceId != null ? device[p.deviceId] : null, rackId: p.rackId != null ? rack[p.rackId] : null, rackPosition: p.rackPosition ?? null, rackUnits: p.rackUnits ?? 1, roomId: p.roomId != null ? room[p.roomId] : null, values } });
      equipmentProfile[p.id] = created.id;
    }
    for (const e of list('equipmentEndpoints')) {
      const created = await tx.equipmentEndpoint.create({ data: { tenantId: tid, profileId: equipmentProfile[e.profileId], name: e.name, category: e.category, connector: e.connector, role: e.role, direction: e.direction, attributes: e.attributes, portId: e.portId != null ? port[e.portId] : null, sourceField: e.sourceField ?? null, sourceIndex: e.sourceIndex ?? null } });
      equipmentEndpoint[e.id] = created.id;
    }
    for (const c of list('equipmentConnections')) {
      const created = await tx.equipmentConnection.create({ data: { tenantId: tid, aId: equipmentEndpoint[c.aId], bId: equipmentEndpoint[c.bId], cableId: c.cableId ?? null, note: c.note ?? null } });
      equipmentConnection[c.id] = created.id;
    }
    const changeObjects: Record<string, IdMap> = { Rack: rack, Switch: sw, PatchPanel: panel, RackDevice: rackDevice, Port: port, PatchPanelPort: panelPort, Device: device, EquipmentConnection: equipmentConnection };
    const changeRefs: Record<string, IdMap> = { rackId: rack, roomId: room, patchPanelPortId: panelPort, linkedPanelPortId: panelPort, linkedPortId: port, portId: port, outletId: outlet, categoryId: category, aId: equipmentEndpoint, bId: equipmentEndpoint };
    const remapChange = (value: Row | null): Prisma.InputJsonObject | undefined => value ? Object.fromEntries(Object.entries(value).map(([key, id]) => [key, changeRefs[key] && id != null ? changeRefs[key][Number(id)] ?? -Math.abs(Number(id)) : id])) as Prisma.InputJsonObject : undefined;
    for (const item of list('rackPhotoChanges')) await tx.rackPhotoChange.create({ data: {
      rackId: rack[item.rackId], revision: item.revision, objectType: item.objectType,
      objectId: changeObjects[item.objectType]?.[item.objectId] ?? -Math.abs(item.objectId), objectName: item.objectName,
      action: item.action, oldValue: remapChange(item.oldValue), newValue: remapChange(item.newValue), createdAt: item.createdAt ?? new Date(),
    } });
    for (const resource of list('objectResources')) {
      const objectId = resource.kind === 'tenant' ? tid : targets[resource.kind]?.[resource.objectId];
      if (!objectId) continue;
      const data = { ...resource.data };
      if (resource.category === 'COMMENT' || resource.category === 'TASK') {
        data.authorId = null;
        if (resource.category === 'TASK') data.assigneeId = null;
      }
      if (resource.category === 'CABLE' && data.connectionKey) {
        try {
          const [kind, oldId, ...endpoints] = JSON.parse(data.connectionKey);
          const maps = kind === 'port' ? [panelPort, device, port] : kind === 'panelport' ? [outlet, port, panelPort] : [panelPort];
          data.connectionKey = JSON.stringify([kind, targets[kind]?.[oldId] ?? -Math.abs(oldId), ...endpoints.map((endpoint: number | null, index: number) => endpoint === null ? null : maps[index]?.[endpoint] ?? -Math.abs(endpoint))]);
        } catch { data.connectionKey = 'Zuordnung nach Wiederherstellung prüfen'; }
      }
      await tx.objectResource.create({ data: { tenantId: tid, kind: resource.kind, objectId, category: resource.category, name: resource.name, content: resource.content ?? null, contentType: resource.contentType ?? null, data: data as Prisma.InputJsonObject } });
      importedCounts.objectResources++;
    }
    for (const workflow of list('issueWorkflows')) {
      const [type, kind, id] = workflow.key.split(':');
      const mapped = targets[kind.toLowerCase()]?.[Number(id)];
      if (!mapped) continue;
      const assignee = workflow.assigneeEmail ? await tx.user.findFirst({ where: { email: workflow.assigneeEmail, role: Role.ADMIN }, select: { email: true } }) : null;
      await tx.issueWorkflow.create({ data: { tenantId: tid, key: [type, kind, mapped].join(':'), assigneeEmail: assignee?.email ?? null, reason: workflow.reason ?? null, deferredUntil: workflow.deferredUntil ?? null } });
      importedCounts.issueWorkflows++;
    }
    for (const record of list('documentationRecords')) {
      const objectId = targets[record.kind]?.[record.objectId];
      if (!objectId) continue;
      await tx.documentationRecord.create({ data: { tenantId: tid, kind: record.kind, objectId, checkedAt: record.checkedAt ?? null, checkedById: null, checkedFingerprint: record.checkedFingerprint ?? null, exportedAt: record.exportedAt ?? null, exportedFingerprint: record.exportedFingerprint ?? null, note: record.note ?? null } });
      importedCounts.documentationRecords++;
    }
    for (const event of list('documentationEvents')) {
      await tx.documentationEvent.create({ data: { tenantId: tid, kind: event.kind, objectId: targets[event.kind]?.[event.objectId] ?? -Math.abs(event.objectId), objectName: event.objectName, checkedAt: event.checkedAt ?? new Date(), checkedByName: event.checkedByName ?? null, fingerprint: event.fingerprint, note: event.note ?? null } });
    }
    const remapPositions = (raw: unknown): Record<string, unknown> => Object.fromEntries(Object.entries(raw && typeof raw === 'object' ? raw : {}).flatMap(([key, value]) => {
      const [kind, oldId] = key.split(':'); const mapped = (kind === 'outlet' ? outlet : kind === 'device' ? device : {})[Number(oldId)];
      return mapped ? [[kind + ':' + mapped, value]] : [];
    }));
    for (const draft of list('walkthroughDrafts')) {
      const state = { ...draft.state, checked: remapPositions(draft.state?.checked), notes: remapPositions(draft.state?.notes) };
      delete state.version;
      await tx.walkthroughDraft.create({ data: { tenantId: tid, roomId: room[draft.roomId], fingerprint: draft.fingerprint, state: state as Prisma.InputJsonObject } });
    }
    if (ownerId) {
      const taken = new Set<string>();
      const filterMaps: Record<string, IdMap> = { site, siteId: site, building, buildingId: building, floor, floorId: floor, room, roomId: room, rack, rackId: rack, switch: sw, switchId: sw, vlan, vlanId: vlan, subnet, subnetId: subnet };
      for (const view of list('savedViews')) {
        const normalized = normalizeViewName(view.name);
        if (!normalized || !isSavedViewScope(view.scope) || !checkViewState(view.state).ok) continue;
        let viewName = normalized; let suffix = 1;
        while (taken.has(view.scope + ':' + viewName)) viewName = normalized.slice(0, 50) + ' (' + ++suffix + ')';
        taken.add(view.scope + ':' + viewName);
        const state = { ...view.state };
        for (const [key, map] of Object.entries(filterMaps)) {
          if (state[key] != null && state[key] !== '') state[key] = map[Number(state[key])] ?? null;
        }
        await tx.savedView.create({ data: { tenantId: tid, userId: ownerId, scope: view.scope, name: viewName, state } });
        importedCounts.savedViews++;
      }
    }
    // Older backups called an empty patch FREE. Recalculate only after every
    // device and connection is restored, using the same rule as live changes.
    if (Object.keys(port).length) for (const restored of await tx.port.findMany({ where: { switch: { tenantId: tid } }, select: portStatusSelect })) {
      if (['ERROR', 'RESERVED'].includes(restored.status)) continue;
      const status = derivePortStatus(restored);
      if (status !== restored.status) await tx.port.update({ where: { id: restored.id }, data: { status } });
    }
    return {
      tenantId: tid,
      name,
      counts: importedCounts,
      skipped: Object.fromEntries(Object.entries(countLists(doc)).map(([key, count]) => [key, count - importedCounts[key]]).filter(([, count]) => Number(count) > 0)),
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
    try {
      const { fileName, data } = await this.svc.exportArchive(id);
      await this.svc.exportOutcome(id, 'DONE');
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      this.metrics.inc('backup_export');
      return new StreamableFile(data);
    } catch (error) { await this.svc.exportOutcome(id, 'FAILED'); throw error; }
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
  async import(@Body() dto: ImportBackupDto, @CurrentUser() user: JwtUser, @UploadedFile() file?: UploadedBackupFile) {
    const res = await this.svc.import(this.read(file, dto), user.id);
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
