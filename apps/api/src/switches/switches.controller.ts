import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { NoAudit } from '../common/decorators/no-audit.decorator';
import { AuditAction } from '../common/decorators/audit-action.decorator';
import { AuditIdContext, AuditObject } from '../common/decorators/audit-object.decorator';
import { CurrentUser, JwtUser } from '../common/decorators/current-user.decorator';
import { SnmpConfigDto } from '../topology/snmp.dto';
import { CreateSwitchDto, UpdateSwitchDto, RenamePortsDto, UpdatePortRowsDto, UpdatePortRowsResult } from './switches.dto';
import { SwitchesService } from './switches.service';

/** Audit fuer PATCH /switches/:id/ports: ein Eintrag je tatsaechlich geschriebenem Port, keiner beim Probelauf. */
function appliedPortIds(ctx: AuditIdContext): number[] | undefined {
  const result = ctx.result as UpdatePortRowsResult | undefined;
  if (!result?.applied) return undefined;
  return result.items.filter((i) => i.status === 'ok').map((i) => i.id);
}
/** Audit-Wert: nur die geschriebenen Zeilen des Requests (statt des gesamten Bodys). */
function appliedPortRows(ctx: AuditIdContext) {
  const ids = new Set(appliedPortIds(ctx) ?? []);
  const body = ctx.req.body as UpdatePortRowsDto | undefined;
  return { viaSwitchId: Number(ctx.req.params?.id), items: (body?.items ?? []).filter((i) => ids.has(i.id)) };
}

// Audit-Objekttyp explizit festgeschrieben (nicht aus dem Klassennamen abgeleitet).
@AuditObject('Switches')
@Controller('switches')
export class SwitchesController {
  constructor(private readonly svc: SwitchesService) {}

  @Get() findAll(@Query('rackId', new ParseIntPipe({ optional: true })) rackId?: number) {
    return this.svc.findAll(rackId);
  }
  @Get(':id') findOne(@Param('id', ParseIntPipe) id: number) {
    return this.svc.findOne(id);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post() create(@Body() dto: CreateSwitchDto) {
    return this.svc.create(dto);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id') update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateSwitchDto,
  ) {
    return this.svc.update(id, dto);
  }
  // Tabellenmodus: je Port eigene Werte, mit Probelauf und Konfliktliste. Audit je
  // geschriebenem Port (Objekttyp „Ports" wie PATCH /ports/bulk); Probelauf/Konflikt -> kein Eintrag.
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Patch(':id/ports')
  @AuditObject('Ports', { idFrom: appliedPortIds, newValueFrom: appliedPortRows })
  updatePortRows(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdatePortRowsDto) {
    return this.svc.updatePortRows(id, dto);
  }
  // Alle Daten-Ports nach Namensschema umbenennen (Port-Verlauf wird je Port geschrieben).
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Patch(':id/ports/rename')
  renamePorts(@Param('id', ParseIntPipe) id: number, @Body() dto: RenamePortsDto, @CurrentUser() user: JwtUser) {
    return this.svc.renamePorts(id, dto, user.id);
  }
  // Aus dem Rack nehmen = Stammdatenänderung (Rack/Position) → UPDATE, nicht CREATE.
  @Roles(Role.ADMIN, Role.TECHNICIAN) @AuditAction('UPDATE') @Post(':id/remove-from-rack') removeFromRack(
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.svc.removeFromRack(id);
  }
  @Get(':id/snmp') getSnmp(@Param('id', ParseIntPipe) id: number) {
    return this.svc.getSnmp(id);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id/snmp') setSnmp(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SnmpConfigDto,
  ) {
    return this.svc.setSnmp(id, dto);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Delete(':id/snmp') clearSnmp(@Param('id', ParseIntPipe) id: number) {
    return this.svc.clearSnmp(id);
  }
  // Reiner SNMP-Status-Refresh – nicht ins Audit schreiben (Datenminimierung, keine Dokumentationsänderung).
  @Roles(Role.ADMIN, Role.TECHNICIAN) @NoAudit() @Post(':id/poll-status') pollStatus(
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.svc.pollLinkStatus(id);
  }
  // SNMP-Erreichbarkeit testen (kein Schreibvorgang) – nicht ins Audit.
  @Roles(Role.ADMIN, Role.TECHNICIAN) @NoAudit() @HttpCode(HttpStatus.OK) @Post(':id/snmp-test') snmpTest(
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.svc.testSnmp(id);
  }
  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.remove(id);
  }
}
