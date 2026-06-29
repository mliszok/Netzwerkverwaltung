import { Global, Module } from '@nestjs/common';
import { TenantContext } from './tenant-context.service';
import { TenantFkService } from './tenant-fk.service';

/** Stellt den TenantContext und die Fremdschluessel-Pruefung app-weit bereit. */
@Global()
@Module({
  providers: [TenantContext, TenantFkService],
  exports: [TenantContext, TenantFkService],
})
export class TenantModule {}
