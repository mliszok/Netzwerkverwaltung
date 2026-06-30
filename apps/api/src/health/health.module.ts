import { Controller, Get, Injectable, Module } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Public } from '../common/decorators/public.decorator';

interface HealthResult {
  status: 'ok' | 'degraded';
  db: 'up' | 'down';
  uptimeSeconds: number;
  timestamp: string;
}

@Injectable()
class HealthService {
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
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }
}

@Controller('health')
class HealthController {
  constructor(private readonly svc: HealthService) {}

  // Oeffentlich (kein JWT/Tenant) – fuer Monitoring/Healthchecks. Prueft API + DB.
  @Public()
  @Get()
  check() {
    return this.svc.check();
  }
}

@Module({
  controllers: [HealthController],
  providers: [HealthService],
})
export class HealthModule {}
