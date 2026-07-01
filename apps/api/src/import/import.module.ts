import { BadRequestException, Body, Controller, Get, Module, Post } from '@nestjs/common';
import { DeviceType, Role } from '@prisma/client';
import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { Roles } from '../common/decorators/roles.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { MetricsService } from '../common/metrics/metrics.service';
import { csvToRecords } from '../common/csv/csv';

// Obergrenzen fuer den CSV-Import (Ressourcenschutz, BACKLOG P1).
const MAX_CSV_CHARS = 1_000_000; // ~1 MB Text
const MAX_CSV_ROWS = 5000;

class ImportCsvDto {
  @IsString() @MaxLength(MAX_CSV_CHARS, { message: `CSV ist zu gross (max. ${MAX_CSV_CHARS} Zeichen).` })
  csv: string;
  // Probelauf (geführter Workflow): nur prüfen/zählen, nichts anlegen.
  @IsOptional() @IsBoolean() dryRun?: boolean;
}

interface ImportResult {
  total: number;
  created: number;
  dryRun: boolean;
  errors: { line: number; message: string }[];
  warnings: { line: number; message: string }[];
}

const DEVICE_TYPES = new Set<string>(Object.values(DeviceType));

// Spaltenüberschriften der Geräte-Importvorlage (Reihenfolge egal, Header zählt).
const DEVICE_TEMPLATE =
  'name,type,ipAddress,macAddress,room\n' +
  'Beispiel-PC,PC,192.168.10.20,00:11:22:33:44:55,Raum 101\n';

@Controller('import')
class ImportController {
  constructor(
    private prisma: PrismaService,
    private tenant: TenantContext,
    private metrics: MetricsService,
  ) {}

  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post('devices')
  async devices(@Body() dto: ImportCsvDto): Promise<ImportResult> {
    const tenantId = this.tenant.requireTenantId();
    const records = csvToRecords(dto.csv ?? '');
    if (records.length > MAX_CSV_ROWS) {
      throw new BadRequestException(`Zu viele Zeilen (${records.length}). Maximal ${MAX_CSV_ROWS} pro Import.`);
    }

    // Raum-Namen -> IDs (für optionale Zuordnung). Mehrdeutige Namen werden als
    // solche erkannt und führen zu einer Warnung statt einer falschen Zuordnung.
    const rooms = await this.prisma.room.findMany({ where: { tenantId }, select: { id: true, name: true } });
    const roomsByName = new Map<string, number[]>();
    for (const r of rooms) {
      const key = r.name.trim().toLowerCase();
      roomsByName.set(key, [...(roomsByName.get(key) ?? []), r.id]);
    }

    const dryRun = dto.dryRun ?? false;
    const result: ImportResult = { total: records.length, created: 0, dryRun, errors: [], warnings: [] };

    for (let i = 0; i < records.length; i++) {
      const rec = records[i];
      const line = i + 2; // +1 Kopfzeile, +1 für 1-basierte Zeilennummer
      const name = (rec.name ?? '').trim();
      if (!name) {
        result.errors.push({ line, message: 'Spalte „name" fehlt oder ist leer.' });
        continue;
      }

      // Typ optional; leer => OTHER, ungültig => Fehler.
      let type: DeviceType = DeviceType.OTHER;
      const rawType = (rec.type ?? '').trim().toUpperCase();
      if (rawType) {
        if (!DEVICE_TYPES.has(rawType)) {
          result.errors.push({ line, message: `Ungültiger Typ „${rec.type}". Erlaubt: ${[...DEVICE_TYPES].join(', ')}.` });
          continue;
        }
        type = rawType as DeviceType;
      }

      // Raum optional zuordnen.
      let roomId: number | undefined;
      const roomName = (rec.room ?? '').trim();
      if (roomName) {
        const matches = roomsByName.get(roomName.toLowerCase());
        if (!matches || matches.length === 0) {
          result.warnings.push({ line, message: `Raum „${roomName}" nicht gefunden – Gerät ohne Raum angelegt.` });
        } else if (matches.length > 1) {
          result.warnings.push({ line, message: `Raum „${roomName}" ist mehrdeutig – Gerät ohne Raum angelegt.` });
        } else {
          roomId = matches[0];
        }
      }

      // Probelauf: nichts schreiben, aber als „würde angelegt" zählen.
      if (dryRun) {
        result.created++;
        continue;
      }
      try {
        await this.prisma.device.create({
          data: {
            name,
            type,
            ipAddress: (rec.ipaddress ?? '').trim() || null,
            macAddress: (rec.macaddress ?? '').trim() || null,
            roomId,
            tenantId,
          },
        });
        result.created++;
      } catch (e) {
        result.errors.push({ line, message: e instanceof Error ? e.message : 'Unbekannter Fehler beim Anlegen.' });
      }
    }

    // Nur echte Läufe zählen (Probelauf schreibt nichts).
    if (!dryRun) {
      this.metrics.inc('import_run');
      if (result.errors.length) this.metrics.inc('import_error', result.errors.length);
    }
    return result;
  }

  // CSV-Vorlage für den Geräte-Import (Header + Beispielzeile).
  @Get('devices/template')
  template(): { filename: string; csv: string } {
    return { filename: 'geraete-import-vorlage.csv', csv: DEVICE_TEMPLATE };
  }
}

@Module({
  controllers: [ImportController],
})
export class ImportModule {}
