import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Prisma, Role } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { anonymizedEmail, anonymizedName } from '../common/auth/anonymized-user';

// Ersatzinhalt für redigierte Audit-Payloads bei der Anonymisierung (DSGVO Art. 17).
const REDACTED: Prisma.InputJsonValue = { _redacted: 'anonymisiert (DSGVO Art. 17)' };

const publicSelect = {
  id: true,
  email: true,
  name: true,
  role: true,
  defaultTenantId: true,
  createdAt: true,
  updatedAt: true,
  tenants: { select: { tenant: { select: { id: true, name: true } } } },
};

type RawUser = {
  tenants: { tenant: { id: number; name: string } }[];
  [k: string]: unknown;
};

// Wandelt die UserTenant-Verknüpfung in eine flache tenants-Liste um.
function shape(u: RawUser) {
  return { ...u, tenants: u.tenants.map((t) => t.tenant) };
}

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService) {}

  async findAll() {
    const users = await this.prisma.user.findMany({ select: publicSelect, orderBy: { id: 'asc' } });
    return users.map(shape);
  }

  async findOne(id: number) {
    const user = await this.prisma.user.findUnique({ where: { id }, select: publicSelect });
    if (!user) throw new NotFoundException('Benutzer nicht gefunden');
    return shape(user);
  }

  /** Wirft, falls die E-Mail bereits einem anderen Benutzer gehört. */
  private async assertEmailFree(email: string, exceptId?: number) {
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing && existing.id !== exceptId) {
      throw new ConflictException('E-Mail bereits vergeben');
    }
  }

  async create(dto: { name: string; email: string; password: string; role?: Role; tenantIds?: number[] }) {
    await this.assertEmailFree(dto.email);
    const user = await this.prisma.user.create({
      data: {
        name: dto.name,
        email: dto.email,
        role: dto.role ?? Role.READER,
        passwordHash: await bcrypt.hash(dto.password, 10),
        tenants: dto.tenantIds?.length ? { create: dto.tenantIds.map((tenantId) => ({ tenantId })) } : undefined,
      },
      select: publicSelect,
    });
    return shape(user);
  }

  /**
   * Wirft 409, wenn nach der Aktion kein aktiver Administrator mehr uebrig
   * bliebe. Anonymisierte Konten sind bereits auf READER gesetzt und zaehlen
   * daher nicht mit.
   */
  private async assertNotLastAdmin(message: string) {
    const admins = await this.prisma.user.count({ where: { role: Role.ADMIN } });
    if (admins <= 1) throw new ConflictException(message);
  }

  /**
   * Admin- oder Selbst-Update. `actingUserId` = der ausfuehrende Benutzer: Die
   * eigene Administrator-Rolle darf nicht abgegeben werden (400), der letzte
   * Administrator nicht herabgestuft werden (409).
   */
  async update(
    id: number,
    dto: {
      name?: string;
      email?: string;
      role?: Role;
      password?: string;
      tenantIds?: number[];
      defaultTenantId?: number | null;
    },
    actingUserId?: number,
  ) {
    const cur = await this.prisma.user.findUnique({ where: { id }, select: { email: true, role: true } });
    if (!cur) throw new NotFoundException('Benutzer nicht gefunden');
    if (dto.email !== undefined) await this.assertEmailFree(dto.email, id);
    if (dto.role !== undefined && cur.role === Role.ADMIN && dto.role !== Role.ADMIN) {
      if (actingUserId === id) {
        throw new BadRequestException('Die eigene Administrator-Rolle kann nicht abgegeben werden.');
      }
      await this.assertNotLastAdmin('Der letzte Administrator kann nicht herabgestuft werden.');
    }
    const data: Record<string, unknown> = {};
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.email !== undefined) data.email = dto.email;
    if (dto.role !== undefined) data.role = dto.role;
    if (dto.password) data.passwordHash = await bcrypt.hash(dto.password, 10);
    if (dto.defaultTenantId !== undefined) data.defaultTenantId = dto.defaultTenantId;
    // Sicherheitskritische Aenderungen (Passwort/Rolle/E-Mail) machen bestehende
    // Sitzungen ungültig: Legacy-Hash löschen und Sitzungsrevision erhöhen ->
    // erzwingt einen neuen Login, auch mit schon ausgestellten Access-Tokens. Greift fuer Admin- wie Selbst-Update
    // (beide laufen ueber diese Methode).
    const securityChange =
      !!dto.password ||
      (dto.email !== undefined && dto.email !== cur.email) ||
      (dto.role !== undefined && dto.role !== cur.role);
    if (securityChange) { data.refreshToken = null; data.authVersion = { increment: 1 }; }
    // Mandanten-Zuordnung komplett ersetzen, wenn angegeben.
    if (dto.tenantIds !== undefined) {
      data.tenants = { deleteMany: {}, create: dto.tenantIds.map((tenantId) => ({ tenantId })) };
    }
    const user = await this.prisma.user.update({ where: { id }, data, select: publicSelect });
    return shape(user);
  }

  /** Stellt sicher, dass der Benutzer auf den gewünschten Standard-Mandanten zugreifen darf. */
  private async assertTenantAccess(userId: number, tenantId: number) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
    if (user?.role === Role.ADMIN) {
      const t = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
      if (!t) throw new BadRequestException('Mandant existiert nicht');
      return;
    }
    const member = await this.prisma.userTenant.findUnique({
      where: { userId_tenantId: { userId, tenantId } },
    });
    if (!member) throw new ForbiddenException('Kein Zugriff auf diesen Mandanten');
  }

  /** Selbst-Update: Name/E-Mail/Passwort und Standard-Mandant, aber keine Rolle. */
  async updateSelf(
    id: number,
    dto: { name?: string; email?: string; password?: string; defaultTenantId?: number | null },
  ) {
    if (dto.defaultTenantId != null) await this.assertTenantAccess(id, dto.defaultTenantId);
    return this.update(id, {
      name: dto.name,
      email: dto.email,
      password: dto.password,
      defaultTenantId: dto.defaultTenantId,
    });
  }

  /**
   * Loescht ein Konto. Das eigene Konto (400) und der letzte Administrator (409)
   * sind geschuetzt, sonst koennte sich eine Installation selbst aussperren.
   */
  async remove(id: number, actingUserId?: number) {
    const user = await this.prisma.user.findUnique({ where: { id }, select: { role: true } });
    if (!user) throw new NotFoundException('Benutzer nicht gefunden');
    if (actingUserId === id) {
      throw new BadRequestException('Das eigene Konto kann nicht gelöscht werden.');
    }
    if (user.role === Role.ADMIN) {
      await this.assertNotLastAdmin('Der letzte Administrator kann nicht gelöscht werden.');
    }
    await this.prisma.user.delete({ where: { id } });
    return { success: true };
  }

  /**
   * Auskunft nach Art. 15 DSGVO: bündelt alle zu einer Person gespeicherten
   * Stammdaten sowie die von ihr ausgelösten Aktivitäten (Audit als Akteur,
   * angelegte Patchpläne). Passwort-Hash und Session-Token bleiben bewusst außen
   * vor. Wird sowohl vom Admin (beliebige id) als auch als Selbstauskunft genutzt.
   */
  async personalDataExport(id: number) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        createdAt: true,
        updatedAt: true,
        lastLoginAt: true,
        defaultTenantId: true,
        tenants: { select: { tenant: { select: { id: true, name: true } } } },
      },
    });
    if (!user) throw new NotFoundException('Benutzer nicht gefunden');
    const [auditLogs, patchPlans, sessions, securityEvents] = await Promise.all([
      this.prisma.auditLog.findMany({
        where: { userId: id },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          tenantId: true,
          objectType: true,
          objectId: true,
          action: true,
          createdAt: true,
          oldValue: true,
          newValue: true,
        },
      }),
      this.prisma.patchPlan.findMany({
        where: { createdById: id },
        orderBy: { createdAt: 'desc' },
        select: { id: true, title: true, status: true, tenantId: true, createdAt: true, updatedAt: true },
      }),
      this.prisma.authSession.findMany({ where: { userId: id }, select: { createdAt: true, lastSeenAt: true, expiresAt: true, absoluteExpiresAt: true, userAgent: true, ipAddress: true, loginMethod: true } }),
      this.prisma.securityEvent.findMany({ where: { userId: id }, select: { kind: true, createdAt: true, ipAddress: true, actorUserId: true }, orderBy: { createdAt: 'desc' } }),
    ]);
    return {
      generatedAt: new Date().toISOString(),
      note:
        'Auskunft nach Art. 15 DSGVO. Enthält die zu dieser Person gespeicherten ' +
        'Stammdaten und die von ihr ausgelösten Änderungen. Passwort-Hash und ' +
        'Session-Token sind bewusst nicht enthalten.',
      account: shape(user),
      activity: { auditLogCount: auditLogs.length, patchPlanCount: patchPlans.length, auditLogs, patchPlans },
      security: { sessions, events: securityEvents },
    };
  }

  /**
   * Recht auf Löschung (Art. 17 DSGVO) durch Anonymisierung: entfernt den
   * Personenbezug am Konto (Name/E-Mail), sperrt den Zugang (zufälliges Passwort,
   * Token/Sitzung gelöscht), entzieht alle Mandantenzugriffe und redigiert die
   * Payloads der Audit-Einträge ÜBER diese Person (Benutzerverwaltung enthält
   * Name/E-Mail). Bewusst KEIN Hard-Delete: die Audit-Einträge (wer/wann) bleiben
   * für die Nachvollziehbarkeit erhalten, zeigen aber nur noch das anonyme Konto.
   */
  async anonymize(id: number, actingUserId: number) {
    const user = await this.prisma.user.findUnique({ where: { id }, select: { id: true, role: true } });
    if (!user) throw new NotFoundException('Benutzer nicht gefunden');
    if (id === actingUserId) {
      throw new BadRequestException('Das eigene Konto kann nicht anonymisiert werden.');
    }
    if (user.role === Role.ADMIN) {
      await this.assertNotLastAdmin('Der letzte Administrator kann nicht anonymisiert werden.');
    }
    const name = anonymizedName(id);
    const email = anonymizedEmail(id);
    // Niemandem bekanntes Zufallspasswort -> Login dauerhaft unmöglich.
    const passwordHash = await bcrypt.hash(randomUUID(), 10);
    await this.prisma.$transaction([
      this.prisma.authSession.deleteMany({ where: { userId: id } }),
      this.prisma.loginProtection.deleteMany({ where: { key: `user:${id}` } }),
      this.prisma.securityEvent.deleteMany({ where: { userId: id } }),
      this.prisma.securityEvent.updateMany({ where: { actorUserId: id }, data: { actorUserId: null } }),
      this.prisma.userTenant.deleteMany({ where: { userId: id } }),
      this.prisma.user.update({
        where: { id },
        data: {
          name,
          email,
          passwordHash,
          refreshToken: null,
          authVersion: { increment: 1 },
          lastLoginAt: null,
          defaultTenantId: null,
          role: Role.READER,
        },
      }),
      // objectType wird vom AuditInterceptor aus dem Controllernamen abgeleitet:
      // Benutzeränderungen laufen über UsersController -> "Users".
      this.prisma.auditLog.updateMany({
        where: { objectType: 'Users', objectId: String(id) },
        data: { oldValue: REDACTED, newValue: REDACTED },
      }),
    ]);
    return { success: true, id, name, email };
  }
}
