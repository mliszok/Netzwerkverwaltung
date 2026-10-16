import { Body, Controller, Get, Post } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { AuditIdContext, AuditObject } from '../common/decorators/audit-object.decorator';
import { ImportCsvDto, ImportResult } from './import.dto';
import { ImportService } from './import.service';

// Spaltenüberschriften der Importvorlagen (Reihenfolge egal, Header zählt).
const DEVICE_TEMPLATE =
  'name,type,ipAddress,macAddress,serialNumber,site,building,floor,room\n' + 'Beispiel-PC,PC,192.168.10.20,00:11:22:33:44:55,SN-101,Standort A,Hauptgebäude,EG,Raum 101\n';
const OUTLET_TEMPLATE = 'label;raum;beschreibung\n' + 'D-101-01;Raum 101;Dose links neben der Tür\n';
const CONNECTION_TEMPLATE =
  'switch;port;patchfeld;panelport;dose;raum\n' + 'SW-OG2-01;Gi1/0/24;PP-OG2-A;24;D-214-02;Raum 214\n';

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
export class ImportController {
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
