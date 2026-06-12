import { Controller, Get, Injectable, Module, Param, ParseIntPipe, Query, Res } from '@nestjs/common';
import { PortStatus, PortMode } from '@prisma/client';
import { Response } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { TenantContext } from '../common/tenant/tenant-context.service';
import {
  contentType, ExportFormat, ExportReport, render,
} from './export.formatters';

const statusLabel: Record<PortStatus, string> = {
  ACTIVE: 'Aktiv', FREE: 'Frei', RESERVED: 'Reserviert', ERROR: 'Fehler', UPLINK: 'Uplink',
};
const modeLabel: Record<PortMode, string> = { ACCESS: 'Access', TRUNK: 'Trunk' };

const portInclude = {
  switch: { select: { hostname: true } },
  vlan: true,
  device: true,
  patchPanelPort: {
    include: {
      patchPanel: { select: { name: true } },
      outlet: { include: { devices: true, room: { select: { name: true } } } },
    },
  },
};

@Injectable()
class ExportService {
  constructor(private prisma: PrismaService, private tenant: TenantContext) {}

  private vlanText(p: { vlan: { vlanId: number; name: string } | null }) {
    return p.vlan ? `${p.vlan.vlanId} ${p.vlan.name}` : '';
  }

  /** Endgeraet am Port: direkt angeschlossen oder ueber die Dose. */
  private deviceText(p: {
    device: { name: string } | null;
    patchPanelPort: { outlet: { devices: { name: string }[] } | null } | null;
  }) {
    return p.device?.name ?? p.patchPanelPort?.outlet?.devices?.[0]?.name ?? '';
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
        patch: p.patchPanelPort ? `${p.patchPanelPort.patchPanel.name}:${p.patchPanelPort.number}` : '',
        outlet: p.patchPanelPort?.outlet?.label ?? '',
        device: this.deviceText(p),
      })),
    };
  }

  /** Patchplan: nur Ports mit dokumentierter Verbindung (Patchfeld oder Gerät). */
  async connectionsReport(): Promise<ExportReport> {
    const tenantId = this.tenant.requireTenantId();
    const ports = await this.prisma.port.findMany({
      where: { switch: { tenantId } },
      orderBy: [{ switchId: 'asc' }, { id: 'asc' }],
      include: portInclude,
    });
    const connected = ports.filter((p) => p.patchPanelPort || p.device);

    return {
      title: 'Patchplan / Verbindungen',
      columns: [
        { header: 'Switch', key: 'switch', width: 18 },
        { header: 'Port', key: 'port', width: 12 },
        { header: 'Status', key: 'status', width: 10 },
        { header: 'VLAN', key: 'vlan', width: 16 },
        { header: 'Patchfeld', key: 'patch', width: 16 },
        { header: 'Dose', key: 'outlet', width: 14 },
        { header: 'Raum', key: 'room', width: 14 },
        { header: 'Endgerät', key: 'device', width: 18 },
        { header: 'IP', key: 'ip', width: 14 },
      ],
      rows: connected.map((p) => {
        const dev = p.device ?? p.patchPanelPort?.outlet?.devices?.[0] ?? null;
        return {
          switch: p.switch.hostname,
          port: p.name,
          status: statusLabel[p.status],
          vlan: this.vlanText(p),
          patch: p.patchPanelPort ? `${p.patchPanelPort.patchPanel.name}:${p.patchPanelPort.number}` : '',
          outlet: p.patchPanelPort?.outlet?.label ?? '',
          room: p.patchPanelPort?.outlet?.room?.name ?? '',
          device: dev?.name ?? '',
          ip: (dev as { ipAddress?: string | null } | null)?.ipAddress ?? '',
        };
      }),
    };
  }
}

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
  async ports(@Res() res: Response, @Query('format') format?: string, @Query('switchId') switchId?: string) {
    const f = this.parseFormat(format);
    const report = await this.svc.portsReport(switchId ? Number(switchId) : undefined);
    await this.send(res, report, f, switchId ? `portliste-switch-${switchId}` : 'portliste');
  }

  @Get('switches/:id/ports')
  async switchPorts(@Res() res: Response, @Param('id', ParseIntPipe) id: number, @Query('format') format?: string) {
    const f = this.parseFormat(format);
    const report = await this.svc.portsReport(id);
    await this.send(res, report, f, `portliste-switch-${id}`);
  }

  @Get('connections')
  async connections(@Res() res: Response, @Query('format') format?: string) {
    const f = this.parseFormat(format);
    const report = await this.svc.connectionsReport();
    await this.send(res, report, f, 'patchplan');
  }
}

@Module({
  controllers: [ExportController],
  providers: [ExportService],
})
export class ExportModule {}
