import {
  BadRequestException,
  Body,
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
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { IsInt, IsOptional, IsString } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { Roles } from '../common/decorators/roles.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { ipInCidr, ipToInt, parseCidr } from '../common/ip/ipv4';
import { IsIpv4OrEmpty } from '../common/validators/network.validator';

class CreateSubnetDto {
  @IsString() name: string;
  @IsString() cidr: string;
  @IsOptional() @IsString() @IsIpv4OrEmpty() gateway?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsInt() vlanId?: number | null;
}
class UpdateSubnetDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() cidr?: string;
  @IsOptional() @IsString() @IsIpv4OrEmpty() gateway?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsInt() vlanId?: number | null;
}

// Eine im Netz belegte bzw. reservierte Adresse mit ihrem „Besitzer".
interface UsedAddress {
  ip: string;
  kind: 'switch' | 'device' | 'reservation';
  id: number;
  label: string;
}

@Injectable()
class IpamService {
  constructor(private prisma: PrismaService, private tenant: TenantContext) {}

  private get tid() {
    return this.tenant.requireTenantId();
  }

  /**
   * Alle bekannten IPv4-Adressen des Mandanten: Switch-Management-IP, Geräte-IP
   * sowie fest vorgemerkte IP-Reservierungen. Reservierungen fließen so in die
   * Belegungs- und Konfliktanzeige ein (z.B. reservierte IP kollidiert mit Gerät).
   */
  private async addresses(tenantId: number): Promise<UsedAddress[]> {
    const [switches, devices, reservations] = await Promise.all([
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
    ]);
    const entries: UsedAddress[] = [];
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

  private validateCidr(cidr: string) {
    if (!parseCidr(cidr)) {
      throw new BadRequestException(`Ungültiges IPv4-CIDR: „${cidr}" (erwartet z.B. 192.168.10.0/24).`);
    }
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
      const usedCount = parsed
        ? new Set(entries.filter((e) => ipInCidr(e.ip, parsed)).map((e) => e.ip)).size
        : 0;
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
    inSubnet.sort((a, b) => (ipToInt(a.ip)! - ipToInt(b.ip)!) || a.label.localeCompare(b.label));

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

  async create(dto: CreateSubnetDto) {
    this.validateCidr(dto.cidr);
    await this.assertVlan(dto.vlanId);
    return this.prisma.subnet.create({ data: { ...dto, tenantId: this.tid } });
  }

  async update(id: number, dto: UpdateSubnetDto) {
    const existing = await this.prisma.subnet.findFirst({ where: { id, tenantId: this.tid } });
    if (!existing) throw new NotFoundException('Subnetz nicht gefunden');
    if (dto.cidr !== undefined) this.validateCidr(dto.cidr);
    if (dto.vlanId !== undefined) await this.assertVlan(dto.vlanId);
    return this.prisma.subnet.update({ where: { id }, data: dto });
  }

  async remove(id: number) {
    const existing = await this.prisma.subnet.findFirst({ where: { id, tenantId: this.tid } });
    if (!existing) throw new NotFoundException('Subnetz nicht gefunden');
    return this.prisma.subnet.delete({ where: { id } });
  }
}

@Controller('subnets')
class IpamController {
  constructor(private readonly svc: IpamService) {}

  @Get() findAll() { return this.svc.findAll(); }
  @Get(':id') findOne(@Param('id', ParseIntPipe) id: number) { return this.svc.findOne(id); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post() create(@Body() dto: CreateSubnetDto) { return this.svc.create(dto); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id') update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateSubnetDto) { return this.svc.update(id, dto); }
  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) { return this.svc.remove(id); }
}

// ---------------------------------------------------------------------------
// IP-Reservierungen: fest vorgemerkte Adressen (z.B. für geplante Geräte).
// ---------------------------------------------------------------------------

class CreateReservationDto {
  @IsString() ipAddress: string;
  @IsOptional() @IsString() hostname?: string;
  @IsOptional() @IsString() description?: string;
}
class UpdateReservationDto {
  @IsOptional() @IsString() ipAddress?: string;
  @IsOptional() @IsString() hostname?: string;
  @IsOptional() @IsString() description?: string;
}

@Injectable()
class IpReservationsService {
  constructor(private prisma: PrismaService, private tenant: TenantContext) {}

  private get tid() {
    return this.tenant.requireTenantId();
  }

  private validateIp(ip: string) {
    if (ipToInt(ip) == null) {
      throw new BadRequestException(`Ungültige IPv4-Adresse: „${ip}".`);
    }
  }

  // Doppelte Reservierung derselben Adresse pro Mandant abfangen (unique-Index),
  // um eine sprechende Fehlermeldung statt eines 500ers zu liefern.
  private async assertUniqueIp(ip: string, tenantId: number, exceptId?: number) {
    const existing = await this.prisma.ipReservation.findFirst({
      where: { tenantId, ipAddress: ip, NOT: exceptId ? { id: exceptId } : undefined },
    });
    if (existing) throw new BadRequestException(`Für ${ip} existiert bereits eine Reservierung.`);
  }

  /** Reservierungen des Mandanten inkl. Hinweis, ob die IP bereits belegt ist (Konflikt). */
  async findAll() {
    const tenantId = this.tid;
    const [reservations, switches, devices] = await Promise.all([
      this.prisma.ipReservation.findMany({ where: { tenantId }, orderBy: { ipAddress: 'asc' } }),
      this.prisma.switch.findMany({
        where: { tenantId, NOT: { managementIp: null } },
        select: { id: true, hostname: true, managementIp: true },
      }),
      this.prisma.device.findMany({
        where: { tenantId, NOT: { ipAddress: null } },
        select: { id: true, name: true, ipAddress: true },
      }),
    ]);
    // Belegte IP -> Bezeichnung des Besitzers (Switch/Gerät), für Konflikthinweis.
    const owners = new Map<string, string>();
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
      data: { ipAddress: ip, hostname: dto.hostname, description: dto.description, tenantId },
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
      data: { ipAddress: ip, hostname: dto.hostname, description: dto.description },
    });
  }

  async remove(id: number) {
    const existing = await this.prisma.ipReservation.findFirst({ where: { id, tenantId: this.tid } });
    if (!existing) throw new NotFoundException('Reservierung nicht gefunden');
    return this.prisma.ipReservation.delete({ where: { id } });
  }
}

@Controller('ip-reservations')
class IpReservationsController {
  constructor(private readonly svc: IpReservationsService) {}

  @Get() findAll() { return this.svc.findAll(); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post() create(@Body() dto: CreateReservationDto) { return this.svc.create(dto); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id') update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateReservationDto) { return this.svc.update(id, dto); }
  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) { return this.svc.remove(id); }
}

@Module({
  controllers: [IpamController, IpReservationsController],
  providers: [IpamService, IpReservationsService],
})
export class IpamModule {}
