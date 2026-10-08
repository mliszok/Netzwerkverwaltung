import {
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseIntPipe,
  Query,
  Res,
} from '@nestjs/common';
import { PortStatus, PortMode } from '@prisma/client';
import { Response } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { rackLocationInclude } from '../locations/location-chain.include';
import { contentType, ExportFormat, ExportReport, render } from './export.formatters';
import { buildCabinetReport, cabinetSwitchSelect } from './cabinet-report';
import { toCabinetPdf } from './cabinet-pdf';
import { AuditObject } from '../common/decorators/audit-object.decorator';

const statusLabel: Record<PortStatus, string> = {
  ACTIVE: 'Aktiv',
  FREE: 'Frei',
  RESERVED: 'Reserviert',
  ERROR: 'Fehler',
  UPLINK: 'Uplink',
};
const modeLabel: Record<PortMode, string> = { ACCESS: 'Access', TRUNK: 'Trunk' };

const portInclude = {
  // Standort-Kette des Verteilers (Switch -> Rack -> Raum -> Etage -> Gebäude -> Standort).
  switch: { include: rackLocationInclude },
  vlan: true,
  taggedVlans: { include: { vlan: true } },
  device: true,
  linkedPort: { include: { switch: { select: { hostname: true } } } },
  patchPanelPort: {
    include: {
      patchPanel: { select: { name: true } },
      outlet: { include: { devices: true, room: { select: { name: true } } } },
    },
  },
};

// Verteiler-Standort/-Etage eines Ports (über das Rack des Switches).
function switchLocation(p: {
  switch: {
    rack: {
      room: { name: string; floor: { name: string; building: { site: { name: string } } } | null } | null;
    } | null;
  };
}) {
  const room = p.switch.rack?.room ?? null;
  const floor = room?.floor ?? null;
  return { site: floor?.building?.site?.name ?? '', floor: floor?.name ?? '' };
}

@Injectable()
export class ExportService {
  constructor(
    private prisma: PrismaService,
    private tenant: TenantContext,
  ) {}

  async cabinetReport(switchId: number) {
    const tenantId = this.tenant.requireTenantId();
    const sw = await this.prisma.switch.findFirst({
      where: { id: switchId, tenantId },
      select: cabinetSwitchSelect,
    });
    if (!sw) throw new NotFoundException('Netzwerkknoten nicht gefunden');
    return buildCabinetReport(sw);
  }

  private vlanText(p: {
    vlan: { vlanId: number; name: string } | null;
    taggedVlans: { vlan: { vlanId: number; name: string } }[];
  }) {
    const parts: string[] = [];
    if (p.vlan) parts.push(`${p.vlan.vlanId} ${p.vlan.name}`);
    for (const t of p.taggedVlans) parts.push(`${t.vlan.vlanId} ${t.vlan.name} (tagged)`);
    return parts.join(', ');
  }

  /** Alle Endgeraete am Port: direkt angeschlossen oder ueber die Dose (mehrere möglich). */
  private devicesOf(p: {
    device: { name: string; ipAddress?: string | null } | null;
    patchPanelPort: { outlet: { devices: { name: string; ipAddress?: string | null }[] } | null } | null;
  }) {
    return p.device ? [p.device] : (p.patchPanelPort?.outlet?.devices ?? []);
  }

  async portsReport(switchId?: number): Promise<ExportReport> {
    const tenantId = this.tenant.requireTenantId();
    const ports = await this.prisma.port.findMany({
      where: { switch: { tenantId }, switchId: switchId ?? undefined },
      orderBy: [{ switchId: 'asc' }, { id: 'asc' }],
      include: portInclude,
    });
    let title = 'Portliste (alle Switches)';
    if (switchId && ports[0]) title = `Portliste – ${ports[0].switch.hostname}`;

    return {
      title,
      columns: [
        { header: 'Switch', key: 'switch', width: 18 },
        { header: 'Port', key: 'port', width: 12 },
        { header: 'Status', key: 'status', width: 10 },
        { header: 'Modus', key: 'mode', width: 8 },
        { header: 'VLAN', key: 'vlan', width: 16 },
        { header: 'Beschreibung', key: 'description', width: 22 },
        { header: 'Direktlink', key: 'directLink', width: 22 },
        { header: 'Patchfeld', key: 'patch', width: 16 },
        { header: 'Dose', key: 'outlet', width: 14 },
        { header: 'Endgerät', key: 'device', width: 18 },
      ],
      rows: ports.map((p) => ({
        switch: p.switch.hostname,
        port: p.name,
        status: statusLabel[p.status],
        mode: modeLabel[p.mode],
        vlan: this.vlanText(p),
        description: p.description ?? '',
        directLink: p.linkedPort ? `${p.linkedPort.switch.hostname}:${p.linkedPort.name}` : '',
        patch: p.patchPanelPort ? `${p.patchPanelPort.patchPanel.name}:${p.patchPanelPort.number}` : '',
        outlet: p.patchPanelPort?.outlet?.label ?? '',
        device: this.devicesOf(p)
          .map((d) => d.name)
          .join(', '),
      })),
    };
  }

