import { BadRequestException, Body, ConflictException, Controller, Get, Injectable, Module, Post, Query } from '@nestjs/common';
import { IsBoolean, IsIn, IsString, Matches, MaxLength } from 'class-validator';
import { createHash } from 'node:crypto';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { Roles } from '../common/decorators/roles.decorator';
import { NoAudit } from '../common/decorators/no-audit.decorator';
import { ADDRESS_FORMATS, AddressFormat, parseAddressFile, renderAddressFile } from './address-files';
export class AddressPreviewDto {
  @IsIn(ADDRESS_FORMATS) format!: AddressFormat;
  @IsString() @MaxLength(1048576) text!: string;
  @IsBoolean() updateExisting!: boolean;
}
class AddressApplyDto extends AddressPreviewDto { @IsString() @Matches(/^[a-f0-9]{64}$/) previewToken!: string; }
class AddressExportDto { @IsIn(ADDRESS_FORMATS) format!: AddressFormat; }
@Injectable()
export class AddressImportService {
  constructor(private prisma: PrismaService, private tenant: TenantContext) {}
  private async snapshot(dto: AddressPreviewDto, db: Prisma.TransactionClient | PrismaService = this.prisma) {
    const tenantId = this.tenant.requireTenantId(), parsed = parseAddressFile(dto.text, dto.format);
    const [reservations, devices, switches, racks] = await Promise.all([
      db.ipReservation.findMany({ where: { tenantId }, orderBy: { id: 'asc' } }),
      db.device.findMany({ where: { tenantId }, select: { id: true, ipAddress: true } }),
      db.switch.findMany({ where: { tenantId }, select: { id: true, managementIp: true } }),
      db.rackDevice.findMany({ where: { tenantId }, select: { id: true, managementIp: true } }),
    ]);
    const occupied = new Set([...devices.map(d => d.ipAddress), ...switches.map(s => s.managementIp), ...racks.map(r => r.managementIp)].filter(Boolean));
    const rows = parsed.rows.map(after => {
      const before = reservations.find(r => r.ipAddress === after.ipAddress);
      const duplicateMac = after.macAddress && reservations.some(r => r.ipAddress !== after.ipAddress && r.macAddress?.toLowerCase() === after.macAddress);
      const action = occupied.has(after.ipAddress) || duplicateMac ? 'CONFLICT' : before ? dto.updateExisting ? 'UPDATE' : 'KEEP' : 'CREATE';
      return { action, before: before ?? null, after, message: occupied.has(after.ipAddress) ? 'Adresse ist bereits einem Inventarobjekt zugeordnet.' : duplicateMac ? 'MAC ist bereits anderweitig reserviert.' : null };
    });
    const previewToken = createHash('sha256').update(JSON.stringify({ tenantId, format: dto.format, updateExisting: dto.updateExisting, rows })).digest('hex');
    return { rows, warnings: parsed.warnings, previewToken };
  }
  preview(dto: AddressPreviewDto) { return this.snapshot(dto); }
  async apply(dto: AddressApplyDto) {
    return this.prisma.$transaction(async tx => {
      // Serialize with edits of reservations and inventories through SERIALIZABLE conflict detection.
      const preview = await this.snapshot(dto, tx);
      if (preview.previewToken !== dto.previewToken) throw new ConflictException('Daten wurden geändert. Vorschau erneut prüfen.');
      if (preview.rows.some(r => r.action === 'CONFLICT')) throw new BadRequestException('Konflikte zuerst in der Datei beheben. Es wurde nichts übernommen.');
      let changed = 0;
      for (const row of preview.rows) {
        if (row.action === 'KEEP') continue;
        const value = row.before ? await tx.ipReservation.update({ where: { id: row.before.id, updatedAt: row.before.updatedAt }, data: row.after }) : await tx.ipReservation.create({ data: { ...row.after, tenantId: this.tenant.requireTenantId() } });
        await tx.auditLog.create({ data: { tenantId: value.tenantId, userId: this.tenant.userId, objectType: 'IpReservations', objectId: String(value.id), action: row.before ? 'UPDATE' : 'CREATE', oldValue: row.before ? JSON.parse(JSON.stringify(row.before)) : undefined, newValue: row.after } });
        changed++;
      }
      return { changed };
    }, { isolationLevel: 'Serializable' });
  }
  async export(format: AddressFormat) {
    const tenantId = this.tenant.requireTenantId();
    const [reservations, devices, switches, racks] = await Promise.all([
      this.prisma.ipReservation.findMany({ where: { tenantId }, orderBy: { id: 'asc' } }),
      this.prisma.device.findMany({ where: { tenantId, ipAddress: { not: null } }, orderBy: { id: 'asc' } }),
      this.prisma.switch.findMany({ where: { tenantId, managementIp: { not: null } }, orderBy: { id: 'asc' } }),
      this.prisma.rackDevice.findMany({ where: { tenantId, managementIp: { not: null } }, orderBy: { id: 'asc' } }),
    ]);
    const all = [...reservations.map(r => ({ ipAddress: r.ipAddress, hostname: r.hostname, macAddress: r.macAddress, description: r.description })), ...devices.map(d => ({ ipAddress: d.ipAddress!, hostname: d.name, macAddress: d.macAddress, description: null })), ...switches.map(s => ({ ipAddress: s.managementIp!, hostname: s.hostname, macAddress: null, description: null })), ...racks.map(r => ({ ipAddress: r.managementIp!, hostname: r.name, macAddress: null, description: null }))];
    const counts = new Map<string, number>(); for (const r of all) counts.set(r.ipAddress, (counts.get(r.ipAddress) ?? 0) + 1);
    const unique = all.filter(r => counts.get(r.ipAddress) === 1), result = renderAddressFile(unique, format);
    return { ...result, skipped: result.skipped + all.length - unique.length, note: 'Konfliktadressen und unvollständige Datensätze werden ausgelassen. DNS-/DHCP-Export ist ein Konfigurationsausschnitt, keine vollständige Serverkonfiguration.' };
  }
}
@Controller('integrations') @NoAudit()
class AddressImportController {
  constructor(private service: AddressImportService) {}
  @Post('address-preview') @Roles(Role.ADMIN, Role.TECHNICIAN) preview(@Body() dto: AddressPreviewDto) { return this.service.preview(dto); }
  @Post('address-apply') @Roles(Role.ADMIN, Role.TECHNICIAN) apply(@Body() dto: AddressApplyDto) { return this.service.apply(dto); }
  @Get('address-export') export(@Query() dto: AddressExportDto) { return this.service.export(dto.format); }
}
@Module({ controllers: [AddressImportController], providers: [AddressImportService], exports: [AddressImportService] })
export class AddressImportModule {}
