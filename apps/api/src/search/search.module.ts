import { BadRequestException, Controller, Get, Injectable, Module, NotFoundException, Query } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, Role } from '@prisma/client';
import { CurrentUser, JwtUser } from '../common/decorators/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { roomChainInclude } from '../locations/location-chain.include';
import { looksLikeMac, macPrefilterVariants, normalizeMac } from './mac-match';
import { AuditObject } from '../common/decorators/audit-object.decorator';

export type SearchResultType =
  | 'equipment'
  | 'switch'
  | 'port'
  | 'vlan'
  | 'room'
  | 'outlet'
  | 'patchpanel'
  | 'device'
  | 'rack'
  | 'subnet'
  | 'reservation'
  | 'rackdevice'
  | 'building'
  | 'floor';

export interface SearchResult {
  type: SearchResultType;
  id: number;
  parentId?: number;
  title: string;
  subtitle: string;
  /** Ziel in der Oberfläche (z.B. `/racks/12`), damit neue Typen ohne Frontend-Mapping verlinkbar sind. */
  path: string;
}

/** Treffer je Typ. */
const TAKE = 10;
/** Suchbegriff: mindestens 2, höchstens 100 Zeichen (Rest wird abgeschnitten). */
const MIN_Q = 2;
const MAX_Q = 100;

/**
 * Obergrenze der MAC-Kandidatenzeilen (Ports bzw. Geräte), die für den normalisierten
 * Vergleich in JS geladen werden. Schützt vor unbegrenzten Abfragen bei großen Beständen.
 */
const MAC_CANDIDATES_MAX = 2000;

@Injectable()
export class SearchService {
  constructor(
    private prisma: PrismaService,
    private tenant: TenantContext,
  ) {}

