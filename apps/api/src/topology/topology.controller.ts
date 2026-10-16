import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { AuditAction } from '../common/decorators/audit-action.decorator';
import { AuditObject } from '../common/decorators/audit-object.decorator';
import { SnmpDefaultDto } from './snmp.dto';
import { ConfirmLinkDto, DismissLinkDto } from './topology.dto';
import { TopologyService } from './topology.service';

// Objekt-IDs fuer das Audit aus den Handler-Ergebnissen ableiten.
const portIdsFromConfirm = (ctx: { result: unknown }) => {
  const r = ctx.result as { localPortId?: number; remotePortId?: number } | undefined;
  return [r?.localPortId, r?.remotePortId].filter((v): v is number => v != null);
};
const portIdFromDismiss = (ctx: { result: unknown }) =>
  (ctx.result as { localPortId?: number | null } | undefined)?.localPortId ?? undefined;
const tenantIdFromResult = (ctx: { result: unknown }) => (ctx.result as { tenantId?: number } | undefined)?.tenantId;

// Audit-Objekttyp festgeschrieben (= bisher aus dem Klassennamen abgeleitet) – nicht umbenennen.
@AuditObject('Topology')
@Controller('topology')
export class TopologyController {
  constructor(private readonly svc: TopologyService) {}

  @Get('links') links() {
    return this.svc.links();
  }
  @Get('drift') drift() {
    return this.svc.drift();
  }
  @Get('scans') scans() {
    return this.svc.listScans();
  }
  @Get('scan/:id') scan(@Param('id', ParseIntPipe) id: number) {
    return this.svc.getScan(id);
  }
  @Get('snmp-default') getDefault() {
    return this.svc.getDefault();
  }

  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Post('scan')
  runScan() {
    return this.svc.scan();
  }
  // Uplink uebernehmen schreibt linkedPortId auf beiden Ports -> Audit je Port.
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @AuditAction('UPDATE')
  @AuditObject('Ports', { idFrom: portIdsFromConfirm })
  @Post('links/confirm')
  confirm(@Body() dto: ConfirmLinkDto) {
    return this.svc.confirm(dto);
  }
  // Vorschlag verwerfen (nur der Vorschlag wird geloescht; Port bleibt unveraendert).
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @AuditAction('DELETE')
  @AuditObject('Ports', { idFrom: portIdFromDismiss })
  @Post('links/dismiss')
  dismiss(@Body() dto: DismissLinkDto) {
    return this.svc.dismiss(dto);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @AuditObject('SnmpDefault', { idFrom: tenantIdFromResult })
  @Put('snmp-default')
  setDefault(@Body() dto: SnmpDefaultDto) {
    return this.svc.setDefault(dto);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @AuditObject('SnmpDefault', { idFrom: tenantIdFromResult })
  @Delete('snmp-default')
  clearDefault() {
    return this.svc.clearDefault();
  }
}
