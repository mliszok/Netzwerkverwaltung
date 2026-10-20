import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { IsInt, IsOptional, IsString, MaxLength } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { Roles } from '../common/decorators/roles.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { intToIp, ipInCidr, ipToInt, parseCidr } from '../common/ip/ipv4';
import { IsIpv4OrEmpty, IsMacOrEmpty } from '../common/validators/network.validator';
import { AuditObject } from '../common/decorators/audit-object.decorator';

const NAME_MAX = 100;
const TEXT_MAX = 200;
const DESC_MAX = 1000;

class CreateSubnetDto {
  @IsString() @MaxLength(NAME_MAX) name!: string;
  @IsString() @MaxLength(TEXT_MAX) cidr!: string;
  @IsOptional() @IsString() @MaxLength(TEXT_MAX) @IsIpv4OrEmpty() gateway?: string;
  @IsOptional() @IsString() @MaxLength(DESC_MAX) description?: string | null;
  @IsOptional() @IsInt() vlanId?: number | null;
}
class UpdateSubnetDto {
  @IsOptional() @IsString() @MaxLength(NAME_MAX) name?: string;
  @IsOptional() @IsString() @MaxLength(TEXT_MAX) cidr?: string;
  @IsOptional() @IsString() @MaxLength(TEXT_MAX) @IsIpv4OrEmpty() gateway?: string;
  @IsOptional() @IsString() @MaxLength(DESC_MAX) description?: string | null;
  @IsOptional() @IsInt() vlanId?: number | null;
}

// Eine im Netz belegte bzw. reservierte Adresse mit ihrem „Besitzer".
interface UsedAddress {
  ip: string;
  kind: 'switch' | 'device' | 'rackdevice' | 'reservation';
  id: number;
  label: string;
}

@Injectable()
export class IpamService {
  constructor(
    private prisma: PrismaService,
    private tenant: TenantContext,
  ) {}

  private get tid() {
    return this.tenant.requireTenantId();
  }

  /**
   * Alle bekannten IPv4-Adressen des Mandanten: Switch-Management-IP, Geräte-IP
   * sowie fest vorgemerkte IP-Reservierungen. Reservierungen fließen so in die
   * Belegungs- und Konfliktanzeige ein (z.B. reservierte IP kollidiert mit Gerät).
   */
  private async addresses(tenantId: number): Promise<UsedAddress[]> {
    const [switches, devices, reservations, rackDevices] = await Promise.all([
      this.prisma.switch.findMany({
        where: { tenantId, NOT: { managementIp: null } },
        select: { id: true, hostname: true, managementIp: true },
      }),
      this.prisma.device.findMany({
        where: { tenantId, NOT: { ipAddress: null } },
        select: { id: true, name: true, ipAddress: true },
      }),
      this.prisma.ipReservation.findMany({
        where: { tenantId },
        select: { id: true, ipAddress: true, hostname: true },
      }),
      this.prisma.rackDevice.findMany({where:{tenantId,managementIp:{not:null}},select:{id:true,name:true,managementIp:true}}),
    ]);
    const entries: UsedAddress[] = [];
    for (const d of rackDevices) if (d.managementIp && ipToInt(d.managementIp) != null)
      entries.push({ip:d.managementIp,kind:'rackdevice',id:d.id,label:d.name});
    for (const s of switches) {
      if (s.managementIp && ipToInt(s.managementIp) != null) {
        entries.push({ ip: s.managementIp, kind: 'switch', id: s.id, label: s.hostname });
      }
    }
    for (const d of devices) {
      if (d.ipAddress && ipToInt(d.ipAddress) != null) {
        entries.push({ ip: d.ipAddress, kind: 'device', id: d.id, label: d.name });
      }
    }
    for (const r of reservations) {
      if (ipToInt(r.ipAddress) != null) {
        entries.push({ ip: r.ipAddress, kind: 'reservation', id: r.id, label: r.hostname || 'Reservierung' });
      }
    }
    return entries;
  }

