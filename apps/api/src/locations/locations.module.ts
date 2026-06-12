import { Module } from '@nestjs/common';
import { LocationsService } from './locations.service';
import {
  BuildingsController,
  FloorsController,
  RoomsController,
  SitesController,
} from './locations.controllers';

@Module({
  controllers: [SitesController, BuildingsController, FloorsController, RoomsController],
  providers: [LocationsService],
})
export class LocationsModule {}
