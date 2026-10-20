import { BadRequestException, Body, Controller, Get, Injectable, NotFoundException, Param, ParseIntPipe, Post } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Throttle } from '@nestjs/throttler';
import { IsBoolean, IsIn, IsInt, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { randomUUID } from 'node:crypto';
import { Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { Roles } from '../common/decorators/roles.decorator';
import { NoAudit } from '../common/decorators/no-audit.decorator';
import { encryptSecret, decryptSecret } from '../common/crypto/secret-crypto';
import { isProbeableIpv4 } from '../common/ip/ipv4';
import { ConfigImportService } from './config-import.service';
import { CONFIG_FORMATS, type ConfigFormat } from './config-types';
import { parseConfig } from './config-parser';
import { readSshConfiguration } from './ssh-read';

class SshProfileDto {
  @IsIn(CONFIG_FORMATS.filter(format => format !== 'SOPHOS_SFOS')) format!: ConfigFormat;
  @IsIn(['SHOW_RUNNING_CONFIG', 'UNIFI_RUNNING_FILE']) command!: 'SHOW_RUNNING_CONFIG' | 'UNIFI_RUNNING_FILE';
  @IsInt() @Min(1) @Max(65535) port!: number;
  @IsString() @Matches(/^[A-Za-z0-9_.@-]{1,100}$/) username!: string;
  @IsOptional() @IsString() expectedUpdatedAt?: string;
  @IsString() @Matches(/^SHA256:[A-Za-z0-9+/]{43}$/) fingerprint!: string;
  @IsOptional() @IsString() @MaxLength(1000) password?: string;
  @IsOptional() @IsString() @MaxLength(16000) privateKey?: string;
  @IsOptional() @IsString() @MaxLength(1000) passphrase?: string;
}
export class SshImportDto {
  @IsString() @Matches(/^[0-9a-f-]{36}$/) captureId!: string;
  @IsBoolean() createMissingVlans!: boolean;
  @IsBoolean() updateVlanNames!: boolean;
  @IsBoolean() replaceTaggedVlans!: boolean;
  @IsBoolean() includeVlans!: boolean;
  @IsOptional() @IsObject() portMap?: Record<string, number>;
}
class SshApplyDto extends SshImportDto {
  @IsString() @Matches(/^[a-f0-9]{64}$/) previewToken!: string;
}
type Profile = { format: ConfigFormat; command: SshProfileDto['command']; username: string; port: number; fingerprint: string; authEnc: string };
type Capture = { tenantId: number; switchId: number; userId: number; format: ConfigFormat; expiresAt: string; configurationEnc: string };
@Injectable()
export class SshImportService {
  constructor(private prisma: PrismaService, private tenant: TenantContext, private importer: ConfigImportService) {}
  private key(id: number) { return `ssh-profile:${this.tenant.requireTenantId()}:${id}`; }
  private async node(id: number) {
    const node = await this.prisma.switch.findFirst({ where: { id, tenantId: this.tenant.requireTenantId() }, select: { id: true, managementIp: true } });
    if (!node) throw new NotFoundException('Netzwerkgerät nicht gefunden.');
    return node;
  }
  private async profile(id: number) {
    await this.node(id);
    const row = await this.prisma.maintenanceRecord.findUnique({ where: { key: this.key(id) } });
    return row ? { ...row.value as Profile, updatedAt: row.updatedAt.toISOString() } : undefined;
  }
  async publicProfile(id: number) {
    const value = await this.profile(id);
    if (!value) return null;
    const { authEnc: _secret, ...metadata } = value;
    return { ...metadata, hasCredentials: true };
  }
  async save(id: number, dto: SshProfileDto) {
    const existing = await this.profile(id);
    if (dto.command === 'UNIFI_RUNNING_FILE' && dto.format !== 'UBIQUITI_SWITCH') throw new BadRequestException('Der UniFi-Dateibefehl ist nur für das Ubiquiti-Format vorgesehen.');
    if (dto.password && dto.privateKey) throw new BadRequestException('Passwort oder privaten Schlüssel verwenden.');
    if (!dto.password && !dto.privateKey && !existing?.authEnc) throw new BadRequestException('SSH-Zugangsdaten fehlen.');
    const authEnc = dto.password || dto.privateKey ? encryptSecret(JSON.stringify({ password: dto.password, privateKey: dto.privateKey, passphrase: dto.passphrase })) : existing!.authEnc;
    const value = { format: dto.format, command: dto.command, username: dto.username, port: dto.port, fingerprint: dto.fingerprint, authEnc };
    if (existing) {
      const result = await this.prisma.maintenanceRecord.updateMany({ where: { key: this.key(id), updatedAt: new Date(dto.expectedUpdatedAt ?? 0) }, data: { value } });
      if (!result.count) throw new BadRequestException('SSH-Profil wurde zwischenzeitlich geändert. Neu laden und vergleichen.');
    } else await this.prisma.maintenanceRecord.create({ data: { key: this.key(id), value } });
    await this.prisma.auditLog.create({ data: { tenantId: this.tenant.requireTenantId(), userId: this.tenant.userId, objectType: 'Switches', objectId: String(id), action: 'UPDATE', newValue: { sshProfile: { format: value.format, username: value.username, port: value.port, fingerprint: value.fingerprint } } } });
    return this.publicProfile(id);
  }
  async capture(id: number) {
    const node = await this.node(id), profile = await this.profile(id);
    if (!profile || !node.managementIp || !isProbeableIpv4(node.managementIp)) throw new BadRequestException('SSH-Profil und eine gültige Management-IPv4-Adresse werden benötigt.');
    if (await this.prisma.maintenanceRecord.count({ where: { key: { startsWith: `ssh-capture:${this.tenant.requireTenantId()}:${this.tenant.userId}:` } } }) >= 20) throw new BadRequestException('Maximal 20 SSH-Abrufe pro Benutzer innerhalb von sieben Tagen.');
    const credentials = JSON.parse(decryptSecret(profile.authEnc)) as { password?: string; privateKey?: string; passphrase?: string };
    const configuration = await readSshConfiguration({ ...credentials, host: node.managementIp, port: profile.port, username: profile.username, fingerprint: profile.fingerprint, command: profile.command === 'UNIFI_RUNNING_FILE' ? 'cat /tmp/running.cfg' : 'show running-config' });
    if (/--\s*More\s*--|press (?:any key|space)/i.test(configuration)) throw new BadRequestException('SSH-Ausgabe enthält eine Seitenunterbrechung. Einen vollständigen Text-Export verwenden oder Paging für den lesenden Zugang deaktivieren.');
    const parsed = parseConfig(configuration, profile.format);
    if (parsed.errors.length) throw new BadRequestException('Der Abruf enthält keine vollständig unterstützte Textkonfiguration. Herstellerformat prüfen oder einen Datei-Export verwenden.');
    const captureId = randomUUID(), expiresAt = new Date(Date.now() + 7 * 86400000).toISOString();
    const value: Capture = { tenantId: this.tenant.requireTenantId(), switchId: id, userId: this.tenant.userId!, format: profile.format, expiresAt, configurationEnc: encryptSecret(configuration) };
    await this.prisma.maintenanceRecord.create({ data: { key: `ssh-capture:${value.tenantId}:${value.userId}:${captureId}`, value } });
    return { captureId, format: profile.format, expiresAt, ports: parsed.ports.length, vlans: parsed.vlans.length };
  }
  private async source(id: number, dto: SshImportDto) {
    await this.node(id);
    const owner = this.tenant.approvedChangeCreatorId ?? this.tenant.userId;
    const row = await this.prisma.maintenanceRecord.findUnique({ where: { key: `ssh-capture:${this.tenant.requireTenantId()}:${owner}:${dto.captureId}` } });
    const capture = row?.value as Capture | undefined;
    if (!capture || capture.switchId !== id || new Date(capture.expiresAt).getTime() <= Date.now()) throw new BadRequestException('SSH-Abruf fehlt, gehört zu einem anderen Gerät/Benutzer oder ist abgelaufen.');
    return { ...dto, format: capture.format, configuration: decryptSecret(capture.configurationEnc) };
  }
  async preview(id: number, dto: SshImportDto) { return this.importer.preview(id, await this.source(id, dto)); }
  async apply(id: number, dto: SshApplyDto) { return this.importer.apply(id, { ...await this.source(id, dto), previewToken: dto.previewToken }); }
  @Cron('0 */30 * * * *') async cleanup() {
    await this.prisma.maintenanceRecord.deleteMany({ where: { key: { startsWith: 'ssh-capture:' }, updatedAt: { lt: new Date(Date.now() - 7 * 86400000) } } });
  }
}
@NoAudit() @Controller('import/switches/:id/ssh')
export class SshImportController {
  constructor(private service: SshImportService) {}
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Get('profile') profile(@Param('id', ParseIntPipe) id: number) { return this.service.publicProfile(id); }
  @Roles(Role.ADMIN) @Post('profile') save(@Param('id', ParseIntPipe) id: number, @Body() dto: SshProfileDto) { return this.service.save(id, dto); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post('fetch') @Throttle({ default: { ttl: 60000, limit: 2 } }) fetch(@Param('id', ParseIntPipe) id: number) { return this.service.capture(id); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post('preview') preview(@Param('id', ParseIntPipe) id: number, @Body() dto: SshImportDto) { return this.service.preview(id, dto); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post('apply') apply(@Param('id', ParseIntPipe) id: number, @Body() dto: SshApplyDto) { return this.service.apply(id, dto); }
}
