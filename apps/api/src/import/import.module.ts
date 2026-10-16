import { Module } from '@nestjs/common';
import { ImportController } from './import.controller';
import { ImportService } from './import.service';
import { ConfigImportController } from './config-import.controller';
import { ConfigImportService } from './config-import.service';

@Module({
  controllers: [ImportController, ConfigImportController],
  providers: [ImportService, ConfigImportService],
  exports: [ImportService],
})
export class ImportModule {}
