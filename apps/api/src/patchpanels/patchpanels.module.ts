import { Module } from '@nestjs/common';
import { PatchPanelsController } from './patchpanels.controller';
import { PatchPanelsService } from './patchpanels.service';

@Module({
  controllers: [PatchPanelsController],
  providers: [PatchPanelsService],
  exports: [PatchPanelsService],
})
export class PatchPanelsModule {}