  /**
   * Globale Suche über Switch, Port, VLAN, Standort-Hierarchie, Datendose,
   * Patchfeld, Rack, Rack-Gerät, Gerät, Subnetz und IP-Reservierung – jeweils
   * beschränkt auf den Mandanten. IP-, MAC- und Seriennummern-Suche inklusive.
   */
  async search(q: string): Promise<SearchResult[]> {
    const term = q.trim().slice(0, MAX_Q);
    if (term.length < MIN_Q) return [];
    const tenantId = this.tenant.requireTenantId();
    const like = { contains: term, mode: 'insensitive' as const };
    const macTerm = looksLikeMac(term) ? normalizeMac(term) : null;
    const numeric = Number.isInteger(Number(term)) ? Number(term) : null;

    const [
      switches,
      ports,
      vlans,
      rooms,
      outlets,
      panels,
      devices,
      racks,
      subnets,
      reservations,
      rackDevices,
      buildings,
      floors,
      macPorts,
      macDevices,
    ] = await Promise.all([
      this.prisma.switch.findMany({
        where: { tenantId, OR: [{ hostname: like }, { managementIp: like }, { serialNumber: like }, { model: like }] },
        select: { id: true, hostname: true, vendor: true, model: true, managementIp: true },
        take: TAKE,
      }),
      this.prisma.port.findMany({
        where: { switch: { tenantId }, OR: [{ name: like }, { description: like }, { macAddresses: { has: term } }] },
        select: { id: true, name: true, description: true, switch: { select: { id: true, hostname: true } } },
        take: TAKE,
      }),
      this.prisma.vlan.findMany({
        where: {
          tenantId,
          OR: [{ name: like }, { description: like }, ...(numeric != null ? [{ vlanId: numeric }] : [])],
        },
        take: TAKE,
      }),
      this.prisma.room.findMany({
        where: { tenantId, OR: [{ name: like }, { description: like }] },
        include: roomChainInclude,
        take: TAKE,
      }),
      this.prisma.outlet.findMany({
        where: { tenantId, OR: [{ label: like }, { description: like }] },
        include: {
          room: { select: { name: true } },
          // Kettenende für den Untertitel: Dose -> Patchfeld-Port -> Switch-Port.
          patchPanelPort: {
            select: { switchPort: { select: { name: true, switch: { select: { hostname: true } } } } },
          },
        },
        take: TAKE,
      }),
      this.prisma.patchPanel.findMany({
        where: { tenantId, name: like },
        select: { id: true, name: true, rack: { select: { name: true } } },
        take: TAKE,
      }),
      this.prisma.device.findMany({
        where: { tenantId, OR: [{ name: like }, { ipAddress: like }, { macAddress: like }, { serialNumber: like }] },
        select: { id: true, name: true, ipAddress: true, room: { select: { name: true } } },
        take: TAKE,
      }),
      this.prisma.rack.findMany({
        where: { tenantId, OR: [{ name: like }, { description: like }] },
        include: { room: { include: roomChainInclude } },
        take: TAKE,
      }),
      this.prisma.subnet.findMany({
        where: { tenantId, OR: [{ name: like }, { cidr: like }, { description: like }] },
        select: { id: true, name: true, cidr: true, vlan: { select: { vlanId: true, name: true } } },
        take: TAKE,
      }),
      this.prisma.ipReservation.findMany({
        where: { tenantId, OR: [{ ipAddress: like }, { hostname: like }, { description: like }] },
        select: { id: true, ipAddress: true, hostname: true, description: true },
        take: TAKE,
      }),
      this.prisma.rackDevice.findMany({
        where: { tenantId, OR: [{ name: like }, { managementIp: like }, { serialNumber: like }] },
        select: {
          id: true,
          name: true,
          managementIp: true,
          serialNumber: true,
          rackId: true,
          category: { select: { name: true } },
          rack: { select: { name: true } },
        },
        take: TAKE,
      }),
      this.prisma.building.findMany({
        where: { tenantId, name: like },
        select: { id: true, name: true, siteId: true, site: { select: { name: true } } },
        take: TAKE,
      }),
      this.prisma.floor.findMany({
        where: { tenantId, name: like },
        select: { id: true, name: true, buildingId: true, building: { select: { name: true, site: { select: { id: true, name: true } } } } },
        take: TAKE,
      }),
      // MAC-Suche: Port-MACs sind ein String[] in beliebiger Schreibweise; der
      // Vergleich erfolgt normalisiert in JS über schlanke Kandidatenzeilen. Auf
      // String[] bietet Prisma kein „contains" -> kein Vorfilter, nur die Obergrenze.
      macTerm
        ? this.prisma.port.findMany({
            where: { switch: { tenantId }, NOT: { macAddresses: { isEmpty: true } } },
            orderBy: { id: 'asc' },
            take: MAC_CANDIDATES_MAX,
            select: {
              id: true,
              name: true,
              description: true,
              macAddresses: true,
              switch: { select: { id: true, hostname: true } },
            },
          })
        : Promise.resolve([]),
      macTerm
        ? this.prisma.device.findMany({
            // Vorfilter in der DB (notwendige Bedingung, s. macPrefilterVariants), Rest in JS.
            where: {
              tenantId,
              OR: macPrefilterVariants(macTerm).map((v) => ({
                macAddress: { contains: v, mode: 'insensitive' as const },
              })),
            },
            orderBy: { id: 'asc' },
            take: MAC_CANDIDATES_MAX,
            select: { id: true, name: true, ipAddress: true, macAddress: true, room: { select: { name: true } } },
          })
        : Promise.resolve([]),
    ]);

    // Ergebnisse je Typ/ID nur einmal (z.B. Gerät per Name UND MAC getroffen).
    const results = new Map<string, SearchResult>();
    const add = (r: SearchResult) => {
      const key = `${r.type}-${r.id}`;
      if (!results.has(key)) results.set(key, r);
    };

    for (const s of switches) {
      add({
        type: 'switch',
        id: s.id,
        title: s.hostname,
        subtitle: `${s.vendor ?? ''} ${s.model ?? ''} ${s.managementIp ?? ''}`.trim(),
        path: `/switches/${s.id}`,
      });
    }
    for (const p of ports) {
      add({
        type: 'port',
        id: p.id,
        parentId: p.switch.id,
        title: `${p.switch.hostname} ${p.name}`,
        subtitle: p.description ?? 'Port',
        path: `/switches/${p.switch.id}?port=${p.id}`,
      });
    }
    if (macTerm) {
      let hits = 0;
      for (const p of macPorts) {
        if (hits >= TAKE) break;
        const mac = p.macAddresses.find((m) => normalizeMac(m).includes(macTerm));
        if (!mac) continue;
        hits++;
        add({
          type: 'port',
          id: p.id,
          parentId: p.switch.id,
          title: `${p.switch.hostname} ${p.name}`,
          subtitle: p.description ?? `MAC ${mac}`,
          path: `/switches/${p.switch.id}?port=${p.id}`,
        });
      }
    }
    for (const v of vlans) {
      add({
        type: 'vlan',
        id: v.id,
        title: `VLAN ${v.vlanId} - ${v.name}`,
        subtitle: v.description ?? '',
        path: `/vlans/${v.id}`,
      });
    }
    for (const r of rooms) {
      add({
        type: 'room',
        id: r.id,
        title: r.name,
        subtitle: `${r.floor.building.site.name} / ${r.floor.building.name} / ${r.floor.name}`,
        path: `/rooms/${r.id}`,
      });
    }
    for (const o of outlets) {
      const sp = o.patchPanelPort?.switchPort;
      const chainEnd = sp ? `${sp.switch.hostname} ${sp.name}` : null;
      add({
        type: 'outlet',
        id: o.id,
        title: o.label,
        subtitle: [o.room?.name, chainEnd].filter(Boolean).join(' · ') || o.description || 'Datendose',
        path: `/outlets/${o.id}`,
      });
    }
    for (const pp of panels) {
      add({
        type: 'patchpanel',
        id: pp.id,
        title: pp.name,
        subtitle: pp.rack ? `Patchfeld · ${pp.rack.name}` : 'Patchfeld',
        path: `/patchpanels/${pp.id}`,
      });
    }
    for (const d of devices) {
      add({
        type: 'device',
        id: d.id,
        title: d.name,
        subtitle: `${d.ipAddress ?? ''} ${d.room?.name ?? ''}`.trim(),
        path: `/devices/${d.id}`,
      });
    }
    if (macTerm) {
      let hits = 0;
      for (const d of macDevices) {
        if (hits >= TAKE) break;
        if (!d.macAddress || !normalizeMac(d.macAddress).includes(macTerm)) continue;
        hits++;
        add({
          type: 'device',
          id: d.id,
          title: d.name,
          subtitle: [d.macAddress, d.ipAddress, d.room?.name].filter(Boolean).join(' · '),
          path: `/devices/${d.id}`,
        });
      }
    }
    for (const r of racks) {
      const room = r.room;
      add({
        type: 'rack',
        id: r.id,
        title: r.name,
        subtitle: room
          ? `${room.floor.building.site.name} / ${room.floor.building.name} / ${room.floor.name} / ${room.name}`
          : 'Rack',
        path: `/racks/${r.id}`,
      });
    }
    for (const s of subnets) {
      add({
        type: 'subnet',
        id: s.id,
        title: s.name,
        subtitle: [s.cidr, s.vlan ? `VLAN ${s.vlan.vlanId} ${s.vlan.name}` : null].filter(Boolean).join(' · '),
        path: '/ipam?subnet=' + s.id,
      });
    }
    for (const r of reservations) {
      add({
        type: 'reservation',
        id: r.id,
        title: r.ipAddress,
        subtitle: [r.hostname, r.description].filter(Boolean).join(' · ') || 'IP-Reservierung',
        path: '/ipam?reservation=' + r.id,
      });
    }
    for (const rd of rackDevices) {
      add({
        type: 'rackdevice',
        id: rd.id,
        parentId: rd.rackId ?? undefined,
        title: rd.name,
        subtitle: [rd.category.name, rd.managementIp, rd.serialNumber ? `SN ${rd.serialNumber}` : null, rd.rack?.name]
          .filter(Boolean)
          .join(' · '),
        path: rd.rackId != null ? `/racks/${rd.rackId}?rackdevice=${rd.id}` : '/racks',
      });
    }
    for (const b of buildings) {
      add({ type: 'building', id: b.id, title: b.name, subtitle: b.site.name, path: `/sites?site=${b.siteId}&building=${b.id}` });
    }
    for (const f of floors) {
      add({
        type: 'floor',
        id: f.id,
        title: f.name,
        subtitle: `${f.building.site.name} / ${f.building.name}`,
        path: `/sites?site=${f.building.site.id}&building=${f.buildingId}&floor=${f.id}`,
      });
    }

    const equipmentIds = await this.prisma.$queryRaw<Array<{ id: number }>>(Prisma.sql`SELECT p.id FROM "EquipmentProfile" p JOIN "EquipmentTypeDefinition" t ON t.id = p."typeId" WHERE p."tenantId" = ${tenantId} AND (p.values::text ILIKE ${'%' + term + '%'} OR t.name ILIKE ${'%' + term + '%'}) LIMIT 10`);
    const equipment = await this.prisma.equipmentProfile.findMany({ where: { tenantId, id: { in: equipmentIds.map(e => e.id) } }, include: { type: true, switch: true, rackDevice: true, device: true } });
    for (const e of equipment) add({ type: 'equipment', id: e.id, title: e.switch?.displayName || e.switch?.hostname || e.rackDevice?.name || e.device?.name || e.type.name, subtitle: e.type.name, path: `/equipment/${e.id}` });
    return [...results.values()];
  }
}

