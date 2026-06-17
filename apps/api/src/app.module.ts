import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { join } from 'path';

import { PrismaModule } from './prisma/prisma.module';
import { TenantModule } from './common/tenant/tenant.module';
import { PortStatusModule } from './common/port-status/port-status.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { TenantsModule } from './tenants/tenants.module';
import { LocationsModule } from './locations/locations.module';
import { RacksModule } from './racks/racks.module';
import { VlansModule } from './vlans/vlans.module';
import { SwitchesModule } from './switches/switches.module';
import { PortsModule } from './ports/ports.module';
import { PatchPanelsModule } from './patchpanels/patchpanels.module';
import { OutletsModule } from './outlets/outlets.module';
import { DevicesModule } from './devices/devices.module';
import { PatchPlansModule } from './patchplans/patchplans.module';
import { SearchModule } from './search/search.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { ExportModule } from './export/export.module';
import { IpamModule } from './ipam/ipam.module';
import { ReachabilityModule } from './reachability/reachability.module';
import { ImportModule } from './import/import.module';
import { BackupModule } from './backup/backup.module';
import { RackDevicesModule } from './rackdevices/rackdevices.module';
import { TopologyModule } from './topology/topology.module';

import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { TenantGuard } from './common/tenant/tenant.guard';
import { TenantContextMiddleware } from './common/tenant/tenant-context.middleware';
import { AuditInterceptor } from './common/audit/audit.interceptor';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // .env liegt im Monorepo-Root
      envFilePath: [join(__dirname, '..', '..', '..', '.env'), '.env'],
    }),
    PrismaModule,
    TenantModule,
    PortStatusModule,
    AuditModule,
    AuthModule,
    UsersModule,
    TenantsModule,
    LocationsModule,
    RacksModule,
    VlansModule,
    SwitchesModule,
    PortsModule,
    PatchPanelsModule,
    OutletsModule,
    DevicesModule,
    PatchPlansModule,
    SearchModule,
    DashboardModule,
    ExportModule,
    IpamModule,
    ReachabilityModule,
    ImportModule,
    BackupModule,
    RackDevicesModule,
    TopologyModule,
  ],
  providers: [
    // JWT-Schutz global, dann RBAC, dann Mandanten-Kontext setzen
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: TenantGuard },
    // Schreibende Anfragen zentral ins Auditlog schreiben
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(TenantContextMiddleware).forRoutes('*');
  }
}
