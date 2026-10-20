import { CallHandler, ExecutionContext, ForbiddenException, Injectable, NestInterceptor } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { from, lastValueFrom } from 'rxjs';
import type { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import { databaseContext } from '../../prisma/database-context';
import { TenantContext } from '../tenant/tenant-context.service';

const models: Record<string, string> = { sites: 'site', buildings: 'building', floors: 'floor', rooms: 'room', racks: 'rack', switches: 'switch', ports: 'port', patchpanels: 'patchPanel', outlets: 'outlet', devices: 'device', 'rack-devices': 'rackDevice', equipment: 'equipmentProfile', 'floor-plans': 'floorPlan' };
const references: Record<string, string> = { siteId: 'site', buildingId: 'building', floorId: 'floor', roomId: 'room', rackId: 'rack', switchId: 'switch', portId: 'port', switchPortId: 'port', linkedPortId: 'port', targetPortId: 'port', patchPanelId: 'patchPanel', patchPanelPortId: 'patchPanelPort', panelPortId: 'patchPanelPort', outletId: 'outlet', deviceId: 'device', replacementId: 'device', replacedById: 'device', rackDeviceId: 'rackDevice', profileId: 'equipmentProfile', endpointId: 'equipmentEndpoint', aId: 'equipmentEndpoint', bId: 'equipmentEndpoint', planId: 'floorPlan' };
const parents: Record<string, string[]> = { building: ['siteId'], floor: ['buildingId'], room: ['floorId'], rack: ['roomId'], switch: ['rackId'], port: ['switchId'], patchPanel: ['rackId'], patchPanelPort: ['patchPanelId'], outlet: ['roomId'], device: ['roomId', 'rackId'], rackDevice: ['rackId'], floorPlan: ['floorId'], equipmentProfile: ['switchId', 'deviceId', 'rackDeviceId', 'rackId', 'roomId'], equipmentEndpoint: ['profileId'], equipmentConnection: ['aId', 'bId'] };
/** Fail closed for tenant-wide administration. Entire scoped mutation uses one serializable transaction. */
@Injectable()
export class SiteScopeInterceptor implements NestInterceptor {
  constructor(private prisma: PrismaService, private tenant: TenantContext) {}
  intercept(context: ExecutionContext, next: CallHandler) {
    const request = context.switchToHttp().getRequest<Request & { user?: { id: number; role: Role } }>();
    if (request.user?.role !== Role.SITE_ADMIN || ['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return next.handle();
    const segments = request.path.replace(/^\/api\//, '').split('/'), root = segments[0];
    // These routes manage the actor's own account, preferences or proposals. Replayed documentation writes are checked again.
    if (['auth', 'change-requests', 'saved-views'].includes(root) || root === 'users' && segments[1] === 'me') return next.handle();
    const allowed = root in models || root === 'resources' || root === 'import' && segments[1] === 'switches';
    if (!allowed || root === 'sites' && request.method === 'POST' || segments.includes('convert') || segments.includes('snmp') || segments.includes('profile')) throw new ForbiddenException('Diese mandantenweite Aktion benötigt einen Administrator.');
    return from(this.prisma.$transaction(async transaction => {
      const user = await transaction.user.findUniqueOrThrow({ where: { id: request.user!.id }, select: { managedSiteIds: true } });
      const tenantId = this.tenant.requireTenantId(), owned = new Set(user.managedSiteIds), visited = new Set<string>(), records = new Map<string, Record<string, unknown>>();
      let anchors = 0, validation: Promise<void> | undefined;
      const check = async (model: string, id: unknown): Promise<void> => {
        if (!Number.isSafeInteger(id) || Number(id) < 1) throw new ForbiddenException('Ungültiges Standortobjekt.');
        const key = `${model}:${id}`; if (visited.has(key)) return; visited.add(key);
        const delegate = (transaction as unknown as Record<string, { findUnique: (args: unknown) => Promise<Record<string, unknown> | null> }>)[model];
        const row = await delegate.findUnique({ where: { id } });
        if (!row || row.tenantId !== undefined && row.tenantId !== tenantId) throw new ForbiddenException('Kein Zugriff auf dieses Standortobjekt.');
        records.set(key, row);
        if (model === 'site') { if (!owned.has(Number(id))) throw new ForbiddenException('Standort ist dieser Verwaltung nicht zugewiesen.'); anchors++; return; }
        const locations = (parents[model] ?? []).filter(field => row[field] != null);
        if (!locations.length) throw new ForbiddenException('Objekte ohne eindeutigen Standort benötigen einen Administrator.');
        for (const field of locations) await check(references[field], row[field]);
        // Existing remote cable endpoints matter when clearing or moving a connection, too.
        if (model === 'port') {
          if (row.patchPanelPortId) await check('patchPanelPort', row.patchPanelPortId);
          if (row.linkedPortId) await check('port', row.linkedPortId);
          const reverse = await transaction.port.findFirst({ where: { linkedPortId: Number(id) }, select: { id: true } });
          if (reverse) await check('port', reverse.id);
          const endpoint = await transaction.device.findFirst({ where: { portId: Number(id) }, select: { id: true } });
          if (endpoint) await check('device', endpoint.id);
        }
        if (model === 'patchPanelPort') {
          if (row.outletId) await check('outlet', row.outletId);
          if (row.linkedPanelPortId) await check('patchPanelPort', row.linkedPanelPortId);
          const reverse = await transaction.patchPanelPort.findFirst({ where: { linkedPanelPortId: Number(id) }, select: { id: true } });
          if (reverse) await check('patchPanelPort', reverse.id);
          const port = await transaction.port.findFirst({ where: { patchPanelPortId: Number(id) }, select: { id: true } });
          if (port) await check('port', port.id);
        }
        if (model === 'device') { if (row.outletId) await check('outlet', row.outletId); if (row.portId) await check('port', row.portId); }
        if (model === 'outlet') {
          for (const device of await transaction.device.findMany({ where: { outletId: Number(id) }, select: { id: true } })) await check('device', device.id);
          const port = await transaction.patchPanelPort.findFirst({ where: { outletId: Number(id) }, select: { id: true } });
          if (port) await check('patchPanelPort', port.id);
        }
      };
      const validate = async () => {
        // Multer fills the body after global interceptors. Do not validate an incomplete upload.
        if (request.is('multipart/form-data') && request.body === undefined) return;
        return validation ??= (async () => {
          let model = models[root], routeId: unknown = /^\d+$/.test(segments[1] ?? '') ? Number(segments[1]) : undefined;
          if (root === 'patchpanels' && segments[1] === 'ports') { model = 'patchPanelPort'; routeId = Number(segments[2]); }
          if (root === 'equipment' && segments[1] === 'connections') { model = 'equipmentConnection'; routeId = segments[2] ? Number(segments[2]) : undefined; }
          if (root === 'import') { model = 'switch'; routeId = Number(segments[2]); }
          if (root === 'resources') {
            const resourceModels: Record<string, string> = { room: 'room', rack: 'rack', switch: 'switch', rackdevice: 'rackDevice', device: 'device', outlet: 'outlet', patchpanel: 'patchPanel', panelport: 'patchPanelPort', port: 'port' };
            model = resourceModels[segments[1]]; routeId = Number(segments[2]);
            if (!model) throw new ForbiddenException('Diese Zusatzdaten benötigen einen Administrator.');
          }
          if (routeId !== undefined) await check(model, routeId);
          if (segments.includes('remove-from-rack') && !records.get(`${model}:${routeId}`)?.roomId) throw new ForbiddenException('Das Entfernen der letzten Standortzuordnung benötigt einen Administrator.');
          const inspect = async (value: unknown, key = ''): Promise<void> => {
            if (value == null) return;
            if (Array.isArray(value)) { for (const item of value) await inspect(item, key === 'ids' ? 'id' : key.endsWith('Ids') ? key.slice(0, -1) : key); return; }
            if (typeof value === 'object') {
              const entry = value as Record<string, unknown>;
              if (typeof entry.kind === 'string' && entry.id !== undefined) {
                const referenceModel = ({ room: 'room', rack: 'rack', switch: 'switch', device: 'device', rackdevice: 'rackDevice', equipment: 'equipmentProfile' } as Record<string, string>)[entry.kind];
                if (!referenceModel) throw new ForbiddenException('Unbekannter Objektverweis.');
                await check(referenceModel, entry.id);
                for (const [name, item] of Object.entries(entry)) if (!['kind', 'id'].includes(name)) await inspect(item, name);
                return;
              }
              const locationKeys = ['siteId', 'buildingId', 'floorId', 'roomId', 'rackId'];
              if (locationKeys.some(field => entry[field] === null)) {
                const effective = { ...(value === request.body ? records.get(`${model}:${routeId}`) : {}), ...entry };
                if (!locationKeys.some(field => Number.isSafeInteger(effective[field]) && Number(effective[field]) > 0)) throw new ForbiddenException('Das Entfernen der letzten Standortzuordnung benötigt einen Administrator.');
              }
              if (root === 'racks' && segments[2] === 'layout' && typeof entry.type === 'string' && entry.id !== undefined) {
                const layoutModel = ({ switch: 'switch', device: 'device', patchpanel: 'patchPanel', rackdevice: 'rackDevice' } as Record<string, string>)[entry.type];
                if (!layoutModel) throw new ForbiddenException('Unbekannter Rackeinbau.'); await check(layoutModel, entry.id); return;
              }
              for (const [name, item] of Object.entries(value)) await inspect(item, name); return;
            }
            if (references[key]) await check(root === 'patchpanels' && segments.includes('panel-link') && key === 'targetPortId' ? 'patchPanelPort' : references[key], typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value);
            else if (key === 'id' && model) await check(model, value);
            // Tenant-wide reference data may be used but never edited through this role.
            else if (['vlanId', 'typeId', 'equipmentTypeId', 'categoryId', 'reservationId'].includes(key)) {
              const table = key === 'vlanId' ? 'vlan' : key === 'categoryId' ? 'rackDeviceCategory' : key === 'reservationId' ? 'ipReservation' : 'equipmentTypeDefinition';
              const row = await (transaction as unknown as Record<string, { findFirst: (args: unknown) => Promise<unknown> }>)[table].findFirst({ where: { id: value, tenantId }, select: { id: true } });
              if (!row || key === 'reservationId') throw new ForbiddenException('Diese Referenz benötigt einen Administrator.');
            }
          };
          await inspect(request.body ?? {});
          if (!anchors) throw new ForbiddenException('Eine Zuordnung zu einem verwalteten Standort ist erforderlich.');
        })();
      };
      return databaseContext.run({ transaction, validate }, async () => { const result = await lastValueFrom(next.handle()); await validate(); if (!validation) throw new ForbiddenException('Standortprüfung konnte nicht abgeschlossen werden.'); return result; });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 120000 }));
  }
}