  /**
   * Prüft ein CIDR und normalisiert es auf die Netzadresse
   * („192.168.10.5/24" -> „192.168.10.0/24"), damit dasselbe Netz nicht in
   * unterschiedlichen Schreibweisen doppelt angelegt werden kann.
   */
  private canonicalCidr(cidr: string): string {
    const parsed = parseCidr(cidr);
    if (!parsed) {
      throw new BadRequestException(`Ungültiges IPv4-CIDR: „${cidr}" (erwartet z.B. 192.168.10.0/24).`);
    }
    return `${intToIp(parsed.network)}/${parsed.prefix}`;
  }

  /**
   * Dublettenprüfung je Mandant (Analyse 1.2). Vergleicht über die normalisierte
   * Form, damit auch Altbestand in abweichender Schreibweise erkannt wird.
   */
  private async assertUniqueCidr(cidr: string, tenantId: number, exceptId?: number) {
    const others = await this.prisma.subnet.findMany({
      where: { tenantId, ...(exceptId ? { id: { not: exceptId } } : {}) },
      select: { id: true, name: true, cidr: true },
    });
    const dupe = others.find((s) => {
      const p = parseCidr(s.cidr);
      return p ? `${intToIp(p.network)}/${p.prefix}` === cidr : s.cidr.trim() === cidr;
    });
    if (dupe) throw new ConflictException(`Das Subnetz ${cidr} existiert bereits („${dupe.name}").`);
  }

  private async assertVlan(vlanId: number | null | undefined) {
    if (vlanId == null) return;
    const vlan = await this.prisma.vlan.findFirst({ where: { id: vlanId, tenantId: this.tid } });
    if (!vlan) throw new NotFoundException('VLAN nicht gefunden');
  }

  async findAll() {
    const tenantId = this.tid;
    const [subnets, entries] = await Promise.all([
      this.prisma.subnet.findMany({ where: { tenantId }, orderBy: { cidr: 'asc' }, include: { vlan: true } }),
      this.addresses(tenantId),
    ]);
    return subnets.map((s) => {
      const parsed = parseCidr(s.cidr);
      const usedCount = parsed ? new Set(entries.filter((e) => ipInCidr(e.ip, parsed)).map((e) => e.ip)).size : 0;
      return {
        ...s,
        valid: parsed != null,
        usableHosts: parsed?.usableHosts ?? 0,
        usedCount,
        freeCount: parsed ? Math.max(parsed.usableHosts - usedCount, 0) : 0,
      };
    });
  }

  async findOne(id: number) {
    const tenantId = this.tid;
    const subnet = await this.prisma.subnet.findFirst({ where: { id, tenantId }, include: { vlan: true } });
    if (!subnet) throw new NotFoundException('Subnetz nicht gefunden');

    const parsed = parseCidr(subnet.cidr);
    const entries = await this.addresses(tenantId);
    const inSubnet = parsed ? entries.filter((e) => ipInCidr(e.ip, parsed)) : [];
    inSubnet.sort((a, b) => ipToInt(a.ip)! - ipToInt(b.ip)! || a.label.localeCompare(b.label));

    // Adressen nach IP gruppieren, um Doppelvergaben (Konflikte) zu erkennen.
    const byIp = new Map<string, UsedAddress[]>();
    for (const e of inSubnet) {
      const list = byIp.get(e.ip) ?? [];
      list.push(e);
      byIp.set(e.ip, list);
    }
    const conflicts = [...byIp.entries()]
      .filter(([, owners]) => owners.length > 1)
      .map(([ip, owners]) => ({ ip, owners }));

    return {
      ...subnet,
      valid: parsed != null,
      usableHosts: parsed?.usableHosts ?? 0,
      usedCount: byIp.size,
      freeCount: parsed ? Math.max(parsed.usableHosts - byIp.size, 0) : 0,
      used: inSubnet,
      conflicts,
    };
  }

