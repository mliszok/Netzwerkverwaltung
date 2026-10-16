import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { derivePortStatus, portStatusSelect } from '../common/port-status/port-status.service';
import { capabilities } from '../equipment/validation';
import { MetricsService } from '../common/metrics/metrics.service';
import { ApplyConfigDto, ConfigImportDto } from './config.dto';
import { parseConfig } from './config-parser';
import { configPortKey } from './config-types';

const portSelect = {
  ...portStatusSelect,
  name: true,
  description: true,
  vlanId: true,
  updatedAt: true,
  taggedVlans: { select: { vlanId: true }, orderBy: { vlanId: 'asc' as const } },
} satisfies Prisma.PortSelect;
type PortValues = { description: string | null; mode: 'ACCESS' | 'TRUNK'; untagged: number | null; tagged: number[] };
type PortRow = {
  sourceName: string;
  line: number;
  portId: number | null;
  portName: string | null;
  skipped: boolean;
  changed: boolean;
  before?: PortValues;
  after?: PortValues;
};
type VlanRow = {
  vlanId: number;
  id: number | null;
  beforeName: string | null;
  afterName: string;
  action: 'CREATE' | 'RENAME' | 'KEEP';
};
const sha = (value: string) => createHash('sha256').update(value).digest('hex');

@Injectable()
export class ConfigImportService {
  constructor(
    private prisma: PrismaService,
    private tenant: TenantContext,
    private metrics: MetricsService,
  ) {}

  private async plan(tx: Prisma.TransactionClient, switchId: number, dto: ConfigImportDto) {
    const tenantId = this.tenant.requireTenantId();
    const node = await tx.switch.findFirst({
      where: { id: switchId, tenantId },
      select: {
        id: true,
        hostname: true,
        kind: true,
        updatedAt: true,
        equipmentProfile: { select: { type: { select: { capabilities: true, updatedAt: true } } } },
        ports: { select: portSelect, orderBy: { id: 'asc' } },
      },
    });
    if (!node) throw new NotFoundException('Netzwerkgerät nicht gefunden.');
    const vlans = await tx.vlan.findMany({ where: { tenantId }, orderBy: { id: 'asc' } });
    const parsed = parseConfig(dto.configuration, dto.format),
      errors = [...parsed.errors],
      warnings = [...parsed.warnings];
    const mapping = Object.entries(dto.portMap ?? {});
    if (
      mapping.length > 512 ||
      mapping.some(
        ([name, id]) =>
          !parsed.ports.some((port) => port.name === name) ||
          !Number.isInteger(id) ||
          id < 0 ||
          (id !== 0 && !node.ports.some((port) => port.id === id)),
      )
    )
      throw new BadRequestException('Portzuordnung ungültig. Nur Ports des ausgewählten Netzwerkgeräts verwenden.');
    const vlanCapable = node.equipmentProfile
      ? capabilities(node.equipmentProfile.type.capabilities).vlans
      : node.kind !== 'SD_RED';
    if (
      dto.includeVlans &&
      !vlanCapable &&
      (parsed.vlans.length || parsed.ports.some((port) => port.untagged !== undefined || port.tagged?.length))
    )
      errors.push({
        line: 0,
        message: 'Dieser Gerätetyp unterstützt keine VLAN-Zuordnung. VLAN-Übernahme ausschalten oder Gerätetyp prüfen.',
      });
    const used = new Set<number>(),
      portRows: PortRow[] = [],
      needed = new Map<number, string | undefined>();
    if (dto.includeVlans) for (const vlan of parsed.vlans) needed.set(vlan.vlanId, vlan.name);
    const byDbId = new Map(vlans.map((vlan) => [vlan.id, vlan.vlanId]));
    for (const source of parsed.ports) {
      const override = mapping.find(([name]) => name === source.name)?.[1];
      if (override === 0) {
        portRows.push({
          sourceName: source.name,
          line: source.line,
          portId: null,
          portName: null,
          skipped: true,
          changed: false,
        });
        continue;
      }
      const matches =
        override !== undefined
          ? node.ports.filter((port) => port.id === override)
          : node.ports.filter((port) => configPortKey(port.name) === configPortKey(source.name));
      if (matches.length !== 1 || used.has(matches[0]?.id)) {
        errors.push({
          line: source.line,
          message: `Port ${source.name}: Zielport fehlt, ist mehrdeutig oder bereits zugeordnet. Port auswählen oder ausdrücklich überspringen.`,
        });
        portRows.push({
          sourceName: source.name,
          line: source.line,
          portId: null,
          portName: null,
          skipped: false,
          changed: false,
        });
        continue;
      }
      const port = matches[0];
      used.add(port.id);
      const before: PortValues = {
        description: port.description,
        mode: port.mode,
        untagged: port.vlanId == null ? null : byDbId.get(port.vlanId)!,
        tagged: port.taggedVlans.map((item) => byDbId.get(item.vlanId)!).sort((a, b) => a - b),
      };
      const after = { ...before, tagged: [...before.tagged] };
      if (source.description !== undefined) after.description = source.description;
      if (dto.includeVlans && vlanCapable) {
        if (source.mode !== undefined) after.mode = source.mode;
        if (source.untagged !== undefined) after.untagged = source.untagged;
        if (source.tagged !== undefined)
          after.tagged = dto.replaceTaggedVlans ? source.tagged : [...new Set([...before.tagged, ...source.tagged])];
        after.tagged = after.tagged.filter((id) => id !== after.untagged).sort((a, b) => a - b);
        for (const id of [after.untagged, ...after.tagged])
          if (id != null && !needed.has(id)) needed.set(id, undefined);
      }
      portRows.push({
        sourceName: source.name,
        line: source.line,
        portId: port.id,
        portName: port.name,
        skipped: false,
        before,
        after,
        changed: JSON.stringify(before) !== JSON.stringify(after),
      });
    }
    const vlanRows: VlanRow[] = [];
    for (const [vlanId, name] of [...needed.entries()].sort(([a], [b]) => a - b)) {
      const existing = vlans.find((vlan) => vlan.vlanId === vlanId);
      if (!existing && !dto.createMissingVlans)
        errors.push({ line: 0, message: `VLAN ${vlanId} fehlt. Anlegen einschalten oder VLAN vorher anlegen.` });
      const rename = !!existing && !!name && name !== existing.name && dto.updateVlanNames;
      if (existing && name && name !== existing.name && !dto.updateVlanNames)
        warnings.push({ line: 0, message: `VLAN ${vlanId}: vorhandener Name bleibt erhalten.` });
      vlanRows.push({
        vlanId,
        id: existing?.id ?? null,
        beforeName: existing?.name ?? null,
        afterName: rename ? name! : (existing?.name ?? name ?? `VLAN ${vlanId}`),
        action: existing ? (rename ? 'RENAME' : 'KEEP') : 'CREATE',
      });
    }
    if (vlanRows.length > 512) errors.push({ line: 0, message: 'Maximal 512 VLANs pro Import.' });
    const changes =
      portRows.filter((row) => row.changed).length + vlanRows.filter((row) => row.action !== 'KEEP').length;
    const previewToken = sha(
      JSON.stringify({
        tenantId,
        userId: this.tenant.userId,
        switchId,
        node,
        vlans,
        source: sha(dto.configuration),
        format: dto.format,
        createMissingVlans: dto.createMissingVlans,
        updateVlanNames: dto.updateVlanNames,
        replaceTaggedVlans: dto.replaceTaggedVlans,
        includeVlans: dto.includeVlans,
        mapping: mapping.sort(([a], [b]) => a.localeCompare(b)),
      }),
    );
    return {
      node,
      vlans,
      response: {
        previewToken,
        canApply: !errors.length && changes > 0,
        switchId,
        hostname: node.hostname,
        ports: portRows,
        vlans: vlanRows,
        errors,
        warnings,
        changes,
      },
    };
  }

