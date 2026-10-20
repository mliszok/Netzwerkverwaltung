import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { BulkDescriptionDto } from '../common/bulk/metadata.dto';
import { Roles } from '../common/decorators/roles.decorator';
import { AuditAction } from '../common/decorators/audit-action.decorator';
import { NoAudit } from '../common/decorators/no-audit.decorator';
import { CurrentUser, JwtUser } from '../common/decorators/current-user.decorator';
import { AuditObject, type AuditObjectOptions } from '../common/decorators/audit-object.decorator';
import { CreatePatchPanelDto, UpdatePatchPanelDto, LinkPortDto, LinkPanelPortDto, UpdatePanelPortDto, BulkPatchDto, AssignOutletsDto } from './patchpanels.dto';
import { PatchPanelsService } from './patchpanels.service';

const panelPortAudit: AuditObjectOptions = {
  idFrom: ({ result }) => (result as { patchPanelId?: number } | null)?.patchPanelId,
  newValueFrom: ({ result, req }) => {
    const port = result as { id: number; number: number };
    return { ...(req.body as object), auditSource: 'patchpanel-port', patchPanelPortId: port.id, portNumber: port.number };
  },
};

// Audit-Objekttyp festgeschrieben (= bisher aus dem Klassennamen abgeleitet) – nicht umbenennen.
@AuditObject('PatchPanels')
@Controller('patchpanels')
export class PatchPanelsController {
  constructor(private readonly svc: PatchPanelsService) {}

  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Patch('bulk')
  @AuditObject('PatchPanels', { idFrom: ctx => (ctx.result as { ids: number[] }).ids, newValueFrom: ctx => (ctx.req.body as BulkDescriptionDto).data })
  bulkUpdate(@Body() dto: BulkDescriptionDto) { return this.svc.bulkUpdate(dto); }

  @Get() findAll(@Query('rackId', new ParseIntPipe({ optional: true })) rackId?: number) {
    return this.svc.findAll(rackId);
  }
  @Get(':id') findOne(@Param('id', ParseIntPipe) id: number) {
    return this.svc.findOne(id);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post() create(@Body() dto: CreatePatchPanelDto) {
    return this.svc.create(dto);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id') update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdatePatchPanelDto,
  ) {
    return this.svc.update(id, dto);
  }
  // Aus dem Rack nehmen = Stammdatenänderung (Rack/Position) → UPDATE, nicht CREATE.
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @AuditAction('UPDATE')
  @Post(':id/remove-from-rack')
  removeFromRack(@Param('id', ParseIntPipe) id: number) {
    return this.svc.removeFromRack(id);
  }
  // Massen-Patchung / Dosen-Zuordnung: Audit schreibt der Service selbst (nur bei
  // echter Ausführung, je Port/Dose) – der Interceptor würde sonst auch Probeläufe loggen.
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @NoAudit()
  @HttpCode(HttpStatus.OK)
  @Post(':id/bulk-patch')
  bulkPatch(@Param('id', ParseIntPipe) id: number, @Body() dto: BulkPatchDto, @CurrentUser() user: JwtUser) {
    return this.svc.bulkPatch(id, dto, user.id);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @NoAudit()
  @HttpCode(HttpStatus.OK)
  @Post(':id/assign-outlets')
  assignOutlets(@Param('id', ParseIntPipe) id: number, @Body() dto: AssignOutletsDto, @CurrentUser() user: JwtUser) {
    return this.svc.assignOutlets(id, dto, user.id);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Patch('ports/:portId/link')
  @AuditObject('PatchPanels', panelPortAudit)
  linkPort(@Param('portId', ParseIntPipe) portId: number, @Body() dto: LinkPortDto) {
    return this.svc.linkPort(portId, dto);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Patch('ports/:portId/panel-link')
  @AuditObject('PatchPanels', panelPortAudit)
  linkPanelPort(@Param('portId', ParseIntPipe) portId: number, @Body() dto: LinkPanelPortDto) {
    return this.svc.linkPanelPort(portId, dto);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Patch('ports/:portId')
  @AuditObject('PatchPanels', panelPortAudit)
  updatePort(@Param('portId', ParseIntPipe) portId: number, @Body() dto: UpdatePanelPortDto) {
    return this.svc.updatePort(portId, dto);
  }
  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.remove(id);
  }
}
