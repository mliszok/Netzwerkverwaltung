import { Global, Module } from '@nestjs/common';
import { PortStatusService } from './port-status.service';

/** Stellt den PortStatusService app-weit bereit. */
@Global()
@Module({
  providers: [PortStatusService],
  exports: [PortStatusService],
})
export class PortStatusModule {}