  /**
   * Ordnet eine IP dem passenden Subnetz zu (bei verschachtelten Netzen das
   * spezifischste) und liefert alle bestehenden Belegungen dieser Adresse.
   * `exclude` blendet das gerade bearbeitete Objekt aus (Formular-Livecheck).
   */
  async lookup(ip: string, exclude?: { deviceId?: number; switchId?: number }) {
    const tenantId = this.tid;
    const value = ipToInt(ip);
    if (value == null) throw new BadRequestException(`Ungültige IPv4-Adresse: „${ip}".`);
    const [subnets, entries] = await Promise.all([
      this.prisma.subnet.findMany({
        where: { tenantId },
        select: { id: true, name: true, cidr: true, vlanId: true },
      }),
      this.addresses(tenantId),
    ]);
    let best: { subnet: (typeof subnets)[number]; prefix: number } | null = null;
    for (const s of subnets) {
      const p = parseCidr(s.cidr);
      if (p && value >= p.network && value <= p.broadcast && (!best || p.prefix > best.prefix)) {
        best = { subnet: s, prefix: p.prefix };
      }
    }
    const conflicts = entries
      .filter((e) => ipToInt(e.ip) === value)
      .filter((e) => !(e.kind === 'device' && e.id === exclude?.deviceId))
      .filter((e) => !(e.kind === 'switch' && e.id === exclude?.switchId))
      .map((e) => ({ kind: e.kind, id: e.id, name: e.label }));
    return { subnet: best?.subnet ?? null, conflicts };
  }

  /**
   * Nächste freie Adresse eines Subnetzes: Netz-, Broadcast- und Gateway-Adresse
   * sowie alle Belegungen (Geräte, Switches, Reservierungen) werden übersprungen.
   * `after` startet die Suche hinter der angegebenen Adresse (muss im Netz liegen).
   */
  async nextFree(id: number, after?: string) {
    const tenantId = this.tid;
    const subnet = await this.prisma.subnet.findFirst({
      where: { id, tenantId },
      select: { id: true, cidr: true, gateway: true },
    });
    if (!subnet) throw new NotFoundException('Subnetz nicht gefunden');
    const parsed = parseCidr(subnet.cidr);
    if (!parsed) throw new BadRequestException(`Das Subnetz hat ein ungültiges CIDR („${subnet.cidr}").`);

    // /31 und /32: alle Adressen nutzbar (kein Netz/Broadcast).
    let start = parsed.prefix >= 31 ? parsed.network : parsed.network + 1;
    const end = parsed.prefix >= 31 ? parsed.broadcast : parsed.broadcast - 1;
    if (after != null && after.trim() !== '') {
      const a = ipToInt(after);
      if (a == null) throw new BadRequestException(`Ungültige IPv4-Adresse: „${after}".`);
      if (a < parsed.network || a > parsed.broadcast) {
        throw new BadRequestException(`${after.trim()} liegt nicht im Subnetz ${subnet.cidr}.`);
      }
      start = Math.max(start, a + 1);
    }

    const used = new Set<number>();
    for (const e of await this.addresses(tenantId)) {
      const v = ipToInt(e.ip);
      if (v != null) used.add(v);
    }
    if (subnet.gateway) {
      const g = ipToInt(subnet.gateway);
      if (g != null) used.add(g);
    }
    for (let v = start; v <= end; v++) {
      if (!used.has(v)) return { ip: intToIp(v) };
    }
    return { ip: null as string | null };
  }

  async create(dto: CreateSubnetDto) {
    const tenantId = this.tid;
    const cidr = this.canonicalCidr(dto.cidr);
    await this.assertUniqueCidr(cidr, tenantId);
    await this.assertVlan(dto.vlanId);
    return this.prisma.subnet.create({ data: { ...dto, cidr, tenantId } });
  }

