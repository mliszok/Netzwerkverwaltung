import { Global, Module } from '@nestjs/common';
import { MetricsService } from './metrics.service';

/**
 * Global, damit beliebige Feature-Module (Auth, Topology, Import, Backup) ohne
 * gegenseitige Imports Zähler erhöhen können.
 */
@Global()
@Module({
  providers: [MetricsService],
  exports: [MetricsService],
})
export class MetricsModule {}