// Audit-Objekttyp festgeschrieben (= bisher aus dem Klassennamen abgeleitet) – nicht umbenennen.
@AuditObject('Search')
@Controller('search')
class SearchController {
  constructor(private readonly svc: SearchService, private prisma: PrismaService, private config: ConfigService) {}
  @Get('label-base') labelBase() {
    const raw = this.config.get<string>('PUBLIC_LABEL_URL', '').trim();
    if (!raw) return { url: '' };
    try { const url = new URL(raw); if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error(); return { url: url.origin }; }
    catch { throw new BadRequestException('PUBLIC_LABEL_URL benötigt eine gültige HTTP(S)-Adresse ohne Zugangsdaten.'); }
  }
  @Get('resolve') async resolve(@Query('path') path: string, @CurrentUser() user: JwtUser) {
    const match = /^\/(switches|devices|outlets|racks|patchpanels|rooms|vlans)\/(\d+)(?:\?port=(\d+))?$/.exec(path ?? '');
    if (!match || !Number.isSafeInteger(Number(match[2]))) throw new BadRequestException('Ungültiger Objektlink.');
    const where = { id: Number(match[2]) }, select = { tenantId: true };
    const object = match[1] === 'switches' ? await this.prisma.switch.findUnique({ where, select }) : match[1] === 'devices' ? await this.prisma.device.findUnique({ where, select }) : match[1] === 'outlets' ? await this.prisma.outlet.findUnique({ where, select }) : match[1] === 'racks' ? await this.prisma.rack.findUnique({ where, select }) : match[1] === 'patchpanels' ? await this.prisma.patchPanel.findUnique({ where, select }) : match[1] === 'rooms' ? await this.prisma.room.findUnique({ where, select }) : await this.prisma.vlan.findUnique({ where, select });
    if (!object || user.role !== Role.ADMIN && !await this.prisma.userTenant.findUnique({ where: { userId_tenantId: { userId: user.id, tenantId: object.tenantId } } })) throw new NotFoundException('Objekt nicht gefunden oder kein Zugriff.');
    if (match[3]) {
      const port = match[1] === 'switches' ? await this.prisma.port.findFirst({ where: { id: Number(match[3]), switchId: Number(match[2]) } }) : match[1] === 'patchpanels' ? await this.prisma.patchPanelPort.findFirst({ where: { number: Number(match[3]), patchPanelId: Number(match[2]) } }) : null;
      if (!port) throw new NotFoundException('Port nicht gefunden.');
    }
    return { path, tenantId: object.tenantId };
  }

  @Get()
  search(@Query('q') q?: string) {
    return this.svc.search(q ?? '');
  }
}

@Module({
  controllers: [SearchController],
  providers: [SearchService],
  exports: [SearchService],
})
export class SearchModule {}