  /**
   * Patchplan: nur Ports mit dokumentierter Verbindung (Patchfeld, Direktlink oder Gerät).
   * Optional gefiltert nach dem Verteiler-Standort (Standort/Etage des Switch-Racks).
   */
  async connectionsReport(filter?: { siteId?: number; floorId?: number }): Promise<ExportReport> {
    const tenantId = this.tenant.requireTenantId();
    // Filter über das Rack des Switches (Verteilerseite).
    let switchWhere: Record<string, unknown> = { tenantId };
    if (filter?.floorId) {
      switchWhere = { tenantId, rack: { room: { floorId: filter.floorId } } };
    } else if (filter?.siteId) {
      switchWhere = { tenantId, rack: { room: { floor: { building: { siteId: filter.siteId } } } } };
    }

    const ports = await this.prisma.port.findMany({
      where: { switch: switchWhere },
      orderBy: [{ switchId: 'asc' }, { id: 'asc' }],
      include: portInclude,
    });
    const connected = ports.filter((p) => p.patchPanelPort || p.device || p.linkedPort);
    // Nach Verteiler-Standort -> Etage -> Switch -> Port sortieren (gruppierter Export).
    connected.sort((a, b) => {
      const la = switchLocation(a);
      const lb = switchLocation(b);
      return (
        la.site.localeCompare(lb.site) ||
        la.floor.localeCompare(lb.floor) ||
        a.switch.hostname.localeCompare(b.switch.hostname) ||
        a.name.localeCompare(b.name)
      );
    });

    // Titel an den aktiven Filter anpassen (Namen aus der ersten Zeile ableiten).
    let title = 'Patchplan / Verbindungen';
    if (connected[0]) {
      const loc = switchLocation(connected[0]);
      if (filter?.floorId) title = `Patchplan – ${[loc.site, loc.floor].filter(Boolean).join(' / ')}`;
      else if (filter?.siteId && loc.site) title = `Patchplan – ${loc.site}`;
    }

    return {
      title,
      columns: [
        { header: 'Standort', key: 'site', width: 18 },
        { header: 'Etage', key: 'floor', width: 14 },
        { header: 'Switch', key: 'switch', width: 18 },
        { header: 'Port', key: 'port', width: 12 },
        { header: 'Status', key: 'status', width: 10 },
        { header: 'VLAN', key: 'vlan', width: 16 },
        { header: 'Direktlink', key: 'directLink', width: 22 },
        { header: 'Patchfeld', key: 'patch', width: 16 },
        { header: 'Dose', key: 'outlet', width: 14 },
        { header: 'Raum', key: 'room', width: 14 },
        { header: 'Endgerät', key: 'device', width: 18 },
        { header: 'IP', key: 'ip', width: 14 },
      ],
      rows: connected.map((p) => {
        const devs = this.devicesOf(p);
        const loc = switchLocation(p);
        return {
          site: loc.site,
          floor: loc.floor,
          switch: p.switch.hostname,
          port: p.name,
          status: statusLabel[p.status],
          vlan: this.vlanText(p),
          directLink: p.linkedPort ? `${p.linkedPort.switch.hostname}:${p.linkedPort.name}` : '',
          patch: p.patchPanelPort ? `${p.patchPanelPort.patchPanel.name}:${p.patchPanelPort.number}` : '',
          outlet: p.patchPanelPort?.outlet?.label ?? '',
          room: p.patchPanelPort?.outlet?.room?.name ?? '',
          device: devs.map((d) => d.name).join(', '),
          ip: devs
            .map((d) => d.ipAddress)
            .filter(Boolean)
            .join(', '),
        };
      }),
    };
  }
}

// Audit-Objekttyp festgeschrieben (= bisher aus dem Klassennamen abgeleitet) – nicht umbenennen.
@AuditObject('Export')
@Controller('export')
class ExportController {
  constructor(private readonly svc: ExportService) {}

  private parseFormat(f?: string): ExportFormat {
    return f === 'xlsx' || f === 'pdf' ? f : 'csv';
  }

  private async send(res: Response, report: ExportReport, format: ExportFormat, baseName: string) {
    const buffer = await render(report, format);
    res.setHeader('Content-Type', contentType[format]);
    res.setHeader('Content-Disposition', `attachment; filename="${baseName}.${format}"`);
    res.send(buffer);
  }

  @Get('ports')
  async ports(
    @Res() res: Response,
    @Query('format') format?: string,
    @Query('switchId', new ParseIntPipe({ optional: true })) switchId?: number,
  ) {
    const f = this.parseFormat(format);
    const report = await this.svc.portsReport(switchId);
    await this.send(res, report, f, switchId ? `portliste-switch-${switchId}` : 'portliste');
  }

  @Get('switches/:id/ports')
  async switchPorts(@Res() res: Response, @Param('id', ParseIntPipe) id: number, @Query('format') format?: string) {
    const f = this.parseFormat(format);
    const report = await this.svc.portsReport(id);
    await this.send(res, report, f, `portliste-switch-${id}`);
  }

  @Get('switches/:id/cabinet.pdf')
  async cabinet(@Res() res: Response, @Param('id', ParseIntPipe) id: number) {
    const report = await this.svc.cabinetReport(id);
    const buffer = await toCabinetPdf(report);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="schrankdokumentation-switch-' + id + '.pdf"');
    res.send(buffer);
  }

  @Get('connections')
  async connections(
    @Res() res: Response,
    @Query('format') format?: string,
    @Query('siteId', new ParseIntPipe({ optional: true })) siteId?: number,
    @Query('floorId', new ParseIntPipe({ optional: true })) floorId?: number,
  ) {
    const f = this.parseFormat(format);
    const report = await this.svc.connectionsReport({ siteId, floorId });
    const baseName = floorId ? `patchplan-etage-${floorId}` : siteId ? `patchplan-standort-${siteId}` : 'patchplan';
    await this.send(res, report, f, baseName);
  }
}

@Module({
  controllers: [ExportController],
  providers: [ExportService],
  exports: [ExportService],
})
export class ExportModule {}
