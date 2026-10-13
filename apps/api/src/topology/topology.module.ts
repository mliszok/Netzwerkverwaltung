import {
  BadRequestException,
  ConflictException,
  Body,
  Controller,
  Delete,
  Get,
  Injectable,
  Logger,
  Module,
  NotFoundException,
  OnModuleInit,
  Param,
  ParseIntPipe,
  Post,
  Put,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prisma, Role } from '@prisma/client';
import { IsInt, IsOptional } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { assertPortAssignment } from '../common/port-status/port-assignment';
import { Roles } from '../common/decorators/roles.decorator';
import { AuditAction } from '../common/decorators/audit-action.decorator';
import { AuditObject } from '../common/decorators/audit-object.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { MetricsService } from '../common/metrics/metrics.service';
import { buildSnmpData, snmpStatus, snmpTargetFrom } from '../common/snmp/snmp-credentials';
import { fetchLldpNeighbors, type LldpNeighbor } from './snmp-lldp';
import { SnmpDefaultDto } from './snmp.dto';
import { effectiveSnmpRecord, mapWithConcurrency, normPortName } from './snmp-helpers';
import { isScanDue } from './scan-schedule';

export class ConfirmLinkDto {
  @IsInt() neighborLinkId!: number;
  // Optional: lokaler Port, falls die Auto-Zuordnung uneindeutig war.
  @IsOptional() @IsInt() localPortId?: number;
  // Optional: Remote-Port (Port-ID auf dem Nachbar-Switch), falls nicht auto-aufgeloest.
  @IsOptional() @IsInt() remotePortId?: number;
}
export class DismissLinkDto {
  @IsInt() neighborLinkId!: number;
}

// Hoechstens so viele Switche gleichzeitig per SNMP abfragen (Event-Loop/Netz schonen).
const SCAN_CONCURRENCY = 5;
// Scans, die laenger als so viele Minuten „laufen", gelten als abgebrochen.
const SCAN_STALE_MINUTES = 30;
// Nach dem Prozessstart so lange keine zeitgesteuerten Scans starten. Sonst
// wuerde ein Neustart (Deployment, Container-Umzug) sofort eine Scan-Welle
// ueber alle faelligen Mandanten ausloesen, waehrend der Dienst noch hochfaehrt.
const SCHEDULER_STARTUP_GRACE_MS = 5 * 60_000;

/**
 * Inhalt von `TopologyScan.summary`. Als Typ-Alias (nicht Interface), damit das
 * Objekt ohne Umweg als Prisma-JSON geschrieben werden kann.
 */
export type TopologyScanSummary = {
  switchesScanned: number;
  linksFound: number;
  errors: { switchId: number; hostname: string; error: string }[];
  /** true = zeitgesteuerter Lauf (kein Benutzer hat ihn ausgeloest). */
  automatic?: boolean;
  successfulSwitchIds?: number[];
  switchesAttempted?: number;
  /** Kennzahlen des Soll/Ist-Abgleichs unmittelbar nach diesem Lauf. */
  drift?: { undocumented: number; missing: number; unknownNeighbors: number };
};

@Injectable()
export class TopologyService implements OnModuleInit {
  private readonly logger = new Logger(TopologyService.name);
  // Zeitpunkt des Prozessstarts – Grundlage der Karenzzeit des Planers.
  private readonly bootedAt = Date.now();
  // Verhindert, dass sich zwei Planer-Laeufe ueberlappen (ein Durchgang ueber
  // viele Mandanten kann laenger dauern als der Cron-Abstand).
  private schedulerBusy = false;
  private readonly activeScans = new Set<number>();

  constructor(
    private prisma: PrismaService,
    private tenant: TenantContext,
    private metrics: MetricsService,
  ) {}

