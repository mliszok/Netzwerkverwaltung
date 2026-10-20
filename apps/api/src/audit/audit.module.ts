import {
  BadRequestException,
  Controller,
  Get,
  Global,
  HttpCode,
  HttpStatus,
  Injectable,
  Logger,
  Module,
  ParseIntPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { Roles } from '../common/decorators/roles.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { AuditAction, type AuditActionType } from '../common/decorators/audit-action.decorator';
import { AuditObject } from '../common/decorators/audit-object.decorator';

// Obergrenze fuer GET /audit?take= – schuetzt vor unbeabsichtigten Volllisten.
const MAX_TAKE = 500;
const DEFAULT_TAKE = 100;

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);
  // Letzter Purge-Lauf dieser Laufzeit (fuer die Admin-Statusanzeige). Nicht
  // persistent – nach einem Neustart null, bis der naechste Lauf erfolgt.
  private lastPurge: { at: string; deleted: number } | null = null;

  constructor(
    private prisma: PrismaService,
    private tenant: TenantContext,
    private config: ConfigService,
  ) {}

  /**
   * Schreibt einen Audit-Eintrag (Historie aller Änderungen). Der Mandant wird
   * automatisch aus dem aktuellen TenantContext übernommen (null bei
   * mandantenübergreifenden Aktionen wie der Benutzerverwaltung).
   */
  log(params: {
    userId?: number;
    objectType: string;
    objectId: string | number;
    action: AuditActionType;
    oldValue?: unknown;
    newValue?: unknown;
  }) {
    return this.prisma.auditLog.create({
      data: {
        userId: params.userId,
        tenantId: this.tenant.tenantId ?? undefined,
        objectType: params.objectType,
        objectId: String(params.objectId),
        action: params.action,
        oldValue: (params.oldValue ?? undefined) as Prisma.InputJsonValue,
        newValue: (params.newValue ?? undefined) as Prisma.InputJsonValue,
      },
    });
  }

  /**
   * Verlauf eines einzelnen Objekts (Detailseiten). Mandantengefiltert und ohne
   * Aktor-E-Mail (nur Name) – daher auch für Techniker/Leser freigegeben.
   */
  async findForObject(objectType: string, objectId: string) {
    if (!objectType || !objectId) return [];
    const tenantId = this.tenant.requireTenantId();
    const ports = objectType === 'PatchPanels' && /^\d+$/.test(objectId)
      ? await this.prisma.patchPanelPort.findMany({ where: { patchPanelId: Number(objectId), patchPanel: { tenantId } }, select: { id: true } })
      : [];
    return this.prisma.auditLog.findMany({
      where: { tenantId, OR: [
        { objectType, objectId },
        ...(ports.length ? [{ objectType: 'PatchPanelPortsLegacy', objectId: { in: ports.map(port => String(port.id)) } }] : []),
      ] },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        objectType: true,
        objectId: true,
        action: true,
        createdAt: true,
        oldValue: true,
        newValue: true,
        user: { select: { name: true } },
      },
    });
  }

  findAll(filter: { objectType?: string; objectId?: string; take?: number; beforeId?: number; from?: string; to?: string; userId?: number; action?: string; q?: string }) {
    const parseDate = (value?: string) => {
      if (!value) return undefined;
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) throw new BadRequestException('Ungültiger Zeitraum.');
      return date;
    };
    // Mandantentrennung: ist ein Mandant aktiv, nur dessen Historie zeigen.
    // Ohne aktive Auswahl (Admin) bleibt die mandantenübergreifende Sicht.
    const tenantId = this.tenant.tenantId;
    return this.prisma.auditLog.findMany({
      where: {
        objectType: filter.objectType,
        objectId: filter.objectId,
        id: filter.beforeId ? { lt: filter.beforeId } : undefined,
        userId: filter.userId,
        action: filter.action || undefined,
        createdAt: { gte: parseDate(filter.from), lte: parseDate(filter.to) },
        ...(filter.q ? { OR: [{ objectType: { contains: filter.q.slice(0, 200), mode: 'insensitive' as const } }, { objectId: { contains: filter.q.slice(0, 200) } }, { user: { name: { contains: filter.q.slice(0, 200), mode: 'insensitive' as const } } }, { newValue: { path: ['name'], string_contains: filter.q.slice(0, 200) } }, { oldValue: { path: ['name'], string_contains: filter.q.slice(0, 200) } }, { newValue: { path: ['hostname'], string_contains: filter.q.slice(0, 200) } }, { oldValue: { path: ['hostname'], string_contains: filter.q.slice(0, 200) } }] } : {}),
        ...(tenantId != null ? { tenantId } : {}),
      },
      orderBy: { id: 'desc' },
      take: Math.min(Math.max(filter.take ?? DEFAULT_TAKE, 1), MAX_TAKE),
      include: { user: { select: { id: true, name: true, email: true } } },
    });
  }

  /** Konfigurierte Aufbewahrungsdauer in Tagen (0/ungültig = unbegrenzt). */
  private retentionDays(): number {
    const days = Number(this.config.get<string>('AUDIT_RETENTION_DAYS', '0'));
    return Number.isFinite(days) && days > 0 ? days : 0;
  }

  /**
   * Status der Audit-Aufbewahrung fuer die Admin-Anzeige: konfigurierte
   * Aufbewahrungsfrist, Gesamtzahl der Eintraege, aeltester Eintrag und der
   * letzte Purge-Lauf dieser Laufzeit.
   */
  async retentionStatus(): Promise<{
    retentionDays: number;
    total: number;
    oldestAt: Date | null;
    lastPurge: { at: string; deleted: number } | null;
  }> {
    const [total, oldest] = await Promise.all([
      this.prisma.auditLog.count(),
      this.prisma.auditLog.findFirst({ orderBy: { createdAt: 'asc' }, select: { createdAt: true } }),
    ]);
    return {
      retentionDays: this.retentionDays(),
      total,
      oldestAt: oldest?.createdAt ?? null,
      lastPurge: this.lastPurge,
    };
  }

  /**
   * Löscht Audit-Einträge, die älter als AUDIT_RETENTION_DAYS sind
   * (Speicherbegrenzung/Löschkonzept, DSGVO B4). Mandantenübergreifend, da im
   * Cron-/Wartungskontext kein Mandant aktiv ist. Gibt die Anzahl zurück.
   */
  async purgeExpired(): Promise<{ deleted: number; retentionDays: number }> {
    const days = this.retentionDays();
    if (days === 0) return { deleted: 0, retentionDays: 0 };
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const res = await this.prisma.auditLog.deleteMany({
      where: { createdAt: { lt: cutoff } },
    });
    this.lastPurge = { at: new Date().toISOString(), deleted: res.count };
    if (res.count > 0) {
      this.logger.log(`${res.count} Audit-Einträge älter als ${days} Tage entfernt.`);
    }
    return { deleted: res.count, retentionDays: days };
  }

  /** Täglicher Purge-Lauf (nachts), sofern eine Aufbewahrungsfrist gesetzt ist. */
  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async scheduledPurge(): Promise<void> {
    await this.purgeExpired();
  }
}

