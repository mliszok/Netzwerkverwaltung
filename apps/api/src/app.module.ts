import { DocumentationModule } from './documentation/documentation.module';
import { ResourcesModule } from './resources/resources.module';
import { FloorPlansModule } from './floor-plans/floor-plans.module';
import { EquipmentModule } from './equipment/equipment.module';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { ScheduleModule } from '@nestjs/schedule';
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
import { HealthModule } from './health/health.module';
import { MetricsModule } from './common/metrics/metrics.module';
import { SystemUpdateModule } from './system-update/system-update.module';
import { SavedViewsModule } from './saved-views/saved-views.module';
import { ChangesModule } from './changes/changes.module';
import { AddressImportModule } from './integrations/address-import';
import { MonitoringModule } from './integrations/monitoring';
import { ChangeApprovalInterceptor } from './changes/change-approval.interceptor';
import { SiteScopeInterceptor } from './common/guards/site-scope.interceptor';

import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { TenantGuard } from './common/tenant/tenant.guard';
import { AuditInterceptor } from './common/audit/audit.interceptor';
import { PrismaExceptionFilter } from './common/prisma/prisma-exception.filter';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // .env liegt im Monorepo-Root
      envFilePath: [join(__dirname, '..', '..', '..', '.env'), '.env'],
    }),
    // Basis-Rate-Limit pro IP und Route (DSGVO B6). Der Schlüssel enthält die
    // Route, d.h. 120/min gilt je Endpunkt – fuer normale Nutzung grosszuegig,
    // bremst aber Scraping/Brute-Force. Strengeres Limit auf /auth/login per
    // @Throttle im AuthController.
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
    // Aktiviert zeitgesteuerte Aufgaben (u.a. den täglichen Audit-Purge, B4).
    ScheduleModule.forRoot(),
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
    DocumentationModule,
    ResourcesModule,
    FloorPlansModule,
    EquipmentModule,
    IpamModule,
    ReachabilityModule,
    ImportModule,
    BackupModule,
    RackDevicesModule,
    TopologyModule,
    HealthModule,
    MetricsModule,
    SystemUpdateModule,
    SavedViewsModule,
    ChangesModule,
    AddressImportModule,
    MonitoringModule,
  ],
  providers: [
    // Rate-Limit zuerst (greift auch fuer @Public-Routen wie /auth/login),
    // dann JWT-Schutz, RBAC und Mandanten-Kontext.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: TenantGuard },
    // Schreibende Anfragen zentral ins Auditlog schreiben
    { provide: APP_INTERCEPTOR, useClass: SiteScopeInterceptor },
    { provide: APP_INTERCEPTOR, useClass: ChangeApprovalInterceptor },
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
    // Bekannte Prisma-Fehler (z.B. Doppelbelegung) sauber als HTTP-Status abbilden
    { provide: APP_FILTER, useClass: PrismaExceptionFilter },
  ],
})
export class AppModule {}