  preview(switchId: number, dto: ConfigImportDto) {
    return this.prisma.$transaction(async (tx) => (await this.plan(tx, switchId, dto)).response, {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    });
  }

  async apply(switchId: number, dto: ApplyConfigDto) {
    try {
      const response = await this.prisma.$transaction(
        async (tx) => {
          const { node, vlans, response } = await this.plan(tx, switchId, dto);
          if (response.previewToken !== dto.previewToken)
            throw new ConflictException(
              'Daten oder Importoptionen wurden geändert. Bitte eine neue Vorschau erstellen.',
            );
          if (!response.canApply)
            throw new BadRequestException('Keine gültigen Änderungen zur Übernahme vorhanden. Bitte Vorschau prüfen.');
          const tenantId = this.tenant.requireTenantId(),
            userId = this.tenant.userId;
          const vlanIds = new Map(vlans.map((vlan) => [vlan.vlanId, vlan.id]));
          const audit: Prisma.AuditLogCreateManyInput[] = [];
          for (const row of response.vlans) {
            if (row.action === 'KEEP') continue;
            const vlan =
              row.action === 'CREATE'
                ? await tx.vlan.create({ data: { tenantId, vlanId: row.vlanId, name: row.afterName } })
                : await tx.vlan.update({ where: { id: row.id! }, data: { name: row.afterName } });
            vlanIds.set(row.vlanId, vlan.id);
            audit.push({
              tenantId,
              userId,
              objectType: 'Vlans',
              objectId: String(vlan.id),
              action: row.action === 'CREATE' ? 'CREATE' : 'UPDATE',
              oldValue: row.action === 'CREATE' ? undefined : { name: row.beforeName },
              newValue: { vlanId: row.vlanId, name: row.afterName, via: 'configuration-import', format: dto.format },
            });
          }
          for (const row of response.ports.filter((row) => row.changed)) {
            const port = node.ports.find((port) => port.id === row.portId)!,
              after = row.after!;
            await tx.port.update({
              where: { id: port.id },
              data: {
                description: after.description,
                mode: after.mode,
                vlanId: after.untagged == null ? null : vlanIds.get(after.untagged)!,
                status: derivePortStatus({ ...port, mode: after.mode }),
              },
            });
            if (JSON.stringify(row.before!.tagged) !== JSON.stringify(after.tagged)) {
              await tx.portTaggedVlan.deleteMany({ where: { portId: port.id } });
              if (after.tagged.length)
                await tx.portTaggedVlan.createMany({
                  data: after.tagged.map((id) => ({ portId: port.id, vlanId: vlanIds.get(id)! })),
                });
            }
            audit.push({
              tenantId,
              userId,
              objectType: 'Ports',
              objectId: String(port.id),
              action: 'UPDATE',
              oldValue: row.before,
              newValue: { ...after, name: port.name, via: 'configuration-import', format: dto.format },
            });
          }
          if (audit.length) await tx.auditLog.createMany({ data: audit });
          return {
            appliedPorts: response.ports.filter((row) => row.changed).length,
            createdVlans: response.vlans.filter((row) => row.action === 'CREATE').length,
            renamedVlans: response.vlans.filter((row) => row.action === 'RENAME').length,
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000 },
      );
      this.metrics.inc('import_run');
      return response;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2034', 'P2002'].includes(error.code))
        throw new ConflictException('Daten wurden während des Imports geändert. Bitte die Vorschau erneut erstellen.');
      throw error;
    }
  }
}
