import { Module } from '@nestjs/common';
import { ImportController } from './import.controller';
import { ImportService } from './import.service';
import { ConfigImportController } from './config-import.controller';
import { ConfigImportService } from './config-import.service';
import { SshImportController, SshImportService } from './ssh-import';

@Module({
  controllers: [ImportController, ConfigImportController, SshImportController],
  providers: [ImportService, ConfigImportService, SshImportService],
  exports: [ImportService, ConfigImportService, SshImportService],
})
export class ImportModule {}
