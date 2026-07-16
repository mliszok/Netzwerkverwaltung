import { Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { TenantContext } from '../common/tenant/tenant-context.service';

export interface SearchResult {
  type: 'switch' | 'port' | 'vlan' | 'room' | 'outlet' | 'patchpanel' | 'device';
  id: number;
  parentId?: number;
  title: string;
  subtitle: string;
}

@Injectable()
class SearchService {
  constructor(private prisma: PrismaService, private tenant: TenantContext) {}

  /**
   * Globale Suche über Switchname, Port, VLAN, Raum, Datendose, Patchfeld,
   * IP-Adresse, MAC-Adresse und Seriennummer – beschränkt auf den Mandanten.
   */
  async search(q: string): Promise<SearchResult[]> {
    const term = q.trim();
    if (!term) return [];
    const tenantId = this.tenant.requireTenantId();
    const like = { contains: term, mode: 'insensitive' as const };
    const results: SearchResult[] = [];

    const [switches, ports, vlans, rooms, outlets, panels, devices] = await Promise.all([
      this.prisma.switch.findMany({
        where: { tenantId, OR: [{ hostname: like }, { managementIp: like }, { serialNumber: like }, { model: like }] },
        take: 10,
      }),
      this.prisma.port.findMany({
        where: { switch: { tenantId }, OR: [{ name: like }, { description: like }, { macAddresses: { has: term } }] },
        include: { switch: { select: { id: true, hostname: true } } },
        take: 10,
      }),
      this.prisma.vlan.findMany({
        where: { tenantId, OR: [{ name: like }, { description: like }, ...(Number.isInteger(Number(term)) ? [{ vlanId: Number(term) }] : [])] },
        take: 10,
      }),
      this.prisma.room.findMany({
        where: { tenantId, OR: [{ name: like }, { description: like }] },
        include: { floor: { include: { building: { include: { site: true } } } } },
        take: 10,
      }),
      this.prisma.outlet.findMany({
        where: { tenantId, OR: [{ label: like }, { description: like }] },
        include: { room: true },
        take: 10,
      }),
      this.prisma.patchPanel.findMany({ where: { tenantId, name: like }, take: 10 }),
      this.prisma.device.findMany({
        where: { tenantId, OR: [{ name: like }, { ipAddress: like }, { macAddress: like }] },
        include: { room: true },
        take: 10,
      }),
    ]);

    for (const s of switches) results.push({ type: 'switch', id: s.id, title: s.hostname, subtitle: `${s.vendor ?? ''} ${s.model ?? ''} ${s.managementIp ?? ''}`.trim() });
    for (const p of ports) results.push({
      type: 'port', id: p.id, parentId: p.switch.id,
      title: `${p.switch.hostname} ${p.name}`, subtitle: p.description ?? 'Port',
    });
    for (const v of vlans) results.push({ type: 'vlan', id: v.id, title: `VLAN ${v.vlanId} - ${v.name}`, subtitle: v.description ?? '' });
    for (const r of rooms) results.push({ type: 'room', id: r.id, title: r.name, subtitle: `${r.floor.building.site.name} / ${r.floor.building.name} / ${r.floor.name}` });
    for (const o of outlets) results.push({ type: 'outlet', id: o.id, title: o.label, subtitle: o.room?.name ?? o.description ?? 'Datendose' });
    for (const pp of panels) results.push({ type: 'patchpanel', id: pp.id, title: pp.name, subtitle: 'Patchfeld' });
    for (const d of devices) results.push({ type: 'device', id: d.id, title: d.name, subtitle: `${d.ipAddress ?? ''} ${d.room?.name ?? ''}`.trim() });

    return results;
  }
}

@Controller('search')
class SearchController {
  constructor(private readonly svc: SearchService) {}

  @Get()
  search(@Query('q') q: string) {
    return this.svc.search(q ?? '');
  }
}

@Module({
  controllers: [SearchController],
  providers: [SearchService],
})
export class SearchModule {}
