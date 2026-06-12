import { Global, Module } from '@nestjs/common';
import { TenantContext } from './tenant-context.service';

/** Stellt den TenantContext app-weit bereit. */
@Global()
@Module({
  providers: [TenantContext],
  exports: [TenantContext],
})
export class TenantModule {}
