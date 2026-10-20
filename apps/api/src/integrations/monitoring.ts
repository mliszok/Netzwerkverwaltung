import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, ParseIntPipe, Post, Put } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Throttle } from '@nestjs/throttler';
import { Prisma, Role } from '@prisma/client';
import { IsArray, IsBoolean, IsIn, IsObject, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { createHash, randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { Roles } from '../common/decorators/roles.decorator';
import { NoAudit } from '../common/decorators/no-audit.decorator';
import { decryptSecret, encryptSecret } from '../common/crypto/secret-crypto';
import { MONITORING_PROVIDERS, MonitoringProvider, MonitoringSource, MonitoringRow, monitoringUrl, readMonitoring } from './monitoring-read';
class SourceDto {
  @IsString() @MaxLength(100) name!: string;
  @IsIn(MONITORING_PROVIDERS) provider!: MonitoringProvider;
  @IsString() @MaxLength(1000) baseUrl!: string;
  @IsBoolean() allowHttp!: boolean;
  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9_.@-]{1,100}$/) username?: string;
  @IsArray() @IsIn(['name', 'ipAddress'], { each: true }) ownedFields!: string[];
  @IsOptional() @IsString() @MaxLength(2000) token?: string;
  @IsOptional() @IsString() @MaxLength(32000) ca?: string;
  @IsOptional() @IsString() expectedUpdatedAt?: string;
}
type Mapping = { kind: 'device' | 'switch'; id: number };
export class MonitoringPreviewDto {
  @IsString() @Matches(/^[0-9a-f-]{36}$/) captureId!: string;
  @IsObject() mappings!: Record<string, Mapping>;
}
class MonitoringApplyDto extends MonitoringPreviewDto { @IsString() @Matches(/^[0-9a-f]{64}$/) previewToken!: string; }
type SourceData = MonitoringSource & { source: 'MONITORING'; provider: MonitoringProvider };
type Capture = { sourceVersion: string; capturedAt: string; rows: MonitoringRow[] };
@Injectable()
export class MonitoringService {
  constructor(private prisma: PrismaService, private tenant: TenantContext) {}
  private tid() { return this.tenant.requireTenantId(); }
  private credentialKey(id: number) { return `monitoring-secret:${this.tid()}:${id}`; }
  private async source(id: number, db: Prisma.TransactionClient | PrismaService = this.prisma) {
    const value = await db.objectResource.findFirst({ where: { id, tenantId: this.tid(), kind: 'tenant', objectId: this.tid(), category: 'INTEGRATION' } });
    if (!value || !MONITORING_PROVIDERS.includes((value.data as SourceData).provider)) throw new NotFoundException('Monitoring-Quelle nicht gefunden.');
    return value;
  }
  async list() {
    const list = await this.prisma.objectResource.findMany({ where: { tenantId: this.tid(), kind: 'tenant', objectId: this.tid(), category: 'INTEGRATION' }, orderBy: { id: 'asc' } });
    return Promise.all(list.filter(s => MONITORING_PROVIDERS.includes((s.data as SourceData).provider)).map(async s => ({ ...s, hasCredentials: !!await this.prisma.maintenanceRecord.findUnique({ where: { key: this.credentialKey(s.id) }, select: { key: true } }) })));
  }
  async save(dto: SourceDto, id?: number) {
    if (!dto.name.trim()) throw new BadRequestException('Name erforderlich.');
    monitoringUrl(dto.baseUrl, dto.allowHttp);
    if (dto.provider === 'CHECKMK' && !dto.username) throw new BadRequestException('Checkmk benötigt einen Automation-Benutzer.');
    if (dto.token && [...dto.token].some(char => char.charCodeAt(0) <= 32 || char.charCodeAt(0) === 127)) throw new BadRequestException('Ungültiger API-Token.');
    const data: SourceData = { source: 'MONITORING', provider: dto.provider, baseUrl: dto.baseUrl, allowHttp: dto.allowHttp, ownedFields: [...new Set(dto.ownedFields)], ...(dto.username ? { username: dto.username } : {}) };
    return this.prisma.$transaction(async tx => {
      const before = id ? await this.source(id, tx) : undefined;
      if (before && before.updatedAt.toISOString() !== dto.expectedUpdatedAt) throw new ConflictException('Quelle wurde geändert. Neu laden.');
      const previous = before?.data as SourceData | undefined;
      const secret = id ? await tx.maintenanceRecord.findUnique({ where: { key: this.credentialKey(id) } }) : null;
      const saved = secret ? JSON.parse(decryptSecret((secret.value as { authEnc: string }).authEnc)) as { token: string; ca?: string } : undefined;
      if (!dto.token && (!saved || previous?.provider !== dto.provider || previous.baseUrl !== dto.baseUrl || previous.username !== dto.username)) throw new BadRequestException('Beim Anlegen oder Ändern des Ziels neue Zugangsdaten hinterlegen.');
      const value = { name: dto.name.trim(), data: data as unknown as Prisma.InputJsonObject };
      const resource = before ? await tx.objectResource.update({ where: { id: before.id, updatedAt: before.updatedAt }, data: value }) : await tx.objectResource.create({ data: { ...value, kind: 'tenant', objectId: this.tid(), tenantId: this.tid(), category: 'INTEGRATION' } });
      const authEnc = encryptSecret(JSON.stringify({ token: dto.token || saved?.token, ca: dto.ca === undefined ? saved?.ca : dto.ca || undefined }));
      await tx.maintenanceRecord.upsert({ where: { key: this.credentialKey(resource.id) }, create: { key: this.credentialKey(resource.id), value: { authEnc } }, update: { value: { authEnc } } });
      await tx.auditLog.create({ data: { tenantId: this.tid(), userId: this.tenant.userId, objectType: 'Resources', objectId: String(resource.id), action: before ? 'UPDATE' : 'CREATE', newValue: { name: resource.name, ...data } } });
      return { ...resource, hasCredentials: true };
    }, { isolationLevel: 'Serializable' });
  }
  async remove(id: number) {
    return this.prisma.$transaction(async tx => {
      await this.source(id, tx);
      await tx.objectResource.delete({ where: { id } });
      await tx.maintenanceRecord.deleteMany({ where: { OR: [{ key: this.credentialKey(id) }, { key: { startsWith: `monitoring-observation:${this.tid()}:${id}:` } }, { key: { startsWith: `monitoring-capture:${this.tid()}:${id}:` } }] } });
      await tx.auditLog.create({ data: { tenantId: this.tid(), userId: this.tenant.userId, objectType: 'Resources', objectId: String(id), action: 'DELETE' } });
      return { deleted: true };
    });
  }
  private captureKey(id: number, captureId: string) { return `monitoring-capture:${this.tid()}:${id}:${this.tenant.approvedChangeCreatorId ?? this.tenant.userId}:${captureId}`; }
  async fetch(id: number) {
    const source = await this.source(id), secret = await this.prisma.maintenanceRecord.findUnique({ where: { key: this.credentialKey(id) } });
    if (!secret) throw new BadRequestException('Zugangsdaten fehlen. Nach Wiederherstellung erneut hinterlegen.');
    const credentials = JSON.parse(decryptSecret((secret.value as { authEnc: string }).authEnc)) as { token: string; ca?: string };
    const count = await this.prisma.maintenanceRecord.count({ where: { key: { startsWith: `monitoring-capture:${this.tid()}:${id}:` } } });
    if (count >= 50) throw new BadRequestException('Maximal 50 Abrufe je Quelle innerhalb von sieben Tagen.');
    const rows = await readMonitoring(source.data as SourceData, credentials.token, credentials.ca);
    const capturedAt = new Date().toISOString(), captureId = randomUUID();
    const value: Capture = { sourceVersion: source.updatedAt.toISOString(), capturedAt, rows };
    await this.prisma.maintenanceRecord.create({ data: { key: this.captureKey(id, captureId), value: value as unknown as Prisma.InputJsonObject } });
    const targets = await this.targets(this.prisma);
    const mappings: Record<string, Mapping> = {};
    for (const row of rows) {
      const candidates = targets.filter(t => row.ipAddress ? t.ipAddress === row.ipAddress : t.name.toLowerCase() === row.name.toLowerCase());
      if (candidates.length === 1) mappings[row.externalId] = { kind: candidates[0].kind, id: candidates[0].id };
    }
    return { captureId, capturedAt, rows, mappings, targets };
  }
  private async targets(db: Prisma.TransactionClient | PrismaService) {
    const [devices, switches] = await Promise.all([db.device.findMany({ where: { tenantId: this.tid() }, select: { id: true, name: true, ipAddress: true, updatedAt: true } }), db.switch.findMany({ where: { tenantId: this.tid() }, select: { id: true, hostname: true, managementIp: true, updatedAt: true } })]);
    return [...devices.map(d => ({ ...d, kind: 'device' as const })), ...switches.map(s => ({ id: s.id, name: s.hostname, ipAddress: s.managementIp, updatedAt: s.updatedAt, kind: 'switch' as const }))];
  }
  private async snapshot(id: number, dto: MonitoringPreviewDto, db: Prisma.TransactionClient | PrismaService) {
    const source = await this.source(id, db), record = await db.maintenanceRecord.findUnique({ where: { key: this.captureKey(id, dto.captureId) } });
    const capture = record?.value as Capture | undefined;
    if (!capture || Date.now() - Date.parse(capture.capturedAt) > 7 * 86400000 || capture.sourceVersion !== source.updatedAt.toISOString()) throw new ConflictException('Abruf fehlt, ist abgelaufen oder die Quelle wurde geändert. Neu abrufen.');
    if (Object.keys(dto.mappings).some(k => !capture.rows.some(r => r.externalId === k))) throw new BadRequestException('Unbekannte Host-Zuordnung.');
    const targets = await this.targets(db), used = new Set<string>(), owned = (source.data as SourceData).ownedFields;
    const rows = capture.rows.map(after => {
      const mapping = dto.mappings[after.externalId];
      if (!mapping) return { externalId: after.externalId, action: 'SKIP', before: null, after, changes: {} as Record<string, string> };
      if (!['device', 'switch'].includes(mapping.kind) || !Number.isInteger(mapping.id) || Object.keys(mapping).some(k => !['kind', 'id'].includes(k))) throw new BadRequestException('Ungültiges Zuordnungsziel.');
      const key = `${mapping.kind}:${mapping.id}`;
      const before = targets.find(t => t.id === mapping.id && t.kind === mapping.kind);
      if (!before || used.has(key)) throw new BadRequestException('Ziel fehlt, gehört zu anderem Mandanten oder ist mehrfach zugeordnet.'); used.add(key);
      const changes: Record<string, string> = {};
      if (owned.includes('name') && before.name !== after.name) changes.name = after.name;
      if (owned.includes('ipAddress') && after.ipAddress && before.ipAddress !== after.ipAddress) changes.ipAddress = after.ipAddress;
      return { externalId: after.externalId, action: Object.keys(changes).length ? 'UPDATE' : 'OBSERVE', before, after, changes };
    });
    const [reserved, rack] = await Promise.all([db.ipReservation.findMany({ where: { tenantId: this.tid() }, select: { ipAddress: true } }), db.rackDevice.findMany({ where: { tenantId: this.tid() }, select: { managementIp: true } })]);
    const ipCounts = new Map<string, number>();
    for (const t of targets) { const row = rows.find(r => r.before?.kind === t.kind && r.before.id === t.id); const ip = row?.changes.ipAddress ?? t.ipAddress; if (ip) ipCounts.set(ip, (ipCounts.get(ip) ?? 0) + 1); }
    for (const r of rows) if (r.changes.ipAddress && ((ipCounts.get(r.changes.ipAddress) ?? 0) > 1 || reserved.some(v => v.ipAddress === r.changes.ipAddress) || rack.some(v => v.managementIp === r.changes.ipAddress))) throw new ConflictException('IP-Konflikt in der vorgeschlagenen Zuordnung. Datenhoheit oder Zuordnung korrigieren.');
    const previewToken = createHash('sha256').update(JSON.stringify({ id, tenantId: this.tid(), sourceVersion: capture.sourceVersion, rows })).digest('hex');
    return { rows, capturedAt: capture.capturedAt, previewToken };
  }
  preview(id: number, dto: MonitoringPreviewDto) { return this.snapshot(id, dto, this.prisma); }
  async apply(id: number, dto: MonitoringApplyDto) {
    return this.prisma.$transaction(async tx => {
      const preview = await this.snapshot(id, dto, tx);
      if (preview.previewToken !== dto.previewToken) throw new ConflictException('Dokumentation wurde geändert. Vorschau neu erstellen.');
      let changed = 0, observations = 0;
      for (const row of preview.rows) {
        if (!row.before) continue;
        const before = row.before;
        if (Object.keys(row.changes).length) {
          if (before.kind === 'device') await tx.device.update({ where: { id: before.id, updatedAt: before.updatedAt }, data: row.changes });
          else await tx.switch.update({ where: { id: before.id, updatedAt: before.updatedAt }, data: { hostname: row.changes.name, managementIp: row.changes.ipAddress } });
          await tx.auditLog.create({ data: { tenantId: this.tid(), userId: this.tenant.userId, objectType: before.kind === 'device' ? 'Devices' : 'Switches', objectId: String(before.id), action: 'UPDATE', oldValue: { name: before.name, ipAddress: before.ipAddress }, newValue: row.changes } }); changed++;
        }
        const key = `monitoring-observation:${this.tid()}:${id}:${before.kind}:${before.id}`;
        const value = { sourceId: id, kind: before.kind, objectId: before.id, externalId: row.externalId, capturedAt: preview.capturedAt, observation: row.after.observation };
        await tx.maintenanceRecord.upsert({ where: { key }, create: { key, value }, update: { value } }); observations++;
      }
      return { changed, observations };
    }, { isolationLevel: 'Serializable' });
  }
  async observations(kind: string, objectId: number) {
    if (!['device', 'switch'].includes(kind)) throw new BadRequestException('Unbekannter Objekttyp.');
    const targets = await this.targets(this.prisma);
    if (!targets.some(t => t.kind === kind && t.id === objectId)) throw new NotFoundException('Objekt nicht gefunden.');
    const sources = await this.list(), result = [];
    for (const source of sources) { const value = await this.prisma.maintenanceRecord.findUnique({ where: { key: `monitoring-observation:${this.tid()}:${source.id}:${kind}:${objectId}` } }); if (value) { const data = value.value as Prisma.JsonObject; result.push({ ...data, sourceName: source.name, stale: Date.now() - Date.parse(String(data.capturedAt)) > 86400000 }); } }
    return result;
  }
  @Cron('0 */30 * * * *') async purge() { await this.prisma.maintenanceRecord.deleteMany({ where: { key: { startsWith: 'monitoring-capture:' }, updatedAt: { lt: new Date(Date.now() - 7 * 86400000) } } }); }
}
@NoAudit() @Controller('integrations')
class MonitoringController {
  constructor(private service: MonitoringService) {}
  @Get('monitoring') @Roles(Role.ADMIN) list() { return this.service.list(); }
  @Post('monitoring') @Roles(Role.ADMIN) create(@Body() dto: SourceDto) { return this.service.save(dto); }
  @Put('monitoring/:id') @Roles(Role.ADMIN) save(@Param('id', ParseIntPipe) id: number, @Body() dto: SourceDto) { return this.service.save(dto, id); }
  @Delete('monitoring/:id') @Roles(Role.ADMIN) remove(@Param('id', ParseIntPipe) id: number) { return this.service.remove(id); }
  @Post(':id/fetch') @Roles(Role.ADMIN) @Throttle({ default: { limit: 3, ttl: 60000 } }) fetch(@Param('id', ParseIntPipe) id: number) { return this.service.fetch(id); }
  @Post(':id/preview') @Roles(Role.ADMIN) preview(@Param('id', ParseIntPipe) id: number, @Body() dto: MonitoringPreviewDto) { return this.service.preview(id, dto); }
  @Post(':id/apply') @Roles(Role.ADMIN) apply(@Param('id', ParseIntPipe) id: number, @Body() dto: MonitoringApplyDto) { return this.service.apply(id, dto); }
  @Get('observations/:kind/:id') observations(@Param('kind') kind: string, @Param('id', ParseIntPipe) id: number) { return this.service.observations(kind, id); }
}
@Module({ controllers: [MonitoringController], providers: [MonitoringService], exports: [MonitoringService] })
export class MonitoringModule {}
