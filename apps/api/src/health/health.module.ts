import { Controller, Get, Injectable, Module } from '@nestjs/common';
import { Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { Public } from '../common/decorators/public.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { MetricsService, type MetricsSnapshot } from '../common/metrics/metrics.service';
import { AuditObject } from '../common/decorators/audit-object.decorator';

interface HealthResult {
  status: 'ok' | 'degraded';
  db: 'up' | 'down';
  version: string;
  uptimeSeconds: number;
  timestamp: string;
}

@Injectable()
export class HealthService {
  constructor(private prisma: PrismaService) {}

  async check(): Promise<HealthResult> {
    let db: 'up' | 'down' = 'down';
    try {
      // Leichte Verbindungspruefung gegen die Datenbank.
      await this.prisma.$queryRaw`SELECT 1`;
      db = 'up';
    } catch {
      db = 'down';
    }
    return {
      status: db === 'up' ? 'ok' : 'degraded',
      db,
      version: process.env.APP_VERSION || 'development',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }
}

// Audit-Objekttyp festgeschrieben (= bisher aus dem Klassennamen abgeleitet) – nicht umbenennen.
@AuditObject('Health')
@Controller('health')
class HealthController {
  constructor(
    private readonly svc: HealthService,
    private readonly metrics: MetricsService,
  ) {}

  // Oeffentlich (kein JWT/Tenant) – fuer Monitoring/Healthchecks. Prueft API + DB.
  @Public()
  @Get()
  check() {
    return this.svc.check();
  }

  // Betriebsmetriken (P2 „Observability"). Bewusst NICHT oeffentlich: die Zaehler
  // (u.a. Login-Fehler) sind betrieblich sensibel; nur Admins duerfen sie sehen.
  // Mandantenunabhaengig (kein X-Tenant-Id noetig).
  @Roles(Role.ADMIN)
  @Get('metrics')
  getMetrics(): MetricsSnapshot {
    return this.metrics.snapshot();
  }
}

@Module({
  controllers: [HealthController],
  providers: [HealthService],
  exports: [HealthService],
})
export class HealthModule {}