// Audit-Objekttyp festgeschrieben (= bisher aus dem Klassennamen abgeleitet) – nicht umbenennen.
@AuditObject('Audit')
@Controller('audit')
class AuditController {
  constructor(private readonly svc: AuditService) {}

  // Verlauf eines einzelnen Objekts (Detailseiten) – mandantengefiltert, ohne
  // Aktor-Mail; für alle authentifizierten Rollen freigegeben.
  @Get('object')
  findForObject(@Query('objectType') objectType: string, @Query('objectId') objectId: string) {
    return this.svc.findForObject(objectType, objectId);
  }

  // Auditlog enthält personenbezogene Daten (Akteur, Änderungs-Payloads) –
  // nur Admins dürfen es einsehen (DSGVO B1).
  @Roles(Role.ADMIN)
  @Get()
  findAll(
    @Query('objectType') objectType?: string,
    @Query('objectId') objectId?: string,
    // ParseIntPipe: nicht-numerische Werte -> 400 statt NaN; Begrenzung im Service.
    @Query('take', new ParseIntPipe({ optional: true })) take?: number,
    @Query('beforeId', new ParseIntPipe({ optional: true })) beforeId?: number,
    @Query('userId', new ParseIntPipe({ optional: true })) userId?: number,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('action') action?: string,
    @Query('q') q?: string,
  ) {
    return this.svc.findAll({ objectType, objectId, take, beforeId, userId, from, to, action, q });
  }

  // Status der Aufbewahrung (Retention, Anzahl, ältester Eintrag, letzter Purge)
  // für die Admin-Anzeige.
  @Roles(Role.ADMIN)
  @Get('retention')
  retention() {
    return this.svc.retentionStatus();
  }

  // Manuell die Aufbewahrungsfrist anwenden (alte Einträge löschen). Läuft sonst
  // täglich automatisch; nur Admins (DSGVO B4). Wird selbst protokolliert
  // (objectType 'Audit', objectId 'retention', newValue = Ergebnis).
  @Roles(Role.ADMIN)
  @AuditAction('DELETE')
  @AuditObject('Audit', { idFrom: () => 'retention', newValueFrom: ({ result }) => result })
  @HttpCode(HttpStatus.OK)
  @Post('purge')
  purge() {
    return this.svc.purgeExpired();
  }
}

@Global()
@Module({
  controllers: [AuditController],
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