  /**
   * Beim Start koennen keine Scans mehr laufen (der Prozess wurde neu gestartet):
   * alle noch als RUNNING markierten Scans als FAILED abschliessen.
   */
  async onModuleInit() {
    try {
      const res = await this.prisma.topologyScan.updateMany({
        where: { status: 'RUNNING' },
        data: {
          status: 'FAILED',
          finishedAt: new Date(),
          summary: { error: 'Abgebrochen durch Neustart des Dienstes.' },
        },
      });
      if (res.count) this.logger.warn(`${res.count} haengende(n) Topologie-Scan(s) beim Start als FAILED markiert.`);
    } catch (e) {
      this.logger.error(
        `Aufraeumen haengender Topologie-Scans fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  /** Scans, die seit ueber 30 Minuten RUNNING sind, als FAILED markieren (Zeitueberschreitung). */
  @Cron(CronExpression.EVERY_10_MINUTES)
  async failStaleScans() {
    try {
      const cutoff = new Date(Date.now() - SCAN_STALE_MINUTES * 60_000);
      const res = await this.prisma.topologyScan.updateMany({
        where: { status: 'RUNNING', startedAt: { lt: cutoff } },
        data: {
          status: 'FAILED',
          finishedAt: new Date(),
          summary: { error: `Zeitueberschreitung (> ${SCAN_STALE_MINUTES} min).` },
        },
      });
      if (res.count) this.logger.warn(`${res.count} Topologie-Scan(s) wegen Zeitueberschreitung als FAILED markiert.`);
    } catch (e) {
      this.logger.error(
        `Pruefung haengender Topologie-Scans fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  /**
   * Planer fuer zeitgesteuerte Topologie-Scans: prueft stuendlich, welche
   * Mandanten faellig sind, und arbeitet sie NACHEINANDER ab.
   *
   * Sequenziell, weil ein Scan bereits intern bis zu SCAN_CONCURRENCY Switche
   * parallel abfragt – mehrere Mandanten gleichzeitig wuerden Netz und
   * Event-Loop unnoetig belasten. Ein Fehler bei einem Mandanten wird nur
   * protokolliert, die uebrigen laufen weiter.
   *
   * ACHTUNG bei mehreren API-Instanzen: Der Planer laeuft in jedem Prozess.
   * Die Auslieferung startet genau einen api-Container, deshalb genuegt das
   * Setzen von `topologyScanLastRun` vor dem Lauf. Wird jemals waagerecht
   * skaliert, braucht es hier eine Sperre in der Datenbank.
   */
  @Cron(CronExpression.EVERY_HOUR)
  async runScheduledScans() {
    // Nach einem Neustart erst zur Ruhe kommen lassen (s. SCHEDULER_STARTUP_GRACE_MS).
    if (Date.now() - this.bootedAt < SCHEDULER_STARTUP_GRACE_MS) return;
    if (this.schedulerBusy) {
      this.logger.warn('Voriger Planer-Lauf fuer Topologie-Scans laeuft noch – dieser Durchgang wird uebersprungen.');
      return;
    }
    this.schedulerBusy = true;
    try {
      const now = new Date();
      const tenants = await this.prisma.tenant.findMany({
        where: { topologyScanEnabled: true },
        select: {
          id: true,
          name: true,
          topologyScanEnabled: true,
          topologyScanInterval: true,
          topologyScanLastRun: true,
        },
        orderBy: { id: 'asc' },
      });
      for (const t of tenants.filter((cand) => isScanDue(cand, now))) {
        try {
          // Zeitstempel VOR dem Lauf setzen: bricht der Scan ab oder bleibt der
          // Prozess haengen, ist der Mandant trotzdem erst nach dem Intervall
          // wieder faellig (sonst startet jeder Planer-Lauf denselben Scan neu).
          await this.prisma.tenant.update({
            where: { id: t.id },
            data: { topologyScanLastRun: new Date() },
          });
          if (this.activeScans.has(t.id)) continue;
          this.activeScans.add(t.id);
          let scan;
          try { scan = await this.runScanFor(t.id, true); } finally { this.activeScans.delete(t.id); }
          this.logger.log(`Zeitgesteuerter Topologie-Scan fuer Mandant „${t.name}" beendet (Scan #${scan.id}).`);
        } catch (e) {
          this.logger.error(
            `Zeitgesteuerter Topologie-Scan fuer Mandant „${t.name}" fehlgeschlagen: ` +
              `${e instanceof Error ? e.message : String(e)}`,
          );
        }
      }
    } catch (e) {
      this.logger.error(
        `Planer fuer zeitgesteuerte Topologie-Scans fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`,
      );
    } finally {
      this.schedulerBusy = false;
    }
  }

  /**
   * Loest die Remote-Seite eines LLDP-Nachbarn gegen die bekannten Switche auf.
   * Reihenfolge: Management-IP > Hostname (case-insensitive).
   */
  private matchRemote(
    n: LldpNeighbor,
    switches: { id: number; hostname: string; managementIp: string | null }[],
  ): { matchedSwitchId: number | null; matchState: string } {
    const byIp = n.remoteMgmtIp ? switches.filter((s) => s.managementIp === n.remoteMgmtIp) : [];
    if (byIp.length === 1) return { matchedSwitchId: byIp[0].id, matchState: 'MATCHED' };
    if (byIp.length > 1) return { matchedSwitchId: null, matchState: 'AMBIGUOUS' };

    const name = (n.remoteSysName ?? '').trim().toLowerCase();
    const byName = name ? switches.filter((s) => s.hostname.trim().toLowerCase() === name) : [];
    if (byName.length === 1) return { matchedSwitchId: byName[0].id, matchState: 'MATCHED' };
    if (byName.length > 1) return { matchedSwitchId: null, matchState: 'AMBIGUOUS' };

    return { matchedSwitchId: null, matchState: 'UNKNOWN_DEVICE' };
  }

  /** Fuehrt einen Topologie-Scan fuer den Mandanten der laufenden Anfrage aus. */
  async scan() {
    const tenantId = this.tenant.requireTenantId();
    if (this.activeScans.has(tenantId)) throw new ConflictException('Für diesen Mandanten läuft bereits ein Scan.');
    this.activeScans.add(tenantId);
    try {
      const scan = await this.prisma.topologyScan.create({ data: { tenantId, status: 'RUNNING', source: 'LLDP_SNMP' } });
      void this.runScanFor(tenantId, false, scan.id).catch(async (e) => {
        this.logger.error(e);
        await this.prisma.topologyScan.update({ where: { id: scan.id }, data: { status: 'FAILED', finishedAt: new Date(), summary: { error: e instanceof Error ? e.message : String(e) } } });
      }).finally(() => this.activeScans.delete(tenantId));
      return { ...scan, links: [] };
    } catch (e) { this.activeScans.delete(tenantId); throw e; }
  }

  /**
   * Eigentlicher Scan mit ausdruecklich uebergebenem Mandanten.
   *
   * Warum nicht ueber den TenantContext: der basiert zwar auf AsyncLocalStorage,
   * sein `run()` nimmt aber nur einen synchronen Callback ohne Rueckgabewert
   * (es ist auf die Request-Middleware zugeschnitten). Ein zeitgesteuerter Lauf
   * muesste sein Ergebnis also ueber ein Promise-Konstrukt aus dem Kontext
   * herausreichen, und der Kontext blieb weiterhin unsichtbar in der Signatur.
   * Die tenantId als Parameter ist offensichtlicher, macht die Logik unabhaengig
   * von einer HTTP-Anfrage und aendert nichts am gemeinsamen Code.
   */
  private async runScanFor(tenantId: number, automatic: boolean, existingScanId?: number) {
    this.metrics.inc('snmp_scan');

    const switches = await this.prisma.switch.findMany({
      // Nur echte Switche scannen; SD-RED-Appliances haben kein lokales SNMP/LLDP.
      where: { tenantId, OR: [{ kind: 'SWITCH', equipmentProfile: null }, { equipmentProfile: { type: { AND: [{ capabilities: { path: ['lldp'], equals: true } }, { capabilities: { path: ['snmp'], equals: true } }] } } }] },
      select: {
        id: true,
        hostname: true,
        managementIp: true,
        snmpInherit: true,
        snmpVersion: true,
        snmpPort: true,
        snmpCommunityEnc: true,
        snmpV3SecurityName: true,
        snmpV3AuthProto: true,
        snmpV3AuthKeyEnc: true,
        snmpV3PrivProto: true,
        snmpV3PrivKeyEnc: true,
        ports: { select: { id: true, name: true, linkedPortId: true } },
      },
    });
    // Mandanten-Standard; Switche mit snmpInherit erben diese Zugangsdaten.
    const tenantDefault = await this.prisma.snmpDefault.findUnique({ where: { tenantId } });

    // Effektive Zugangsdaten je Switch (Management-IP bleibt immer pro Switch).
    const targets = switches
      .map((sw) => ({ sw, target: snmpTargetFrom(effectiveSnmpRecord(sw, tenantDefault), sw.managementIp) }))
      .filter((t): t is { sw: (typeof switches)[number]; target: NonNullable<typeof t.target> } => t.target != null);

    if (targets.length === 0) {
      throw new BadRequestException(
        'Kein Switch hat nutzbare SNMP-Zugangsdaten und eine Management-IP. Bitte einen Mandanten-Standard ' +
          'hinterlegen oder einen Switch konfigurieren.',
      );
    }
    const lookup = switches.map((s) => ({ id: s.id, hostname: s.hostname, managementIp: s.managementIp }));

    // Bereits verkabelte Ports kennen: Port -> Switch und Port -> Gegen-Port.
    // Damit kann ein erneuter Scan bestehende Uplinks gleich als CONFIRMED anlegen.
    const switchOfPort = new Map<number, number>();
    const linkedOfPort = new Map<number, number | null>();
    for (const sw of switches) {
      for (const p of sw.ports) {
        switchOfPort.set(p.id, sw.id);
        linkedOfPort.set(p.id, p.linkedPortId);
      }
    }

    const scan = existingScanId ? { id: existingScanId } : await this.prisma.topologyScan.create({
      data: { tenantId, status: 'RUNNING', source: 'LLDP_SNMP' },
    });
    const successfulSwitchIds: number[] = [];

    const errors: { switchId: number; hostname: string; error: string }[] = [];
    const rows: Prisma.NeighborLinkCreateManyInput[] = [];

    // Switche parallel, aber begrenzt (max. SCAN_CONCURRENCY gleichzeitig) abfragen –
    // SNMP-Timeouts (bis zu 12s/Switch) summieren sich sonst sequenziell.
    await mapWithConcurrency(targets, SCAN_CONCURRENCY, async ({ sw, target }) => {
      const portByName = new Map<string, number>();
      for (const p of sw.ports) portByName.set(normPortName(p.name), p.id);
      try {
        const neighbors = await fetchLldpNeighbors(target);
        successfulSwitchIds.push(sw.id);
        for (const n of neighbors) {
          const { matchedSwitchId, matchState } = this.matchRemote(n, lookup);
          // Lokalen Port ueber den gemeldeten Namen zuordnen.
          const localPortId =
            portByName.get(normPortName(n.localPortName)) ?? portByName.get(normPortName(n.remotePortDesc)) ?? null;
          // Bereits als Uplink verkabelt? (lokaler Port zeigt auf einen Port des
          // erkannten Nachbar-Switches) -> direkt als CONFIRMED anlegen.
          const linkedPeer = localPortId != null ? (linkedOfPort.get(localPortId) ?? null) : null;
          const alreadyLinked =
            matchedSwitchId != null && linkedPeer != null && switchOfPort.get(linkedPeer) === matchedSwitchId;
          rows.push({
            scanId: scan.id,
            tenantId,
            localSwitchId: sw.id,
            localPortId,
            localPortName: n.localPortName ?? null,
            remoteChassisId: n.remoteChassisId ?? null,
            remoteSysName: n.remoteSysName ?? null,
            remotePortId: n.remotePortId ?? null,
            remoteMgmtIp: n.remoteMgmtIp ?? null,
            remoteCapabilities: null,
            matchedSwitchId,
            matchState,
            reviewState: alreadyLinked ? 'CONFIRMED' : 'PENDING',
          });
        }
      } catch (e) {
        this.metrics.inc('snmp_scan_error');
        errors.push({ switchId: sw.id, hostname: sw.hostname, error: e instanceof Error ? e.message : String(e) });
      }
    });

    // Alle erkannten Nachbarschaften in einem Rutsch schreiben.
    if (rows.length) await this.prisma.neighborLink.createMany({ data: rows });
    const linksFound = rows.length;

    // Soll/Ist gleich im Anschluss auswerten und die Kennzahlen im Scan
    // festhalten: nur so koennen Konsistenzpruefung und Auditlog spaeter ohne
    // erneuten Abgleich melden, was dieser Lauf gefunden hat. `driftFor` wertet
    // den juengsten Scan aus – das ist hier genau dieser, die Nachbarschaften
    // stehen bereits in der Datenbank.
    await this.prisma.topologyScan.update({ where: { id: scan.id }, data: { summary: { successfulSwitchIds, switchesAttempted: targets.length, errors } } });
    const drift = await this.driftFor(tenantId, scan.id);
    const summary: TopologyScanSummary = {
      switchesScanned: successfulSwitchIds.length,
      switchesAttempted: targets.length,
      successfulSwitchIds,
      linksFound,
      errors,
      automatic,
      drift: {
        undocumented: drift.undocumented.length,
        missing: drift.missing.length,
        unknownNeighbors: drift.unknownNeighbors.length,
      },
    };

    const finished = await this.prisma.topologyScan.update({
      where: { id: scan.id },
      data: {
        status: successfulSwitchIds.length === 0 ? 'FAILED' : 'DONE',
        finishedAt: new Date(),
        summary,
      },
      include: { links: { orderBy: { id: 'asc' } } },
    });
    // Automatische Laeufe haben keinen Benutzer und keine Anfrage – der
    // Audit-Eintrag muss deshalb hier selbst geschrieben werden.
    if (automatic) await this.logAutomaticScan(tenantId, finished.id, summary);
    return finished;
  }

  /**
   * Audit-Eintrag fuer einen zeitgesteuerten Lauf.
   *
   * Der AuditInterceptor steigt ohne HTTP-Kontext sofort aus und der
   * AuditService entnimmt den Mandanten dem TenantContext (im Cron leer). Der
   * Eintrag wird darum direkt ueber Prisma geschrieben: Mandant ausdruecklich
   * gesetzt, `userId` bleibt leer (= System). Objekttyp „Topology" und die
   * Scan-ID entsprechen dem, was der Controller fuer manuelle Aktionen
   * protokolliert, damit der Objektverlauf beides gemeinsam zeigt.
   */
  private async logAutomaticScan(tenantId: number, scanId: number, summary: TopologyScanSummary) {
    try {
      await this.prisma.auditLog.create({
        data: {
          tenantId,
          objectType: 'Topology',
          objectId: String(scanId),
          action: 'CREATE',
          newValue: {
            automatisch: true,
            switchesScanned: summary.switchesScanned,
            linksFound: summary.linksFound,
            fehler: summary.errors.length,
            abweichungen: summary.drift ?? null,
          },
        },
      });
    } catch (e) {
      // Ein fehlgeschlagener Audit-Eintrag darf den Scan nicht scheitern lassen.
      this.logger.error(
        `Audit-Eintrag fuer zeitgesteuerten Topologie-Scan #${scanId} fehlgeschlagen: ` +
          `${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  async getScan(id: number) {
    const scan = await this.prisma.topologyScan.findFirst({
      where: { id, tenantId: this.tenant.requireTenantId() },
      include: {
        links: {
          orderBy: { id: 'asc' },
          include: {
            localSwitch: { select: { id: true, hostname: true } },
            localPort: { select: { id: true, name: true } },
            matchedSwitch: { select: { id: true, hostname: true } },
          },
        },
      },
    });
    if (!scan) throw new NotFoundException('Scan nicht gefunden.');
    return scan;
  }

  async listScans() {
    return this.prisma.topologyScan.findMany({
      where: { tenantId: this.tenant.requireTenantId() },
      orderBy: { startedAt: 'desc' },
      take: 20,
    });
  }

  /** Bestaetigte Switch<->Switch-Uplinks (fuer die Topologieansicht). */
  async links() {
    const tenantId = this.tenant.requireTenantId();
    const switches = await this.prisma.switch.findMany({
      where: { tenantId },
      select: { id: true, hostname: true, model: true, managementIp: true, rack: { select: { id: true, name: true, room: { select: { floor: { select: { building: { select: { name: true, site: { select: { name: true } } } } } } } } } } },
    });
    const ports = await this.prisma.port.findMany({
      where: { switch: { tenantId }, NOT: { linkedPortId: null } },
      select: {
        id: true,
        name: true,
        switchId: true,
        linkedPortId: true,
        linkDiscoverySource: true,
        linkedPort: { select: { id: true, name: true, switchId: true } },
      },
    });
    // Deduplizieren: A->B und B->A sind dieselbe Kante.
    const seen = new Set<string>();
    const edges = [] as {
      aSwitchId: number;
      aPort: string;
      bSwitchId: number;
      bPort: string;
      source: string | null;
    }[];
    for (const p of ports) {
      if (!p.linkedPort) continue;
      const key = [p.id, p.linkedPort.id].sort((x, y) => x - y).join('-');
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({
        aSwitchId: p.switchId,
        aPort: p.name,
        bSwitchId: p.linkedPort.switchId,
        bPort: p.linkedPort.name,
        source: p.linkDiscoverySource,
      });
    }
    return { nodes: switches, edges };
  }

  /**
   * Soll/Ist-Abweichungsreport: vergleicht die im letzten Scan erkannten
   * Switch-zu-Switch-Nachbarschaften (Ist) mit den dokumentierten Uplinks
   * (Soll = `Port.linkedPort`). Rein lesend.
   *
   * - `undocumented`: erkannt, aber nicht (oder anders) dokumentiert.
   * - `missing`: dokumentiert, aber vom letzten Scan auf einem tatsaechlich
   *   erreichten Switch nicht bestaetigt (moeglicher Kabelabbau / Umzug).
   * - `unknownNeighbors`: Nachbarn ohne bekannten Switch (fremde Geraete/APs).
   *
   * Absichtlich konservativ: Uplinks, deren beide Enden im letzten Scan gar keine
   * Daten geliefert haben, gelten als „nicht abgedeckt" und nicht als Abweichung.
   */
  async drift() {
    return this.driftFor(this.tenant.requireTenantId());
  }

  /** Wie `drift()`, aber mit ausdruecklichem Mandanten (auch ohne Anfrage nutzbar). */
  private async driftFor(tenantId: number, scanId?: number) {
    // Jüngster Scan (unabhaengig vom Status) samt aufgeloester Nachbarschaften.
    const scan = await this.prisma.topologyScan.findFirst({
      where: { tenantId, ...(scanId ? { id: scanId } : { status: { not: 'RUNNING' } }) },
      orderBy: { startedAt: 'desc' },
      include: {
        links: {
          include: {
            localSwitch: { select: { id: true, hostname: true } },
            localPort: { select: { id: true, name: true } },
            matchedSwitch: { select: { id: true, hostname: true } },
          },
        },
      },
    });

    const switches = await this.prisma.switch.findMany({
      where: { tenantId },
      select: { id: true, hostname: true },
    });
    const nameOf = new Map(switches.map((s) => [s.id, s.hostname]));

    // Soll: dokumentierte Uplinks (Ports mit linkedPort auf einen anderen Switch).
    const linkedPorts = await this.prisma.port.findMany({
      where: { switch: { tenantId }, NOT: { linkedPortId: null } },
      select: {
        id: true,
        name: true,
        switchId: true,
        linkedPortId: true,
        linkedPort: { select: { id: true, name: true, switchId: true } },
      },
    });
    // Zuordnung lokaler Port -> erwarteter Nachbar-Switch (fuer den Ist-Abgleich).
    const expectedRemoteByPort = new Map<number, number>();
    // Kanten (je Kabel einmal) fuer den „missing"-Abgleich.
    const sollEdges = new Map<
      string,
      {
        aSwitchId: number;
        aPortId: number;
        aPortName: string;
        bSwitchId: number;
        bPortId: number;
        bPortName: string;
      }
    >();
    for (const p of linkedPorts) {
      if (!p.linkedPort) continue;
      expectedRemoteByPort.set(p.id, p.linkedPort.switchId);
      const key = [p.id, p.linkedPort.id].sort((x, y) => x - y).join('-');
      if (sollEdges.has(key)) continue;
      sollEdges.set(key, {
        aSwitchId: p.switchId,
        aPortId: p.id,
        aPortName: p.name,
        bSwitchId: p.linkedPort.switchId,
        bPortId: p.linkedPort.id,
        bPortName: p.linkedPort.name,
      });
    }

    const links = scan?.links ?? [];
    // Switche, die im letzten Scan tatsaechlich Daten geliefert haben.
    const scannedSwitchIds = new Set((scan?.summary as TopologyScanSummary | null)?.successfulSwitchIds ?? links.map((l) => l.localSwitchId));
    // Ports, deren dokumentierter Uplink durch den Scan bestaetigt wurde.
    const seenPorts = new Set<number>();

    const undocumented: {
      kind: 'MISSING_IN_DOC' | 'MISMATCH';
      neighborLinkId: number;
      localSwitchId: number;
      localSwitch: string;
      localPortId: number | null;
      localPortName: string | null;
      remoteSwitchId: number;
      remoteSwitch: string;
      documentedRemoteSwitch: string | null;
    }[] = [];
    const unknownNeighbors: {
      neighborLinkId: number;
      localSwitchId: number;
      localSwitch: string;
      localPortName: string | null;
      remoteSysName: string | null;
      remoteMgmtIp: string | null;
      remotePortId: string | null;
    }[] = [];

    for (const l of links) {
      if (l.matchedSwitchId == null) {
        unknownNeighbors.push({
          neighborLinkId: l.id,
          localSwitchId: l.localSwitchId,
          localSwitch: l.localSwitch?.hostname ?? nameOf.get(l.localSwitchId) ?? `#${l.localSwitchId}`,
          localPortName: l.localPort?.name ?? l.localPortName ?? null,
          remoteSysName: l.remoteSysName,
          remoteMgmtIp: l.remoteMgmtIp,
          remotePortId: l.remotePortId,
        });
        continue;
      }

      const localName = l.localSwitch?.hostname ?? nameOf.get(l.localSwitchId) ?? `#${l.localSwitchId}`;
      const remoteName = l.matchedSwitch?.hostname ?? nameOf.get(l.matchedSwitchId) ?? `#${l.matchedSwitchId}`;

      if (l.localPortId != null && expectedRemoteByPort.has(l.localPortId)) {
        const expected = expectedRemoteByPort.get(l.localPortId)!;
        if (expected === l.matchedSwitchId) {
          seenPorts.add(l.localPortId); // dokumentierter Uplink bestaetigt
        } else {
          undocumented.push({
            kind: 'MISMATCH',
            neighborLinkId: l.id,
            localSwitchId: l.localSwitchId,
            localSwitch: localName,
            localPortId: l.localPortId,
            localPortName: l.localPort?.name ?? l.localPortName ?? null,
            remoteSwitchId: l.matchedSwitchId,
            remoteSwitch: remoteName,
            documentedRemoteSwitch: nameOf.get(expected) ?? `#${expected}`,
          });
        }
        continue;
      }

      // Kein (passender) dokumentierter Uplink am Port: ggf. per Switch-Paar
      // gegen eine noch offene Soll-Kante gegenpruefen (Port nicht zugeordnet).
      const pairMatch = [...sollEdges.values()].find(
        (e) =>
          !seenPorts.has(e.aPortId) &&
          !seenPorts.has(e.bPortId) &&
          ((e.aSwitchId === l.localSwitchId && e.bSwitchId === l.matchedSwitchId) ||
            (e.bSwitchId === l.localSwitchId && e.aSwitchId === l.matchedSwitchId)),
      );
      if (pairMatch) {
        seenPorts.add(pairMatch.aSwitchId === l.localSwitchId ? pairMatch.aPortId : pairMatch.bPortId);
        continue;
      }

      undocumented.push({
        kind: 'MISSING_IN_DOC',
        neighborLinkId: l.id,
        localSwitchId: l.localSwitchId,
        localSwitch: localName,
        localPortId: l.localPortId,
        localPortName: l.localPort?.name ?? l.localPortName ?? null,
        remoteSwitchId: l.matchedSwitchId,
        remoteSwitch: remoteName,
        documentedRemoteSwitch: null,
      });
    }

    // Soll-Kanten gegen die bestaetigten Ports abgleichen.
    let inSync = 0;
    let uncoveredUplinks = 0;
    const missing: {
      aSwitchId: number;
      aSwitch: string;
      aPortName: string;
      aScanned: boolean;
      bSwitchId: number;
      bSwitch: string;
      bPortName: string;
      bScanned: boolean;
    }[] = [];
    for (const e of sollEdges.values()) {
      const confirmed = seenPorts.has(e.aPortId) || seenPorts.has(e.bPortId);
      if (confirmed) {
        inSync++;
        continue;
      }
      const aScanned = scannedSwitchIds.has(e.aSwitchId);
      const bScanned = scannedSwitchIds.has(e.bSwitchId);
      if (!aScanned && !bScanned) {
        uncoveredUplinks++;
        continue;
      }
      missing.push({
        aSwitchId: e.aSwitchId,
        aSwitch: nameOf.get(e.aSwitchId) ?? `#${e.aSwitchId}`,
        aPortName: e.aPortName,
        aScanned,
        bSwitchId: e.bSwitchId,
        bSwitch: nameOf.get(e.bSwitchId) ?? `#${e.bSwitchId}`,
        bPortName: e.bPortName,
        bScanned,
      });
    }

    return {
      scan: scan ? { id: scan.id, startedAt: scan.startedAt, finishedAt: scan.finishedAt, status: scan.status } : null,
      coverage: {
        switchesScanned: scannedSwitchIds.size,
        documentedUplinks: sollEdges.size,
        uncoveredUplinks,
        errors: (scan?.summary as { errors?: { hostname: string; error: string }[] } | null)?.errors ?? [],
      },
      inSync,
      undocumented,
      missing,
      unknownNeighbors,
    };
  }

  /** Uebernimmt einen erkannten Nachbarschafts-Link als festen Uplink. */
  async confirm(dto: ConfirmLinkDto) {
    const tenantId = this.tenant.requireTenantId();
    const link = await this.prisma.neighborLink.findFirst({
      where: { id: dto.neighborLinkId, tenantId },
    });
    if (!link) throw new NotFoundException('Erkannter Link nicht gefunden.');
    if (!link.matchedSwitchId) {
      throw new BadRequestException('Die Gegenstelle ist keinem bekannten Switch zugeordnet.');
    }
    const localPortId = dto.localPortId ?? link.localPortId;
    if (!localPortId) {
      throw new BadRequestException('Lokaler Port konnte nicht ermittelt werden – bitte manuell waehlen.');
    }
    // Der (ggf. manuell gewaehlte) lokale Port muss tatsaechlich zum erkannten
    // lokalen Switch dieses Mandanten gehoeren – sonst koennte ein fremder Port
    // untergeschoben werden (Tenant-Isolation / erwarteter Switch).
    const localPort = await this.prisma.port.findFirst({
      where: { id: localPortId, switchId: link.localSwitchId, switch: { tenantId } },
      select: { id: true },
    });
    if (!localPort) {
      throw new BadRequestException('Der gewaehlte lokale Port gehoert nicht zum erkannten Switch.');
    }

    // Remote-Port auf dem Nachbar-Switch aufloesen (per Name) oder explizit gewaehlt.
    let remotePortId = dto.remotePortId ?? null;
    if (remotePortId) {
      // Explizit gewaehlter Remote-Port muss zum erkannten Nachbar-Switch (Mandant) gehoeren.
      const chosen = await this.prisma.port.findFirst({
        where: { id: remotePortId, switchId: link.matchedSwitchId, switch: { tenantId } },
        select: { id: true },
      });
      if (!chosen) {
        throw new BadRequestException('Der gewaehlte Remote-Port gehoert nicht zum Nachbar-Switch.');
      }
    } else {
      const remotePorts = await this.prisma.port.findMany({
        where: { switchId: link.matchedSwitchId, switch: { tenantId } },
        select: { id: true, name: true },
      });
      const want = normPortName(link.remotePortId);
      const hit = remotePorts.find((p) => normPortName(p.name) === want);
      if (!hit) {
        throw new BadRequestException(
          `Port „${link.remotePortId ?? '?'}" auf dem Nachbar-Switch nicht gefunden – bitte manuell waehlen.`,
        );
      }
      remotePortId = hit.id;
    }
    if (localPortId === remotePortId) {
      throw new BadRequestException('Lokaler und entfernter Port duerfen nicht identisch sein.');
    }

    // 1:1-Beziehung beidseitig setzen; bestehende Gegenstellen vorher loesen.
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await assertPortAssignment(tx, localPortId, tenantId, 'UPLINK', remotePortId);
      await assertPortAssignment(tx, remotePortId, tenantId, 'UPLINK', localPortId);
      // Vorhandene Uplinks der beiden Ports loesen (Eindeutigkeit von linkedPortId).
      await tx.port.updateMany({
        where: { linkedPortId: { in: [localPortId, remotePortId!] } },
        data: { linkedPortId: null },
      });
      await tx.port.update({ where: { id: localPortId }, data: { linkedPortId: null } });
      await tx.port.update({ where: { id: remotePortId! }, data: { linkedPortId: null } });

      // mode=TRUNK setzen, damit die abgeleitete Statuslogik konsistent UPLINK
      // ergibt (sonst wuerde ein spaeteres recompute den Status auf FREE zuruecksetzen)
      // und der „Als Trunk/Uplink"-Schalter in der Switchansicht aktiv ist.
      await tx.port.update({
        where: { id: localPortId },
        data: {
          linkedPortId: remotePortId,
          linkDiscoverySource: 'LLDP',
          linkLastSeenAt: now,
          mode: 'TRUNK',
          status: 'UPLINK',
        },
      });
      await tx.port.update({
        where: { id: remotePortId! },
        data: {
          linkedPortId: localPortId,
          linkDiscoverySource: 'LLDP',
          linkLastSeenAt: now,
          mode: 'TRUNK',
          status: 'UPLINK',
        },
      });

      // Vorschlag als uebernommen markieren und den tatsaechlich gewaehlten
      // lokalen Port festhalten (damit die Review-Liste den echten Port zeigt).
      await tx.neighborLink.update({
        where: { id: link.id },
        data: { reviewState: 'CONFIRMED', localPortId },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return { ok: true, localPortId, remotePortId };
  }

  /** Verwirft einen erkannten Link (entfernt ihn aus der Review-Liste). */
  async dismiss(dto: DismissLinkDto) {
    const tenantId = this.tenant.requireTenantId();
    const link = await this.prisma.neighborLink.findFirst({
      where: { id: dto.neighborLinkId, tenantId },
      select: { id: true, localPortId: true },
    });
    if (!link) throw new NotFoundException('Erkannter Link nicht gefunden.');
    await this.prisma.neighborLink.delete({ where: { id: link.id } });
    return { ok: true, neighborLinkId: link.id, localPortId: link.localPortId };
  }

  /** Mandanten-weiter SNMP-Standard (Status ohne Secrets). */
  async getDefault() {
    const def = await this.prisma.snmpDefault.findUnique({ where: { tenantId: this.tenant.requireTenantId() } });
    return snmpStatus(def);
  }

  /** Mandanten-Standard setzen; Secrets verschluesselt. Leere Secret-Felder
   *  behalten den bestehenden Wert (Upsert mit selektivem Update). */
  async setDefault(dto: SnmpDefaultDto) {
    const tenantId = this.tenant.requireTenantId();
    const data = buildSnmpData(dto);
    await this.prisma.snmpDefault.upsert({
      where: { tenantId },
      create: { tenantId, ...data },
      update: data,
    });
    return { ...(await this.getDefault()), tenantId };
  }

  /** Mandanten-Standard entfernen. */
  async clearDefault() {
    const tenantId = this.tenant.requireTenantId();
    await this.prisma.snmpDefault.deleteMany({ where: { tenantId } });
    return { ok: true, tenantId };
  }
}

// Objekt-IDs fuer das Audit aus den Handler-Ergebnissen ableiten.
const portIdsFromConfirm = (ctx: { result: unknown }) => {
  const r = ctx.result as { localPortId?: number; remotePortId?: number } | undefined;
  return [r?.localPortId, r?.remotePortId].filter((v): v is number => v != null);
};
const portIdFromDismiss = (ctx: { result: unknown }) =>
  (ctx.result as { localPortId?: number | null } | undefined)?.localPortId ?? undefined;
const tenantIdFromResult = (ctx: { result: unknown }) => (ctx.result as { tenantId?: number } | undefined)?.tenantId;

// Audit-Objekttyp festgeschrieben (= bisher aus dem Klassennamen abgeleitet) – nicht umbenennen.
@AuditObject('Topology')
@Controller('topology')
class TopologyController {
  constructor(private readonly svc: TopologyService) {}

  @Get('links') links() {
    return this.svc.links();
  }
  @Get('drift') drift() {
    return this.svc.drift();
  }
  @Get('scans') scans() {
    return this.svc.listScans();
  }
  @Get('scan/:id') scan(@Param('id', ParseIntPipe) id: number) {
    return this.svc.getScan(id);
  }
  @Get('snmp-default') getDefault() {
    return this.svc.getDefault();
  }

  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Post('scan')
  runScan() {
    return this.svc.scan();
  }
  // Uplink uebernehmen schreibt linkedPortId auf beiden Ports -> Audit je Port.
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @AuditAction('UPDATE')
  @AuditObject('Ports', { idFrom: portIdsFromConfirm })
  @Post('links/confirm')
  confirm(@Body() dto: ConfirmLinkDto) {
    return this.svc.confirm(dto);
  }
  // Vorschlag verwerfen (nur der Vorschlag wird geloescht; Port bleibt unveraendert).
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @AuditAction('DELETE')
  @AuditObject('Ports', { idFrom: portIdFromDismiss })
  @Post('links/dismiss')
  dismiss(@Body() dto: DismissLinkDto) {
    return this.svc.dismiss(dto);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @AuditObject('SnmpDefault', { idFrom: tenantIdFromResult })
  @Put('snmp-default')
  setDefault(@Body() dto: SnmpDefaultDto) {
    return this.svc.setDefault(dto);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @AuditObject('SnmpDefault', { idFrom: tenantIdFromResult })
  @Delete('snmp-default')
  clearDefault() {
    return this.svc.clearDefault();
  }
}

@Module({
  controllers: [TopologyController],
  providers: [TopologyService],
  exports: [TopologyService],
})
export class TopologyModule {}
