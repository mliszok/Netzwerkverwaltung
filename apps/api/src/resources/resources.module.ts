import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, ParseIntPipe, Post, Put, Res, StreamableFile } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { IsDateString, IsEmail, IsIn, IsInt, IsObject, IsOptional, IsString, MaxLength } from 'class-validator';
import type { Response } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { Roles } from '../common/decorators/roles.decorator';
import { AuditObject } from '../common/decorators/audit-object.decorator';
import { RESOURCE_KINDS, validateAttachment, validateCable } from './resource-validation';
class ResourceDto {
  @IsIn(['ATTACHMENT', 'CABLE', 'INTEGRATION', 'COMMENT', 'TASK']) category!: string;
  @IsString() @MaxLength(255) name!: string;
  @IsObject() data!: Record<string, unknown>;
  @IsOptional() @IsString() @MaxLength(100) contentType?: string;
  @IsOptional() @IsString() @MaxLength(2800000) content?: string;
  @IsOptional() @IsDateString() expectedUpdatedAt?: string;
}
class WorkflowDto {
  @IsString() @MaxLength(255) key!: string;
  @IsOptional() @IsEmail() assigneeEmail?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) reason?: string;
  @IsOptional() @IsDateString() deferredUntil?: string | null;
  @IsOptional() @IsDateString() expectedUpdatedAt?: string;
}
class FeedRowDto {
  @IsInt() deviceId!: number;
  @IsDateString() expectedUpdatedAt!: string;
  @IsOptional() @IsString() @MaxLength(255) name?: string;
  @IsOptional() @IsString() @MaxLength(255) ipAddress?: string;
}
@Injectable()
export class ResourcesService {
  constructor(private prisma: PrismaService, private tenant: TenantContext) {}
  async assertObject(kind: string, id: number, db: Prisma.TransactionClient | PrismaService = this.prisma) {
    if (!RESOURCE_KINDS.includes(kind as typeof RESOURCE_KINDS[number])) throw new BadRequestException('Unbekannter Objekttyp.');
    const tenantId = this.tenant.requireTenantId(), where = { id, tenantId };
    const object = kind === 'device' ? await db.device.findFirst({ where })
      : kind === 'outlet' ? await db.outlet.findFirst({ where })
      : kind === 'patchpanel' ? await db.patchPanel.findFirst({ where })
      : kind === 'room' ? await db.room.findFirst({ where })
      : kind === 'rack' ? await db.rack.findFirst({ where })
      : kind === 'switch' ? await db.switch.findFirst({ where })
      : kind === 'rackdevice' ? await db.rackDevice.findFirst({ where })
      : kind === 'patchplan' ? await db.patchPlan.findFirst({ where })
      : kind === 'port' ? await db.port.findFirst({ where: { id, switch: { tenantId } }, include: { device: { select: { id: true } }, linkedFrom: { select: { id: true } } } })
      : kind === 'panelport' ? await db.patchPanelPort.findFirst({ where: { id, patchPanel: { tenantId } }, include: { switchPort: { select: { id: true } }, linkedFromPanelPort: { select: { id: true } } } })
      : id === tenantId ? await db.tenant.findUnique({ where: { id } }) : null;
    if (!object) throw new NotFoundException('Objekt nicht gefunden.');
    return object;
  }
  async connection(kind: string, id: number, db: Prisma.TransactionClient | PrismaService = this.prisma) {
    await this.assertObject(kind, id, db);
    const tenantId = this.tenant.requireTenantId();
    if (kind === 'port') {
      const p = await db.port.findFirstOrThrow({ where: { id, switch: { tenantId } }, include: { device: true, linkedFrom: true } });
      return JSON.stringify(['port', id, p.patchPanelPortId, p.device?.id ?? null, p.linkedPortId ?? p.linkedFrom?.id ?? null]);
    }
    if (kind === 'panelport') {
      const p = await db.patchPanelPort.findFirstOrThrow({ where: { id, patchPanel: { tenantId } }, include: { switchPort: true, linkedFromPanelPort: true } });
      return JSON.stringify(['panelport', id, p.outletId, p.switchPort?.id ?? null, p.linkedPanelPortId ?? p.linkedFromPanelPort?.id ?? null]);
    }
    if (kind === 'outlet') {
      const p = await db.outlet.findFirstOrThrow({ where: { id, tenantId }, include: { patchPanelPort: true } });
      return JSON.stringify(['outlet', id, p.patchPanelPort?.id ?? null]);
    }
    return null;
  }
  async list(kind: string, id: number) {
    await this.assertObject(kind, id);
    const resources = await this.prisma.objectResource.findMany({ where: { tenantId: this.tenant.requireTenantId(), kind, objectId: id }, omit: { content: true }, orderBy: { id: 'asc' } });
    const connectionKey = await this.connection(kind, id);
    return resources.map(resource => ({ ...resource, connectionChanged: resource.category === 'CABLE' && (resource.data as Record<string, unknown>).connectionKey !== connectionKey }));
  }
  async save(kind: string, id: number, dto: ResourceDto, resourceId?: number) {
    await this.assertObject(kind, id);
    if (!dto.name.trim()) throw new BadRequestException('Name ist erforderlich.');
    if (Buffer.byteLength(JSON.stringify(dto.data)) > 32768) throw new BadRequestException('Zusatzdaten zu groß.');
    let content: string | null = null, contentType: string | null = null;
    let data = dto.data;
    if (dto.category === 'ATTACHMENT') {
      const error = validateAttachment(dto.content, dto.contentType);
      if (error) throw new BadRequestException(error);
      content = dto.content!; contentType = dto.contentType!;
      data = { size: Buffer.from(content, 'base64').length };
    } else if (dto.category === 'CABLE') {
      if (!['port', 'panelport', 'outlet'].includes(kind)) throw new BadRequestException('Kabeldaten sind nur an Ports oder Datendosen möglich.');
      const error = validateCable(data);
      if (error) throw new BadRequestException(error);
      data = { ...data };
    } else if (dto.category === 'COMMENT' || dto.category === 'TASK') {
      if (kind === 'tenant') throw new BadRequestException('Kommentare und Aufgaben benötigen ein Dokumentationsobjekt.');
      if (Object.keys(data).some(key => !['text', 'status', 'assigneeId', 'dueAt'].includes(key)) || typeof data.text !== 'string' || !data.text.trim() || data.text.length > 8000) throw new BadRequestException('Kommentar / Aufgabenbeschreibung mit 1 bis 8000 Zeichen eingeben.');
      if (dto.category === 'TASK') {
        if (!['OPEN', 'IN_PROGRESS', 'DONE'].includes(String(data.status))) throw new BadRequestException('Aufgabenstatus ungültig.');
        if (data.dueAt != null && (typeof data.dueAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data.dueAt) || !Number.isFinite(Date.parse(data.dueAt)) || new Date(data.dueAt).toISOString().slice(0, 10) !== data.dueAt)) throw new BadRequestException('Fälligkeit als gültiges Datum angeben.');
        if (data.assigneeId != null && (!Number.isInteger(data.assigneeId) || !await this.prisma.user.findFirst({ where: { id: data.assigneeId as number, OR: [{ role: Role.ADMIN }, { tenants: { some: { tenantId: this.tenant.requireTenantId() } } }] } }))) throw new BadRequestException('Zuständige Person besitzt keinen Mandantenzugriff.');
      } else if (Object.keys(data).some(key => key !== 'text')) throw new BadRequestException('Unbekanntes Kommentarfeld.');
      data = { ...data, text: data.text.trim() };
    } else {
      if (!this.tenant.isAdmin || kind !== 'tenant') throw new BadRequestException('Abgleichquellen werden durch Administratoren im Mandanten eingerichtet.');
      if (!['MONITORING', 'DHCP', 'DNS'].includes(String(data.source)) || !Array.isArray(data.ownedFields) || data.ownedFields.some(field => !['name', 'ipAddress'].includes(String(field)))) throw new BadRequestException('Quelle und Datenhoheit (Name / IP-Adresse) festlegen.');
      data = { source: data.source, ownedFields: data.ownedFields, description: String(data.description ?? '').slice(0, 2000) };
    }
    return this.prisma.$transaction(async tx => {
      await this.assertObject(kind, id, tx);
      if (dto.category === 'CABLE') data = { ...data, connectionKey: await this.connection(kind, id, tx) };
      if (resourceId) {
        const existing = await tx.objectResource.findFirst({ where: { id: resourceId, tenantId: this.tenant.requireTenantId(), kind, objectId: id } });
        if (!existing) throw new NotFoundException('Eintrag nicht gefunden.');
        if (existing.category === 'INTEGRATION' && !this.tenant.isAdmin) throw new ForbiddenException('Abgleichquellen benötigen Administratorrechte.');
        if (existing.category === 'INTEGRATION' && (existing.data as Record<string, unknown>).provider) throw new BadRequestException('Monitoring-Verbindungen im Bereich Monitoring bearbeiten.');
        if (existing.category !== dto.category) throw new BadRequestException('Der Eintragstyp kann nicht geändert werden.');
        if (dto.category === 'COMMENT' || dto.category === 'TASK') {
          const previous = existing.data as Record<string, unknown>;
          if (dto.category === 'COMMENT' && previous.authorId !== this.tenant.userId && !this.tenant.isAdmin) throw new ForbiddenException('Kommentare anderer Personen können nur Administratoren bearbeiten.');
          data = { ...data, authorId: previous.authorId, authorName: previous.authorName,
            ...(dto.category === 'TASK' ? { completedAt: data.status === 'DONE' ? previous.completedAt ?? new Date().toISOString() : null } : {}) };
        }
      } else if (dto.category === 'COMMENT' || dto.category === 'TASK') {
        const author = await tx.user.findUniqueOrThrow({ where: { id: this.tenant.userId! }, select: { name: true } });
        data = { ...data, authorId: this.tenant.userId, authorName: author.name,
          ...(dto.category === 'TASK' ? { completedAt: data.status === 'DONE' ? new Date().toISOString() : null } : {}) };
      }
      const values = { category: dto.category, name: dto.name.trim(), data: data as Prisma.InputJsonObject, content, contentType };
      if (resourceId) {
        const result = await tx.objectResource.updateMany({ where: { id: resourceId, tenantId: this.tenant.requireTenantId(), kind, objectId: id, updatedAt: dto.expectedUpdatedAt ? new Date(dto.expectedUpdatedAt) : new Date(0) }, data: values });
        if (result.count !== 1) throw new ConflictException('Zusatzdaten wurden geändert. Neu laden und vergleichen.');
      } else {
        const created = await tx.objectResource.create({ data: { ...values, tenantId: this.tenant.requireTenantId(), kind, objectId: id } });
        resourceId = created.id;
      }
      return tx.objectResource.findUnique({ where: { id: resourceId }, omit: { content: true } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async remove(kind: string, id: number, resourceId: number) {
    await this.assertObject(kind, id);
    const where = { id: resourceId, tenantId: this.tenant.requireTenantId(), kind, objectId: id };
    const existing = await this.prisma.objectResource.findFirst({ where });
    if (existing?.category === 'INTEGRATION' && (existing.data as Record<string, unknown>).provider) throw new BadRequestException('Monitoring-Verbindungen im Bereich Monitoring löschen.');
    if (existing?.category === 'INTEGRATION' && !this.tenant.isAdmin) throw new ForbiddenException('Abgleichquellen benötigen Administratorrechte.');
    if (existing?.category === 'COMMENT' && (existing.data as { authorId?: number }).authorId !== this.tenant.userId && !this.tenant.isAdmin) throw new ForbiddenException('Kommentare anderer Personen können nur Administratoren löschen.');
    const result = await this.prisma.objectResource.deleteMany({ where });
    if (!result.count) throw new NotFoundException('Eintrag nicht gefunden.');
    return { success: true };
  }
  async file(kind: string, id: number, resourceId: number) {
    await this.assertObject(kind, id);
    const resource = await this.prisma.objectResource.findFirst({ where: { id: resourceId, tenantId: this.tenant.requireTenantId(), kind, objectId: id, category: 'ATTACHMENT' } });
    if (!resource?.content) throw new NotFoundException('Anhang nicht gefunden.');
    return resource;
  }
  async workflows() {
    const tenantId = this.tenant.requireTenantId();
    const [items, users] = await Promise.all([this.prisma.issueWorkflow.findMany({ where: { tenantId } }), this.prisma.user.findMany({ where: { OR: [{ role: Role.ADMIN }, { tenants: { some: { tenantId } } }] }, select: { id: true, email: true, name: true } })]);
    return { items, users };
  }
  async workflow(dto: WorkflowDto) {
    const tenantId = this.tenant.requireTenantId();
    if (!/^[A-Z_]+:[A-Za-z]+:\d+$/.test(dto.key)) throw new BadRequestException('Hinweisschlüssel ungültig.');
    if (dto.assigneeEmail && !await this.prisma.user.findFirst({ where: { email: dto.assigneeEmail, OR: [{ role: Role.ADMIN }, { tenants: { some: { tenantId } } }] } })) throw new BadRequestException('Zuständige Person besitzt keinen Mandantenzugriff.');
    if (dto.deferredUntil && (!dto.reason?.trim() || new Date(dto.deferredUntil) <= new Date())) throw new BadRequestException('Zurückstellung benötigt eine Begründung und ein zukünftiges Ablaufdatum.');
    return this.prisma.$transaction(async tx => {
      const key = { tenantId, key: dto.key };
      const existing = await tx.issueWorkflow.findUnique({ where: { tenantId_key: key } });
      if (existing && existing.updatedAt.toISOString() !== dto.expectedUpdatedAt) throw new ConflictException('Zuständigkeit wurde geändert. Bitte neu laden.');
      const data = { assigneeEmail: dto.assigneeEmail || null, reason: dto.reason?.trim() || null, deferredUntil: dto.deferredUntil ? new Date(dto.deferredUntil) : null };
      return tx.issueWorkflow.upsert({ where: { tenantId_key: key }, create: { ...key, ...data }, update: data });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async applyFeed(sourceId: number, rows: FeedRowDto[], dryRun: boolean) {
    const tenantId = this.tenant.requireTenantId();
    if (!Array.isArray(rows) || rows.length > 500 || !rows.length) throw new BadRequestException('1 bis 500 Geräte pro Abgleich übergeben.');
    const seen = new Set<number>();
    return this.prisma.$transaction(async tx => {
      const source = await tx.objectResource.findFirst({ where: { id: sourceId, tenantId, category: 'INTEGRATION', kind: 'tenant' } });
      if (!source) throw new NotFoundException('Abgleichquelle nicht gefunden.');
      const owned = (source.data as { ownedFields: string[] }).ownedFields;
      const plannedIps = new Map<number, string | null>();
      const result = [];
      for (const row of rows) {
        if (!Number.isInteger(row.deviceId) || seen.has(row.deviceId)) throw new BadRequestException('Geräte-ID ungültig oder mehrfach vorhanden.');
        seen.add(row.deviceId);
        if (Object.keys(row).some(key => !['deviceId', 'expectedUpdatedAt', ...owned].includes(key))) throw new BadRequestException('Die Quelle besitzt für ein geliefertes Feld keine Datenhoheit.');
        const device = await tx.device.findFirst({ where: { id: row.deviceId, tenantId } });
        if (!device || typeof row.expectedUpdatedAt !== 'string' || device.updatedAt.toISOString() !== row.expectedUpdatedAt) throw new ConflictException(`Gerät ${row.deviceId} fehlt oder wurde geändert.`);
        const data: { name?: string; ipAddress?: string | null } = {};
        if (row.name !== undefined) { if (typeof row.name !== 'string' || !row.name.trim() || row.name.length > 255) throw new BadRequestException('Gerätename ungültig.'); data.name = row.name.trim(); }
        if (row.ipAddress !== undefined) {
          if (typeof row.ipAddress !== 'string' || (row.ipAddress && !/^\d{1,3}(\.\d{1,3}){3}$/.test(row.ipAddress)) || row.ipAddress.split('.').some(part => Number(part) > 255)) throw new BadRequestException('IPv4-Adresse ungültig.');
          data.ipAddress = row.ipAddress || null;
          if (data.ipAddress) {
            const conflicts = await Promise.all([tx.device.count({ where: { tenantId, id: { notIn: [...seen] }, ipAddress: data.ipAddress } }), tx.switch.count({ where: { tenantId, managementIp: data.ipAddress } }), tx.ipReservation.count({ where: { tenantId, ipAddress: data.ipAddress } })]);
            if ([...plannedIps.values()].includes(data.ipAddress)) throw new ConflictException(`IP-Adresse von Gerät ${device.name} kommt im Abgleich mehrfach vor.`);
            if (conflicts.some(Boolean)) throw new ConflictException(`IP-Adresse von Gerät ${device.name} ist belegt oder reserviert.`);
          }
        }
        result.push({ deviceId: device.id, name: device.name, before: { name: device.name, ipAddress: device.ipAddress }, after: { name: data.name ?? device.name, ipAddress: data.ipAddress === undefined ? device.ipAddress : data.ipAddress } });
        plannedIps.set(device.id, data.ipAddress === undefined ? device.ipAddress : data.ipAddress);
        if (!dryRun) await tx.device.update({ where: { id: device.id }, data });
      }
      return { dryRun, source: source.name, changes: result };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}
class FeedDto {
  @IsObject({ each: true }) rows!: FeedRowDto[];
}
@AuditObject('Resources') @Controller('resources')
class ResourcesController {
  constructor(private service: ResourcesService) {}
  @Get('workflows') workflows() { return this.service.workflows(); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Put('workflows') workflow(@Body() dto: WorkflowDto) { return this.service.workflow(dto); }
  @Roles(Role.ADMIN) @Post('integrations/:id/preview') preview(@Param('id', ParseIntPipe) id: number, @Body() dto: FeedDto) { return this.service.applyFeed(id, dto.rows, true); }
  @Roles(Role.ADMIN) @Post('integrations/:id/apply') apply(@Param('id', ParseIntPipe) id: number, @Body() dto: FeedDto) { return this.service.applyFeed(id, dto.rows, false); }
  @Get(':kind/:id') list(@Param('kind') kind: string, @Param('id', ParseIntPipe) id: number) { return this.service.list(kind, id); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post(':kind/:id') create(@Param('kind') kind: string, @Param('id', ParseIntPipe) id: number, @Body() dto: ResourceDto) { return this.service.save(kind, id, dto); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Put(':kind/:id/:resourceId') update(@Param('kind') kind: string, @Param('id', ParseIntPipe) id: number, @Param('resourceId', ParseIntPipe) resourceId: number, @Body() dto: ResourceDto) { return this.service.save(kind, id, dto, resourceId); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Delete(':kind/:id/:resourceId') remove(@Param('kind') kind: string, @Param('id', ParseIntPipe) id: number, @Param('resourceId', ParseIntPipe) resourceId: number) { return this.service.remove(kind, id, resourceId); }
  @Get(':kind/:id/:resourceId/file') async file(@Param('kind') kind: string, @Param('id', ParseIntPipe) id: number, @Param('resourceId', ParseIntPipe) resourceId: number, @Res({ passthrough: true }) res: Response) {
    const resource = await this.service.file(kind, id, resourceId);
    res.setHeader('Content-Type', 'application/octet-stream'); res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(resource.name)}`);
    return new StreamableFile(Buffer.from(resource.content!, 'base64'));
  }
}
@Module({ controllers: [ResourcesController], providers: [ResourcesService], exports: [ResourcesService] })
export class ResourcesModule {}