  async update(id: number, dto: UpdateSubnetDto) {
    const tenantId = this.tid;
    const existing = await this.prisma.subnet.findFirst({ where: { id, tenantId } });
    if (!existing) throw new NotFoundException('Subnetz nicht gefunden');
    let cidr: string | undefined;
    if (dto.cidr !== undefined) {
      cidr = this.canonicalCidr(dto.cidr);
      await this.assertUniqueCidr(cidr, tenantId, id);
    }
    if (dto.vlanId !== undefined) await this.assertVlan(dto.vlanId);
    return this.prisma.subnet.update({ where: { id }, data: { ...dto, cidr } });
  }

  async remove(id: number) {
    const existing = await this.prisma.subnet.findFirst({ where: { id, tenantId: this.tid } });
    if (!existing) throw new NotFoundException('Subnetz nicht gefunden');
    return this.prisma.subnet.delete({ where: { id } });
  }
}

// Audit-Objekttyp festgeschrieben (= bisher aus dem Klassennamen abgeleitet) – nicht umbenennen.
@AuditObject('Ipam')
@Controller('subnets')
class IpamController {
  constructor(private readonly svc: IpamService) {}

  @Get() findAll() {
    return this.svc.findAll();
  }
  @Get(':id') findOne(@Param('id', ParseIntPipe) id: number) {
    return this.svc.findOne(id);
  }
  @Get(':id/next-free') nextFree(@Param('id', ParseIntPipe) id: number, @Query('after') after?: string) {
    return this.svc.nextFree(id, after);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post() create(@Body() dto: CreateSubnetDto) {
    return this.svc.create(dto);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id') update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateSubnetDto,
  ) {
    return this.svc.update(id, dto);
  }
  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.remove(id);
  }
}

/** Adressbezogene Abfragen (Subnetz-Zuordnung + Konflikte einer einzelnen IP). */
// Audit-Objekttyp festgeschrieben (= bisher aus dem Klassennamen abgeleitet) – nicht umbenennen.
@AuditObject('IpamLookup')
@Controller('ipam')
class IpamLookupController {
  constructor(private readonly svc: IpamService) {}

  @Get('lookup') lookup(
    @Query('ip') ip?: string,
    @Query('excludeDeviceId', new ParseIntPipe({ optional: true })) excludeDeviceId?: number,
    @Query('excludeSwitchId', new ParseIntPipe({ optional: true })) excludeSwitchId?: number,
  ) {
    if (!ip || !ip.trim()) throw new BadRequestException('Parameter „ip" fehlt.');
    return this.svc.lookup(ip.trim(), { deviceId: excludeDeviceId, switchId: excludeSwitchId });
  }
}

// ---------------------------------------------------------------------------
// IP-Reservierungen: fest vorgemerkte Adressen (z.B. für geplante Geräte).
// ---------------------------------------------------------------------------

class CreateReservationDto {
  @IsOptional() @IsString() @IsMacOrEmpty() macAddress?: string | null;
  @IsString() @MaxLength(TEXT_MAX) ipAddress!: string;
  @IsOptional() @IsString() @MaxLength(NAME_MAX) hostname?: string | null;
  @IsOptional() @IsString() @MaxLength(DESC_MAX) description?: string | null;
}
class UpdateReservationDto {
  @IsOptional() @IsString() @IsMacOrEmpty() macAddress?: string | null;
  @IsOptional() @IsString() @MaxLength(TEXT_MAX) ipAddress?: string;
  @IsOptional() @IsString() @MaxLength(NAME_MAX) hostname?: string | null;
  @IsOptional() @IsString() @MaxLength(DESC_MAX) description?: string | null;
}

@Injectable()
export class IpReservationsService {
  constructor(
    private prisma: PrismaService,
    private tenant: TenantContext,
  ) {}

  private get tid() {
    return this.tenant.requireTenantId();
  }

  private validateIp(ip: string) {
    if (ipToInt(ip) == null) {
      throw new BadRequestException(`Ungültige IPv4-Adresse: „${ip}".`);
    }
  }

