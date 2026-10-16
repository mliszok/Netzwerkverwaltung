import { Body, Controller, Header, Param, ParseIntPipe, Post } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { NoAudit } from '../common/decorators/no-audit.decorator';
import { AuditObject } from '../common/decorators/audit-object.decorator';
import { ConfigImportService } from './config-import.service';
import { ApplyConfigDto, ConfigImportDto } from './config.dto';

@AuditObject('Import')
@Controller('import/switches')
export class ConfigImportController {
  constructor(private readonly service: ConfigImportService) {}
  // Uploaded configurations can contain credentials. Only allowlisted changes are audited by the service.
  @Post(':id/configuration/preview')
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @NoAudit()
  @Header('Cache-Control', 'no-store')
  preview(@Param('id', ParseIntPipe) id: number, @Body() dto: ConfigImportDto) {
    return this.service.preview(id, dto);
  }
  @Post(':id/configuration/apply')
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @NoAudit()
  @Header('Cache-Control', 'no-store')
  apply(@Param('id', ParseIntPipe) id: number, @Body() dto: ApplyConfigDto) {
    return this.service.apply(id, dto);
  }
}
