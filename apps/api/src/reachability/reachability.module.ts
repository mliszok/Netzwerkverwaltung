import { BadRequestException, Body, Controller, Get, Injectable, Module, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Socket } from 'net';
import { Role } from '@prisma/client';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { Roles } from '../common/decorators/roles.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { ipToInt, isProbeableIpv4 } from '../common/ip/ipv4';
import { IsProbeableIpv4 } from '../common/validators/network.validator';
import { AuditObject } from '../common/decorators/audit-object.decorator';

// Hinweis: Es handelt sich um einen TCP-Connect-Test, kein ICMP-Ping. ICMP
// erfordert im Container Sonderrechte (CAP_NET_RAW) und ist oft nicht verfügbar.
// Als „erreichbar" gilt ein Host, der auf einem der Standard-Ports antwortet.
const DEFAULT_PORTS = [443, 80, 22];
const TIMEOUT_MS = 1500;

// Ziel muss eine IPv4-Adresse sein (kein Hostname) und darf nicht auf den
// API-Container selbst bzw. das Docker-Netz zeigen (Loopback, Link-Local,
// Multicast, 0.0.0.0/8) – sonst waere der Endpunkt ein interner Portscanner.
class CheckHostDto {
  @IsString() @IsProbeableIpv4() host!: string;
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
export class ReachabilityService {
  constructor(
    private prisma: PrismaService,
    private tenant: TenantContext,
  ) {}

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
    const target = host.trim();
    // Zweite Verteidigungslinie zusaetzlich zur DTO-Validierung.
    if (!isProbeableIpv4(target)) {
      throw new BadRequestException('Ungültiges Ziel: erwartet eine erreichbare IPv4-Adresse.');
    }
    return this.probeHost(target, port ? [port] : DEFAULT_PORTS);
  }

  /** Erreichbarkeit aller Switches des Mandanten mit hinterlegter Management-IP. */
  async checkSwitches() {
    const switches = await this.prisma.switch.findMany({
      where: { tenantId: this.tenant.requireTenantId(), NOT: { managementIp: null } },
      select: { id: true, hostname: true, managementIp: true },
    });
    return Promise.all(
      switches.map(async (s) => {
        const host = s.managementIp!.trim();
        // Gespeicherte IPv4-Adressen in gesperrten Bereichen (Loopback, Link-Local,
        // Multicast) werden nicht angefasst; Hostnamen aus Altbestaenden weiterhin.
        const blocked = ipToInt(host) != null && !isProbeableIpv4(host);
        return {
          id: s.id,
          hostname: s.hostname,
          host,
          ...(blocked ? { reachable: false } : await this.probeHost(host, DEFAULT_PORTS)),
        };
      }),
    );
  }
}

// Audit-Objekttyp festgeschrieben (= bisher aus dem Klassennamen abgeleitet) – nicht umbenennen.
@AuditObject('Reachability')
@Controller('reachability')
class ReachabilityController {
  constructor(private readonly svc: ReachabilityService) {}

  @Get('switches') switches() {
    return this.svc.checkSwitches();
  }
  // Eigenes, strengeres Limit (30/min je IP) – jeder Aufruf oeffnet bis zu drei
  // TCP-Verbindungen nach aussen.
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Post('check')
  check(@Body() dto: CheckHostDto) {
    return this.svc.checkHost(dto.host, dto.port);
  }
}

@Module({
  controllers: [ReachabilityController],
  providers: [ReachabilityService],
  exports: [ReachabilityService],
})
export class ReachabilityModule {}