  // Doppelte Reservierung derselben Adresse pro Mandant abfangen (unique-Index),
  // um eine sprechende Fehlermeldung (409) statt eines generischen Fehlers zu liefern.
  private async assertUniqueIp(ip: string, tenantId: number, exceptId?: number) {
    const existing = await this.prisma.ipReservation.findFirst({
      where: { tenantId, ipAddress: ip, NOT: exceptId ? { id: exceptId } : undefined },
    });
    if (existing) throw new ConflictException(`Für ${ip} existiert bereits eine Reservierung.`);
  }

  /** Reservierungen des Mandanten inkl. Hinweis, ob die IP bereits belegt ist (Konflikt). */
  async findAll() {
    const tenantId = this.tid;
    const [reservations, switches, devices, rackDevices] = await Promise.all([
      this.prisma.ipReservation.findMany({ where: { tenantId }, orderBy: { ipAddress: 'asc' } }),
      this.prisma.switch.findMany({
        where: { tenantId, NOT: { managementIp: null } },
        select: { id: true, hostname: true, managementIp: true },
      }),
      this.prisma.device.findMany({
        where: { tenantId, NOT: { ipAddress: null } },
        select: { id: true, name: true, ipAddress: true },
      }),
      this.prisma.rackDevice.findMany({where:{tenantId,managementIp:{not:null}},select:{id:true,name:true,managementIp:true}}),
    ]);
    // Belegte IP -> Bezeichnung des Besitzers (Switch/Gerät), für Konflikthinweis.
    const owners = new Map<string, string>();
    for (const d of rackDevices) if (d.managementIp) owners.set(d.managementIp, d.name);
    for (const s of switches) if (s.managementIp) owners.set(s.managementIp, s.hostname);
    for (const d of devices) if (d.ipAddress) owners.set(d.ipAddress, d.name);
    return reservations.map((r) => ({
      ...r,
      conflictWith: owners.get(r.ipAddress) ?? null,
    }));
  }

  async create(dto: CreateReservationDto) {
    const tenantId = this.tid;
    const ip = dto.ipAddress.trim();
    this.validateIp(ip);
    await this.assertUniqueIp(ip, tenantId);
    return this.prisma.ipReservation.create({
      data: { ipAddress: ip, hostname: dto.hostname, macAddress: dto.macAddress?.replace(/-/g, ':').toLowerCase() || null, description: dto.description, tenantId },
    });
  }

  async update(id: number, dto: UpdateReservationDto) {
    const tenantId = this.tid;
    const existing = await this.prisma.ipReservation.findFirst({ where: { id, tenantId } });
    if (!existing) throw new NotFoundException('Reservierung nicht gefunden');
    const ip = dto.ipAddress?.trim();
    if (ip !== undefined) {
      this.validateIp(ip);
      await this.assertUniqueIp(ip, tenantId, id);
    }
    return this.prisma.ipReservation.update({
      where: { id },
      data: { ipAddress: ip, hostname: dto.hostname, macAddress: dto.macAddress === undefined ? undefined : dto.macAddress?.replace(/-/g, ':').toLowerCase() || null, description: dto.description },
    });
  }

  async remove(id: number) {
    const existing = await this.prisma.ipReservation.findFirst({ where: { id, tenantId: this.tid } });
    if (!existing) throw new NotFoundException('Reservierung nicht gefunden');
    return this.prisma.ipReservation.delete({ where: { id } });
  }
}

// Audit-Objekttyp festgeschrieben (= bisher aus dem Klassennamen abgeleitet) – nicht umbenennen.
@AuditObject('IpReservations')
@Controller('ip-reservations')
class IpReservationsController {
  constructor(private readonly svc: IpReservationsService) {}

  @Get() findAll() {
    return this.svc.findAll();
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post() create(@Body() dto: CreateReservationDto) {
    return this.svc.create(dto);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id') update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateReservationDto,
  ) {
    return this.svc.update(id, dto);
  }
  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.remove(id);
  }
}

@Module({
  controllers: [IpamController, IpamLookupController, IpReservationsController],
  providers: [IpamService, IpReservationsService],
  exports: [IpamService, IpReservationsService],
})
export class IpamModule {}
