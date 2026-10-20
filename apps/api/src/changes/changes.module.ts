import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Header, Injectable, Module, NotFoundException, Param, ParseIntPipe, Post, Put, Req, StreamableFile, UseInterceptors } from '@nestjs/common';
import { AnyFilesInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { Cron } from '@nestjs/schedule';
import { Prisma, Role } from '@prisma/client';
import { IsBoolean, IsInt, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { validateSync } from 'class-validator';
import { plainToInstance, type ClassConstructor } from 'class-transformer';
import { ImportModule } from '../import/import.module';
import { ConfigImportService } from '../import/config-import.service';
import { ConfigImportDto } from '../import/config.dto';
import { SshImportDto, SshImportService } from '../import/ssh-import';
import { AddressImportModule, AddressImportService, AddressPreviewDto } from '../integrations/address-import';
import { MonitoringModule, MonitoringPreviewDto, MonitoringService } from '../integrations/monitoring';
import type { Request } from 'express';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser, type JwtUser } from '../common/decorators/current-user.decorator';
import { NoAudit } from '../common/decorators/no-audit.decorator';
import { encryptSecret, decryptSecret } from '../common/crypto/secret-crypto';
import { sanitizeAuditPayload } from '../common/audit/audit.interceptor';
import { changeHash, requestPayload, requiresApproval, reviewFiles, type ChangePayload } from './change-policy';
import { ChangeApprovalInterceptor } from './change-approval.interceptor';

class ApprovalSettingsDto {
  @IsBoolean() enabled!: boolean;
  @IsInt() expectedRevision!: number;
  @IsString() @MinLength(1) currentPassword!: string;
}
class DecisionDto {
  @IsString() expectedUpdatedAt!: string;
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
}
@Injectable()
export class ChangesService {
  constructor(private prisma: PrismaService, private tenant: TenantContext, private configImport: ConfigImportService, private ssh: SshImportService, private addresses: AddressImportService, private monitoring: MonitoringService) {}
  private async importPreview(method: string, path: string, body: Record<string, unknown>) {
    if (method !== 'POST') return null;
    const pathname = new URL(path, 'http://localhost').pathname;
    const { previewToken: _token, ...input } = body;
    const validated = <T extends object>(type: ClassConstructor<T>): T => {
      const dto = plainToInstance(type, input);
      if (validateSync(dto, { whitelist: true, forbidNonWhitelisted: true }).length) throw new BadRequestException('Importdaten sind ungültig. Originalvorschau erneut vorbereiten.');
      return dto;
    };
    let result: unknown;
    const config = pathname.match(/^\/api\/import\/switches\/(\d+)\/configuration\/apply$/);
    const ssh = pathname.match(/^\/api\/import\/switches\/(\d+)\/ssh\/apply$/);
    const monitoring = pathname.match(/^\/api\/integrations\/(\d+)\/apply$/);
    if (config) result = await this.configImport.preview(Number(config[1]), validated(ConfigImportDto));
    else if (ssh) result = await this.ssh.preview(Number(ssh[1]), validated(SshImportDto));
    else if (monitoring) result = await this.monitoring.preview(Number(monitoring[1]), validated(MonitoringPreviewDto));
    else if (pathname === '/api/integrations/address-apply') result = await this.addresses.preview(validated(AddressPreviewDto));
    else return null;
    const preview = result as Record<string, unknown>;
    if (!body.previewToken || body.previewToken !== preview.previewToken) throw new ConflictException('Importvorschau wurde geändert. Originalvorschau erneut prüfen.');
    // Review actual allowlisted changes, not raw configurations or credentials.
    return Object.fromEntries(Object.entries(preview).map(([key, value]) => [key, Array.isArray(value) ? value.map(item => item && typeof item === 'object' ? sanitizeAuditPayload(item) : typeof item === 'string' ? item.slice(0, 2000) : item) : value && typeof value === 'object' ? sanitizeAuditPayload(value) : value]));
  }
  private async before(path: string, tx: Prisma.TransactionClient) {
    const parts = new URL(path, 'http://localhost').pathname.replace(/^\/api\//, '').split('/');
    const tenantId = this.tenant.requireTenantId(), id = Number(parts[1]);
    if (!Number.isSafeInteger(id) || id < 1) return null;
    const models: Record<string, string> = { sites: 'site', buildings: 'building', floors: 'floor', rooms: 'room', racks: 'rack', switches: 'switch', devices: 'device', outlets: 'outlet', patchpanels: 'patchPanel', 'rack-devices': 'rackDevice', vlans: 'vlan', subnets: 'subnet', 'ip-reservations': 'ipReservation', equipment: 'equipmentProfile', 'floor-plans': 'floorPlan' };
    let row: Record<string, unknown> | null = null;
    if (models[parts[0]]) row = await (tx as unknown as Record<string, { findFirst: (args: unknown) => Promise<Record<string, unknown> | null> }>)[models[parts[0]]].findFirst({ where: { id, tenantId } });
    if (parts[0] === 'ports') row = await tx.port.findFirst({ where: { id, switch: { tenantId } } });
    if (!row) return null;
    const allowed = ['id', 'name', 'hostname', 'label', 'description', 'managementIp', 'ipAddress', 'macAddress', 'status', 'roomId', 'rackId', 'rackPosition', 'rackUnits', 'portId', 'outletId', 'patchPanelPortId', 'linkedPortId', 'mode', 'accessVlanId', 'note', 'vid', 'cidr', 'updatedAt'];
    return JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(row).filter(([key]) => allowed.includes(key)))));
  }
  async settings() {
    return this.prisma.tenant.findUniqueOrThrow({ where: { id: this.tenant.requireTenantId() }, select: { changeApprovalEnabled: true, documentationRevision: true } });
  }
  async configure(dto: ApprovalSettingsDto) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: this.tenant.userId! }, select: { passwordHash: true } });
    if (!await bcrypt.compare(dto.currentPassword, user.passwordHash)) throw new ForbiddenException('Aktuelles Passwort ist nicht korrekt.');
    return this.prisma.$transaction(async tx => {
      const tenantId = this.tenant.requireTenantId();
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(71642, ${tenantId}::integer)::text`;
      const updated = await tx.tenant.updateMany({ where: { id: tenantId, documentationRevision: dto.expectedRevision }, data: { changeApprovalEnabled: dto.enabled, documentationRevision: { increment: 1 } } });
      if (!updated.count) throw new ConflictException('Die Einstellungen oder Dokumentation wurden geändert. Bitte neu laden.');
      await tx.changeRequest.updateMany({ where: { tenantId, status: { in: ['PENDING', 'APPROVED'] } }, data: { status: 'CANCELLED', decisionNote: 'Freigabeeinstellung geändert.', payloadEnc: '' } });
      await tx.auditLog.create({ data: { tenantId, userId: this.tenant.userId, objectType: 'ChangeApprovalSettings', objectId: String(tenantId), action: 'UPDATE', newValue: { enabled: dto.enabled } } });
      return tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { changeApprovalEnabled: true, documentationRevision: true } });
    });
  }
  async list() {
    const settings = await this.settings();
    const items = await this.prisma.changeRequest.findMany({ where: { tenantId: this.tenant.requireTenantId() }, orderBy: { createdAt: 'desc' }, take: 200 });
    return { ...settings, items: items.map(item => ({ ...item, status: ['PENDING', 'APPROVED'].includes(item.status) && item.revision !== settings.documentationRevision ? 'STALE' : item.status })) };
  }
  async create(method: unknown, path: unknown, reason: unknown, payload: ChangePayload) {
    if (typeof method !== 'string' || !['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) || typeof path !== 'string' || path.length > 2000 || !path.startsWith('/api/') || /[\r\n#]/.test(path) || !requiresApproval(method, path, payload.body)) throw new BadRequestException('Diese Aktion ist kein freigabepflichtiger Dokumentationsvorgang.');
    if (typeof reason !== 'string' || !reason.trim() || reason.length > 2000) throw new BadRequestException('Begründung mit 1 bis 2000 Zeichen eingeben.');
    const serialized = JSON.stringify(payload);
    if (Buffer.byteLength(serialized) > 30_000_000) throw new BadRequestException('Änderungsantrag zu groß (maximal 30 MB).');
    const tenantId = this.tenant.requireTenantId();
    const preview = await this.importPreview(method, path, payload.body);
    return this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(71642, ${tenantId}::integer)::text`;
      const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId } });
      if (!tenant.changeApprovalEnabled) throw new BadRequestException('Freigaben sind nicht aktiviert.');
      if (await tx.changeRequest.count({ where: { tenantId, status: { in: ['PENDING', 'APPROVED'] } } }) >= 200) throw new BadRequestException('Zuerst offene Änderungsanträge bearbeiten (maximal 200).');
      const user = await tx.user.findUniqueOrThrow({ where: { id: this.tenant.userId! }, select: { name: true } });
      const proposed = /\/integrations\/address-apply(?:\?|$)/.test(path) && typeof payload.body.text === 'string' ? { ...payload.body, text: `<${payload.body.text.length} Zeichen>` } : payload.body;
      const summary = { before: await this.before(path, tx), preview, proposed: sanitizeAuditPayload(proposed), files: reviewFiles(payload).map(file => ({ name: file.originalname, type: file.mimetype, bytes: Buffer.from(file.content, 'base64').length })) };
      const item = await tx.changeRequest.create({ data: { tenantId, createdById: this.tenant.userId, creatorName: user.name, method, path, reason: reason.trim(), summary: summary as Prisma.InputJsonValue, payloadEnc: encryptSecret(serialized), requestHash: changeHash(method, path, payload), revision: tenant.documentationRevision } });
      await tx.auditLog.create({ data: { tenantId, userId: this.tenant.userId, objectType: 'ChangeRequests', objectId: item.id, action: 'CREATE', newValue: { status: item.status, method, path, reason: item.reason } } });
      return item;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async decide(id: string, action: 'approve' | 'reject' | 'cancel', dto: DecisionDto) {
    const tenantId = this.tenant.requireTenantId();
    return this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(71642, ${tenantId}::integer)::text`;
      const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId } });
      const item = await tx.changeRequest.findFirst({ where: { id, tenantId } });
      if (!item) throw new NotFoundException('Änderungsantrag nicht gefunden.');
      if (item.updatedAt.toISOString() !== dto.expectedUpdatedAt || !['PENDING', 'APPROVED'].includes(item.status)) throw new ConflictException('Änderungsantrag wurde inzwischen bearbeitet.');
      if (action === 'cancel' && !this.tenant.isAdmin && item.createdById !== this.tenant.userId) throw new ForbiddenException('Nur eigene Anträge können zurückgezogen werden.');
      if (action !== 'cancel' && item.createdById === this.tenant.userId) throw new ForbiddenException('Eigene Anträge benötigen die Entscheidung eines anderen Administrators.');
      if (action === 'approve' && (!tenant.changeApprovalEnabled || item.revision !== tenant.documentationRevision || item.status !== 'PENDING' || item.createdAt.getTime() < Date.now() - 7 * 86400000)) throw new ConflictException('Antrag ist nicht mehr aktuell oder abgelaufen. Änderung erneut vorbereiten.');
      if (action === 'reject' && !dto.note?.trim()) throw new BadRequestException('Ablehnung begründen.');
      const user = await tx.user.findUniqueOrThrow({ where: { id: this.tenant.userId! }, select: { name: true } });
      const status = action === 'approve' ? 'APPROVED' : action === 'reject' ? 'REJECTED' : 'CANCELLED';
      const result = await tx.changeRequest.update({ where: { id }, data: { status, approvedById: action === 'approve' ? this.tenant.userId : null, approverName: user.name, decisionNote: dto.note?.trim() || null, decidedAt: new Date(), ...(action === 'approve' ? {} : { payloadEnc: '' }) } });
      await tx.auditLog.create({ data: { tenantId, userId: this.tenant.userId, objectType: 'ChangeRequests', objectId: id, action: 'UPDATE', newValue: { status, note: dto.note ?? null } } });
      return result;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async execute(id: string, request: Request) {
    const item = await this.prisma.changeRequest.findFirst({ where: { id, tenantId: this.tenant.requireTenantId(), status: 'APPROVED' }, select: { id: true, method: true, path: true, payloadEnc: true } });
    if (!item) throw new NotFoundException('Genehmigter Änderungsantrag nicht gefunden.');
    const payload = JSON.parse(decryptSecret(item.payloadEnc)) as ChangePayload;
    const headers: Record<string, string> = { Authorization: request.get('Authorization')!, 'X-Tenant-Id': String(this.tenant.requireTenantId()), 'X-Change-Request-Id': id, 'X-Forwarded-For': request.ip ?? '127.0.0.1' };
    let body: string | FormData;
    if (payload.files.length) {
      const form = new FormData();
      for (const [key, value] of Object.entries(payload.body)) for (const entry of Array.isArray(value) ? value : [value]) form.append(key, String(entry));
      for (const file of payload.files) form.append(file.fieldname, new Blob([new Uint8Array(Buffer.from(file.content, 'base64'))], { type: file.mimetype }), file.originalname);
      body = form;
    } else { headers['Content-Type'] = 'application/json'; body = JSON.stringify(payload.body); }
    let response: globalThis.Response;
    try {
      response = await fetch(`http://127.0.0.1:${Number(process.env.API_PORT ?? 3000)}${item.path}`, { method: item.method, headers, body, redirect: 'error', signal: AbortSignal.timeout(120000) });
    } catch { throw new BadRequestException('Ausführung konnte nicht bestätigt werden. Status neu laden; der Antrag kann bereits übernommen worden sein.'); }
    if (!response.ok) { await response.body?.cancel(); throw new ConflictException('Die Änderung konnte nicht ausgeführt werden. Daten, Berechtigungen und ursprüngliche Eingaben erneut prüfen.'); }
    await response.body?.cancel();
    return { applied: true, id };
  }
  async file(id: string, index: number) {
    const item = await this.prisma.changeRequest.findFirst({ where: { id, tenantId: this.tenant.requireTenantId(), status: { in: ['PENDING', 'APPROVED'] }, createdAt: { gte: new Date(Date.now() - 7 * 86400000) } }, select: { payloadEnc: true } });
    if (!item?.payloadEnc || index < 0 || index > 4) throw new NotFoundException('Antragsdatei nicht mehr verfügbar.');
    const file = reviewFiles(JSON.parse(decryptSecret(item.payloadEnc)) as ChangePayload)[index];
    if (!file) throw new NotFoundException('Antragsdatei nicht gefunden.');
    await this.prisma.auditLog.create({ data: { tenantId: this.tenant.requireTenantId(), userId: this.tenant.userId, objectType: 'ChangeRequests', objectId: id, action: 'EXPORT', newValue: { fileIndex: index, name: file.originalname } } });
    // Pending uploads have not passed their target endpoint's file validation yet.
    // Always download as an attachment; never execute/render them in the application origin.
    return new StreamableFile(Buffer.from(file.content, 'base64'), { type: 'application/octet-stream', disposition: `attachment; filename*=UTF-8''${encodeURIComponent(file.originalname)}` });
  }
  @Cron('0 15 * * * *') async cleanup() {
    await this.prisma.changeRequest.updateMany({ where: { status: { in: ['PENDING', 'APPROVED'] }, createdAt: { lt: new Date(Date.now() - 7 * 86400000) } }, data: { status: 'EXPIRED', payloadEnc: '' } });
  }
}
@NoAudit() @Controller('change-requests')
export class ChangesController {
  constructor(private service: ChangesService) {}
  @Get('settings') settings() { return this.service.settings(); }
  @Roles(Role.ADMIN) @Throttle({ default: { ttl: 60000, limit: 6 } }) @Put('settings') configure(@Body() dto: ApprovalSettingsDto) { return this.service.configure(dto); }
  @Get() list() { return this.service.list(); }
  @Roles(Role.ADMIN) @Get(':id/files/:index') @Header('Cache-Control', 'no-store') @Header('X-Content-Type-Options', 'nosniff') file(@Param('id') id: string, @Param('index', ParseIntPipe) index: number) { return this.service.file(id, index); }
  @Roles(Role.ADMIN, Role.TECHNICIAN, Role.SITE_ADMIN) @Post() create(@Body() body: Record<string, unknown>) {
    if (!body.payload || typeof body.payload !== 'object' || Array.isArray(body.payload)) throw new BadRequestException('Änderungsdaten fehlen.');
    return this.service.create(body.method, body.path, body.reason, { body: body.payload as Record<string, unknown>, files: [] });
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN, Role.SITE_ADMIN) @Post('upload')
  @UseInterceptors(AnyFilesInterceptor({ limits: { fileSize: 15_000_000, files: 4, fieldSize: 1_000_000 } }))
  upload(@Req() request: Request) {
    let meta: Record<string, unknown>;
    try { meta = JSON.parse(String(request.body.__changeMeta)); } catch { throw new BadRequestException('Antragsmetadaten fehlen.'); }
    delete request.body.__changeMeta;
    return this.service.create(meta.method, meta.path, meta.reason, requestPayload(request));
  }
  @Roles(Role.ADMIN) @Post(':id/approve') approve(@Param('id') id: string, @Body() dto: DecisionDto) { return this.service.decide(id, 'approve', dto); }
  @Roles(Role.ADMIN) @Post(':id/reject') reject(@Param('id') id: string, @Body() dto: DecisionDto) { return this.service.decide(id, 'reject', dto); }
  @Roles(Role.ADMIN, Role.TECHNICIAN, Role.SITE_ADMIN) @Post(':id/cancel') cancel(@Param('id') id: string, @Body() dto: DecisionDto) { return this.service.decide(id, 'cancel', dto); }
  @Roles(Role.ADMIN, Role.TECHNICIAN, Role.SITE_ADMIN) @Post(':id/execute') execute(@Param('id') id: string, @Req() request: Request, @CurrentUser() _user: JwtUser) { return this.service.execute(id, request); }
}
@Module({ imports: [ImportModule, AddressImportModule, MonitoringModule], controllers: [ChangesController], providers: [ChangesService, ChangeApprovalInterceptor], exports: [ChangeApprovalInterceptor] })
export class ChangesModule {}
