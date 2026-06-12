import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { join } from 'path';

import { PrismaModule } from './prisma/prisma.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { LocationsModule } from './locations/locations.module';
import { RacksModule } from './racks/racks.module';
import { VlansModule } from './vlans/vlans.module';
import { SwitchesModule } from './switches/switches.module';
import { PortsModule } from './ports/ports.module';
import { PatchPanelsModule } from './patchpanels/patchpanels.module';
import { OutletsModule } from './outlets/outlets.module';
import { DevicesModule } from './devices/devices.module';
import { SearchModule } from './search/search.module';
import { DashboardModule } from './dashboard/dashboard.module';

import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // .env liegt im Monorepo-Root
      envFilePath: [join(__dirname, '..', '..', '..', '.env'), '.env'],
    }),
    PrismaModule,
    AuditModule,
    AuthModule,
    UsersModule,
    LocationsModule,
    RacksModule,
    VlansModule,
    SwitchesModule,
    PortsModule,
    PatchPanelsModule,
    OutletsModule,
    DevicesModule,
    SearchModule,
    DashboardModule,
  ],
  providers: [
    // JWT-Schutz global, dann RBAC
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
