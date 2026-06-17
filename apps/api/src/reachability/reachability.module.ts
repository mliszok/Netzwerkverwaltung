import { Body, Controller, Get, Injectable, Module, Post } from '@nestjs/common';
import { Socket } from 'net';
import { Role } from '@prisma/client';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { Roles } from '../common/decorators/roles.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';

// Hinweis: Es handelt sich um einen TCP-Connect-Test, kein ICMP-Ping. ICMP
// erfordert im Container Sonderrechte (CAP_NET_RAW) und ist oft nicht verfügbar.
// Als „erreichbar" gilt ein Host, der auf einem der Standard-Ports antwortet.
const DEFAULT_PORTS = [443, 80, 22];
const TIMEOUT_MS = 1500;

class CheckHostDto {
  @IsString() host: string;
  @IsOptional() @IsInt() @Min(1) @Max(65535) port?: number;
}

interface ProbeResult {
  reachable: boolean;
  /** Antwortzeit in ms (nur bei reachable=true gesetzt). */
  latencyMs?: number;
  /** Port, über den die Verbindung zustande kam. */
  port?: number;
}

@Injectable()
class ReachabilityService {
  constructor(private prisma: PrismaService, private tenant: TenantContext) {}

  /** Einzelner TCP-Connect-Versuch auf host:port. */
  private tcpProbe(host: string, port: number): Promise<{ ok: boolean; latencyMs: number }> {
    return new Promise((resolve) => {
      const socket = new Socket();
      const start = Date.now();
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        resolve({ ok, latencyMs: Date.now() - start });
      };
      socket.setTimeout(TIMEOUT_MS);
      socket.once('connect', () => done(true));
      socket.once('timeout', () => done(false));
      socket.once('error', () => done(false));
      socket.connect(port, host);
    });
  }

  /** Probiert die angegebenen Ports der Reihe nach; erster Erfolg zählt. */
  async probeHost(host: string, ports: number[]): Promise<ProbeResult> {
    for (const port of ports) {
      const { ok, latencyMs } = await this.tcpProbe(host, port);
      if (ok) return { reachable: true, latencyMs, port };
    }
    return { reachable: false };
  }

  async checkHost(host: string, port?: number): Promise<ProbeResult> {
    return this.probeHost(host, port ? [port] : DEFAULT_PORTS);
  }

  /** Erreichbarkeit aller Switches des Mandanten mit hinterlegter Management-IP. */
  async checkSwitches() {
    const switches = await this.prisma.switch.findMany({
      where: { tenantId: this.tenant.requireTenantId(), NOT: { managementIp: null } },
      select: { id: true, hostname: true, managementIp: true },
    });
    return Promise.all(
      switches.map(async (s) => ({
        id: s.id,
        hostname: s.hostname,
        host: s.managementIp!,
        ...(await this.probeHost(s.managementIp!, DEFAULT_PORTS)),
      })),
    );
  }
}

@Controller('reachability')
class ReachabilityController {
  constructor(private readonly svc: ReachabilityService) {}

  @Get('switches') switches() { return this.svc.checkSwitches(); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post('check')
  check(@Body() dto: CheckHostDto) { return this.svc.checkHost(dto.host, dto.port); }
}

@Module({
  controllers: [ReachabilityController],
  providers: [ReachabilityService],
})
export class ReachabilityModule {}
