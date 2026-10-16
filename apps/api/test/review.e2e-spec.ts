import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import * as bcrypt from 'bcryptjs';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { TenantContext } from '../src/common/tenant/tenant-context.service';
import { TenantContextMiddleware } from '../src/common/tenant/tenant-context.middleware';
import { totp } from '../src/auth/totp';
import { BackupService } from '../src/backup/backup.module';
import * as discovery from '../src/topology/neighbor-discovery';
describe('Project review regressions', () => {
  let app: INestApplication, db: PrismaService, tenant: number, other: number, room: number, rack: number, outlet: number, panelPort: number, switchId: number;
  let ports: number[], admin: string, technician: string, reader: string;
  const suffix = Date.now().toString();
  const api = (method: 'get' | 'post' | 'patch' | 'put' | 'delete', path: string, body?: unknown, token = admin, tenantId = tenant) => {
    const req = request(app.getHttpServer())[method]('/api' + path).set('Authorization', 'Bearer ' + token).set('X-Tenant-Id', String(tenantId));
    return body === undefined ? req : req.send(body as object);
  };
  beforeAll(async () => {
    if (!/^\/netzwerkverwaltung_test(?:_|$)/.test(new URL(process.env.DATABASE_URL ?? '').pathname)) throw new Error('Review tests require a dedicated test database.');
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication(); app.setGlobalPrefix('api'); app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    const middleware = new TenantContextMiddleware(module.get(TenantContext)); app.use(middleware.use.bind(middleware)); await app.init(); db = module.get(PrismaService);
    tenant = (await db.tenant.create({ data: { name: 'Review ' + suffix, patchPlanningEnabled: true } })).id;
    other = (await db.tenant.create({ data: { name: 'Review other ' + suffix } })).id;
    for (const [role, prefix] of [['ADMIN', 'admin'], ['TECHNICIAN', 'tech'], ['READER', 'reader']] as const) {
      const email = prefix + suffix + '@review.test';
      await db.user.create({ data: { email, name: prefix, role, passwordHash: await bcrypt.hash('Review123!', 10), tenants: { create: { tenantId: tenant } } } });
      const res = await request(app.getHttpServer()).post('/api/auth/login').send({ email, password: 'Review123!' }).expect(200);
      if (role === 'ADMIN') admin = res.body.accessToken; else if (role === 'TECHNICIAN') technician = res.body.accessToken; else reader = res.body.accessToken;
    }
    const site = await db.site.create({ data: { tenantId: tenant, name: 'Site' } });
    const building = await db.building.create({ data: { tenantId: tenant, siteId: site.id, name: 'Building' } });
    const floor = await db.floor.create({ data: { tenantId: tenant, buildingId: building.id, name: 'EG' } });
    room = (await db.room.create({ data: { tenantId: tenant, floorId: floor.id, name: 'Room' } })).id;
    rack = (await db.rack.create({ data: { tenantId: tenant, roomId: room, name: 'Rack' } })).id;
    outlet = (await db.outlet.create({ data: { tenantId: tenant, roomId: room, label: 'D01' } })).id;
    const sw = await api('post', '/switches', { hostname: 'SameName', rackId: rack, rackPosition: 40, portCount: 4 }).expect(201);
    switchId = sw.body.id; ports = (await api('get', '/ports?switchId=' + switchId).expect(200)).body.map((p: { id: number }) => p.id);
    const pp = await api('post', '/patchpanels', { name: 'SameName', rackId: rack, rackPosition: 20, portCount: 4 }).expect(201);
    const detail = await api('get', '/patchpanels/' + pp.body.id).expect(200); panelPort = detail.body.ports[0].id;
    await api('patch', '/patchpanels/ports/' + panelPort + '/link', { outletId: outlet }).expect(200);
  }, 60000);
  afterAll(async () => { if (app) await app.close(); });

  it('scans CDP read-only, preserves provenance on confirmation and never infers missing uplinks from partial scans', async () => {
    const a = (await api('post', '/switches', { hostname: 'CDP A ' + suffix, managementIp: '192.0.2.60', portCount: 2 }).expect(201)).body;
    const b = (await api('post', '/switches', { hostname: 'CDP B ' + suffix, managementIp: '192.0.2.61', portCount: 2 }).expect(201)).body;
    await api('put', '/topology/snmp-default', { version: 'v2c', community: 'test-only' }).expect(200);
    const mock = jest.spyOn(discovery, 'discoverNeighbors').mockImplementation(async target => ({
      complete: true, errors: [], neighbors: target.host === '192.0.2.60' ? [{
        localPortNum: 101, localPortName: 'GigabitEthernet1/0/1', remotePortId: 'GigabitEthernet1/0/2',
        remoteSysName: b.hostname, remoteMgmtIp: '192.0.2.61', source: 'CDP',
      }] : [],
    }));
    const scan = async () => {
      const started = (await api('post', '/topology/scan', {}).expect(201)).body;
      for (let i = 0; i < 100; i++) {
        const result = (await api('get', `/topology/scan/${started.id}`).expect(200)).body;
        if (result.status !== 'RUNNING') return result;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      throw new Error('Mock topology scan did not finish');
    };
    try {
      await api('post', '/topology/scan', {}, reader).expect(403);
      const found = await scan();
      expect(found).toMatchObject({ status: 'DONE', source: 'LLDP_CDP_SNMP', summary: { switchesScanned: 2, linksFound: 1 } });
      expect(found.links[0]).toMatchObject({ source: 'CDP', localPortId: a.ports[0].id, matchedSwitchId: b.id, reviewState: 'PENDING' });
      expect((await db.port.findUniqueOrThrow({ where: { id: a.ports[0].id } })).linkedPortId).toBeNull();
      await api('get', `/topology/scan/${found.id}`, undefined, admin, other).expect(404);
      await api('post', '/topology/links/confirm', { neighborLinkId: found.links[0].id }, reader).expect(403);
      const ambiguous = await db.port.create({ data: { switchId: b.id, name: 'GigabitEthernet1/0/2' } });
      await api('post', '/topology/links/confirm', { neighborLinkId: found.links[0].id }).expect(400);
      expect((await db.port.findUniqueOrThrow({ where: { id: a.ports[0].id } })).linkedPortId).toBeNull();
      await db.port.delete({ where: { id: ambiguous.id } });
      await api('post', '/topology/links/confirm', { neighborLinkId: found.links[0].id }).expect(201);
      const linked = await db.port.findMany({ where: { id: { in: [a.ports[0].id, b.ports[1].id] } } });
      expect(linked.every(port => port.linkDiscoverySource === 'CDP' && port.status === 'UPLINK')).toBe(true);
      expect(await db.auditLog.count({ where: { objectType: 'Ports', objectId: { in: linked.map(port => String(port.id)) }, action: 'UPDATE' } })).toBe(2);
      expect((await api('get', '/topology/links').expect(200)).body.edges).toContainEqual(expect.objectContaining({ source: 'CDP' }));
      expect((await scan()).links[0].reviewState).toBe('CONFIRMED');

      mock.mockResolvedValue({ neighbors: [], complete: false, errors: ['LLDP: timeout'] });
      const partial = await scan();
      expect(partial).toMatchObject({ status: 'DONE', summary: { switchesScanned: 2, successfulSwitchIds: [] } });
      const drift = (await api('get', '/topology/drift').expect(200)).body;
      expect(drift.missing).toEqual([]);
      expect(drift.coverage.uncoveredUplinks).toBeGreaterThanOrEqual(1);
      expect(drift.coverage.errors).toHaveLength(2);
      expect((await db.port.findUniqueOrThrow({ where: { id: a.ports[0].id } })).linkedPortId).toBe(b.ports[1].id);
      mock.mockRejectedValue(new Error('LLDP: timeout; CDP: timeout'));
      expect((await scan()).status).toBe('FAILED');
    } finally {
      mock.mockRestore();
      await db.switch.deleteMany({ where: { id: { in: [a.id, b.id] } } });
      await db.snmpDefault.deleteMany({ where: { tenantId: tenant } });
    }
  }, 30000);

  it('validates nested switch port rows and audits only applied rows under the existing object type', async () => {
    const sw = (await api('post', '/switches', { hostname: 'Port row audit ' + suffix, portCount: 2 }).expect(201)).body;
    const port = sw.ports[0];
    const route = `/switches/${sw.id}/ports`;
    const payload = { items: [{ id: port.id, description: 'Updated via table' }] };
    const logs = () => db.auditLog.findMany({ where: { objectType: 'Ports', objectId: String(port.id), action: 'UPDATE' } });
    for (const items of [[], [{ id: 'invalid' }], [{ id: port.id, mode: 'INVALID' }], [{ id: port.id, unexpected: true }]]) {
      await api('patch', route, { items }).expect(400);
    }
    await api('patch', route, payload, reader).expect(403);
    await api('patch', route, { ...payload, dryRun: true }, technician).expect(200)
      .expect(({ body }) => expect(body.applied).toBe(0));
    expect((await db.port.findUniqueOrThrow({ where: { id: port.id } })).description).toBeNull();
    expect(await logs()).toHaveLength(0);
    await api('patch', route, payload, technician).expect(200)
      .expect(({ body }) => expect(body.applied).toBe(1));
    expect((await db.port.findUniqueOrThrow({ where: { id: port.id } })).description).toBe('Updated via table');
    const written = await logs();
    expect(written).toHaveLength(1);
    expect(written[0].newValue).toEqual({ viaSwitchId: sw.id, items: payload.items });
    expect((await api('get', `/audit/object?objectType=Ports&objectId=${port.id}`).expect(200)).body).toHaveLength(1);
  });

  it('validates nested panel outlet assignments and keeps dry runs free of writes and audit entries', async () => {
    await api('post', '/patchpanels', { name: 'Invalid nested panel', outlets: [{ portNumber: 'invalid' }] }).expect(400);
    const panel = (await api('post', '/patchpanels', { name: 'Assigned panel', portCount: 1 }).expect(201)).body;
    const route = `/patchpanels/${panel.id}/assign-outlets`;
    const payload = { items: [{ number: 1, newOutlet: { label: 'Nested assignment ' + suffix, roomId: room } }] };
    const logs = () => db.auditLog.findMany({ where: { objectType: 'PatchPanels', objectId: String(panel.id), action: 'UPDATE' } });
    for (const newOutlet of [{ label: 5, roomId: room }, { label: 'Invalid', roomId: 'invalid' }, { label: 'Invalid', roomId: room, unexpected: true }]) {
      await api('post', route, { items: [{ number: 1, newOutlet }] }).expect(400);
    }
    await api('post', route, payload, reader).expect(403);
    await api('post', route, { ...payload, dryRun: true }, technician).expect(200)
      .expect(({ body }) => expect(body.applied).toBe(0));
    expect(await db.outlet.count({ where: { tenantId: tenant, label: payload.items[0].newOutlet.label } })).toBe(0);
    expect(await logs()).toHaveLength(0);
    await api('post', route, payload, technician).expect(200)
      .expect(({ body }) => expect(body.applied).toBe(1));
    const linked = (await api('get', `/patchpanels/${panel.id}`).expect(200)).body.ports[0].outlet;
    expect(linked).toMatchObject({ label: payload.items[0].newOutlet.label, roomId: room });
    expect(await logs()).toHaveLength(1);
  });

  it('retains bulk patch permissions and separate port and panel audit entries', async () => {
    const sw = (await api('post', '/switches', { hostname: 'Bulk patch audit ' + suffix, portCount: 1 }).expect(201)).body;
    const panel = (await api('post', '/patchpanels', { name: 'Bulk patch audit', portCount: 1 }).expect(201)).body;
    const route = `/patchpanels/${panel.id}/bulk-patch`;
    const payload = { switchId: sw.id, panelPortFrom: 1, panelPortTo: 1, switchPortStart: 1 };
    const logs = () => db.auditLog.findMany({ where: { objectType: 'PatchPanels', objectId: String(panel.id), action: 'UPDATE' } });
    await api('post', route, payload, reader).expect(403);
    await api('post', route, { ...payload, dryRun: true }, technician).expect(200)
      .expect(({ body }) => expect(body.applied).toBe(0));
    expect((await db.port.findUniqueOrThrow({ where: { id: sw.ports[0].id } })).patchPanelPortId).toBeNull();
    expect(await logs()).toHaveLength(0);
    await api('post', route, payload, technician).expect(200)
      .expect(({ body }) => expect(body.applied).toBe(1));
    expect(await logs()).toHaveLength(1);
    expect(await db.auditLog.count({ where: { objectType: 'Port', objectId: String(sw.ports[0].id), action: 'UPDATE' } })).toBe(1);
    expect((await api('get', `/switches/${sw.id}`).expect(200)).body.ports[0].patchPanelPort.patchPanel.id).toBe(panel.id);
  });

  it.each([
    ['racks', 'name', 'Racks'], ['patchpanels', 'name', 'PatchPanels'], ['outlets', 'label', 'Outlets'],
  ])('bulk metadata for %s is atomic, tenant-scoped and audited', async (route, nameKey, objectType) => {
    const first = (await api('post', '/' + route, { [nameKey]: 'Bulk first ' + route, description: 'First' }).expect(201)).body;
    const second = (await api('post', '/' + route, { [nameKey]: 'Bulk second ' + route, description: 'Second' }).expect(201)).body;
    const foreign = (await api('post', '/' + route, { [nameKey]: 'Foreign ' + route }, admin, other).expect(201)).body;
    const ids = [first.id, second.id];
    const previousLogIds = (await db.auditLog.findMany({ where: { tenantId: tenant, objectType, objectId: { in: ids.map(String) }, action: 'UPDATE' }, select: { id: true } })).map(log => log.id);
    await api('patch', '/' + route + '/bulk', { ids, data: { description: '  Shared  ' } }, technician).expect(200).expect(({ body }) => expect(body).toEqual({ updated: 2, ids }));
    for (const id of ids) expect((await api('get', '/' + route + '/' + id).expect(200)).body.description).toBe('Shared');
    const logs = await db.auditLog.findMany({ where: { tenantId: tenant, objectType, objectId: { in: ids.map(String) }, action: 'UPDATE', id: { notIn: previousLogIds } } });
    expect(logs.map(log => log.objectId).sort()).toEqual(ids.map(String).sort());
    expect(logs.every(log => (log.newValue as { description?: string }).description === '  Shared  ')).toBe(true);
    await api('patch', '/' + route + '/bulk', { ids: [first.id, foreign.id], data: { description: 'Must rollback' } }).expect(404);
    await api('patch', '/' + route + '/bulk', { ids: [first.id, 2147483647], data: { description: 'Must rollback' } }).expect(404);
    expect((await api('get', '/' + route + '/' + first.id).expect(200)).body.description).toBe('Shared');
    await api('patch', '/' + route + '/bulk', { ids, data: { description: null } }, reader).expect(403);
    await request(app.getHttpServer()).patch('/api/' + route + '/bulk').send({ ids, data: { description: null } }).expect(401);
    for (const payload of [{ ids: [], data: { description: null } }, { ids: [first.id, first.id], data: { description: null } }, { ids, data: {} }, { ids }, { ids, data: null }, { ids, data: { rackId: rack } }, { ids, data: { description: 5 } }, { ids: [0], data: { description: null } }, { ids: Array.from({ length: 501 }, (_, i) => i + 1), data: { description: null } }]) {
      await api('patch', '/' + route + '/bulk', payload).expect(400);
    }
    await api('patch', '/' + route + '/bulk', { ids, data: { description: '' } }).expect(200);
    for (const id of ids) expect((await api('get', '/' + route + '/' + id).expect(200)).body.description).toBeNull();
  });

  it('bulk outlet status preserves room, device and patch wiring and omitted descriptions', async () => {
    const before = await db.outlet.findUniqueOrThrow({ where: { id: outlet }, include: { patchPanelPort: true, devices: true } });
    await api('patch', '/outlets/bulk', { ids: [outlet], data: { defective: true } }).expect(200);
    const after = await db.outlet.findUniqueOrThrow({ where: { id: outlet }, include: { patchPanelPort: true, devices: true } });
    expect(after.defective).toBe(true);
    expect(after.roomId).toBe(before.roomId); expect(after.description).toBe(before.description);
    expect(after.patchPanelPort).toEqual(before.patchPanelPort); expect(after.devices).toEqual(before.devices);
    await api('patch', '/outlets/bulk', { ids: [outlet], data: { defective: null } }).expect(400);
    await api('patch', '/outlets/bulk', { ids: [outlet], data: { defective: 'false' } }).expect(400);
    await api('patch', '/outlets/bulk', { ids: [outlet], data: { defective: false } }).expect(200);
    expect((await db.outlet.findUniqueOrThrow({ where: { id: outlet } })).defective).toBe(false);
  });

  it('evaluates wiring consistently in port, switch, rack and device responses without depending on cached port status', async () => {
    const r = (await api('post', '/racks', { name: 'Connection states', roomId: room }).expect(201)).body;
    const sw = (await api('post', '/switches', { hostname: 'Connection states ' + suffix, rackId: r.id, portCount: 2 }).expect(201)).body;
    const panel = (await api('post', '/patchpanels', { name: 'Connection routes', rackId: r.id, portCount: 2 }).expect(201)).body;
    const pid = sw.ports[0].id, near = panel.ports[0].id, far = panel.ports[1].id;
    const dose = (await api('post', '/outlets', { label: 'Connection outlet', roomId: room }).expect(201)).body.id;
    const check = async (state: string) => {
      expect((await api('get', '/ports/' + pid).expect(200)).body.connectionStatus.state).toBe(state);
      const switchDetail = (await api('get', '/switches/' + sw.id).expect(200)).body;
      expect(switchDetail.ports[0].connectionStatus.state).toBe(state);
      expect(switchDetail.connectionSummary[state]).toBe(state === 'FREE' ? 2 : 1);
      expect((await api('get', '/switches').expect(200)).body.find((node: { id: number }) => node.id === sw.id).connectionSummary).toEqual(switchDetail.connectionSummary);
      expect((await api('get', '/racks/' + r.id).expect(200)).body.switches[0].connectionSummary).toEqual(switchDetail.connectionSummary);
      expect((await api('get', '/racks').expect(200)).body.find((rack: { id: number }) => rack.id === r.id).connectionSummary).toEqual(switchDetail.connectionSummary);
      if (state !== 'FREE') expect((await api('get', '/patchpanels/' + panel.id).expect(200)).body.ports[0].connectionStatus.state).toBe(state);
      if (['PATCHED', 'CONNECTED', 'ERROR'].includes(state)) expect((await api('get', '/outlets/' + dose).expect(200)).body.connectionStatus.state).toBe(state);
    };
    await check('FREE');
    await api('patch', '/ports/' + pid, { patchPanelPortId: near }).expect(200); await check('INCOMPLETE');
    expect((await api('get', '/export/switches/' + sw.id + '/ports?format=csv').expect(200)).text).toContain('Strecke unvollständig');
    // Incoming-only link: inverse relations must work just as well as outgoing links.
    await db.patchPanelPort.update({ where: { id: far }, data: { linkedPanelPortId: near, outletId: dose } });
    await check('PATCHED');
    const device = (await api('post', '/devices', { name: 'Connection endpoint', outletId: dose, status: 'MAINTENANCE' }).expect(201)).body;
    await check('CONNECTED');
    expect(device.connectionStatus.state).toBe('CONNECTED'); expect(device.status).toBe('MAINTENANCE');
    expect(device.connectionPorts.map((port: { id: number }) => port.id)).toEqual([pid]);
    expect((await api('get', '/devices').expect(200)).body.find((item: { id: number }) => item.id === device.id).connectionStatus).toEqual(device.connectionStatus);
    await api('patch', '/outlets/bulk', { ids: [dose], data: { defective: true } }).expect(200); await check('ERROR');
    expect((await api('get', '/devices/' + device.id).expect(200)).body.connectionStatus.state).toBe('ERROR');
    await api('patch', '/outlets/bulk', { ids: [dose], data: { defective: false } }).expect(200);
    await api('patch', '/ports/' + pid, { patchPanelPortId: null }).expect(200);
    expect((await api('get', '/devices/' + device.id).expect(200)).body.connectionStatus.state).toBe('INCOMPLETE');
  });

  it('persists cable expectations separately from lifecycle, validates them, and includes them in restore', async () => {
    const sw = (await api('post', '/switches', { hostname: 'Direct connection ' + suffix, portCount: 1 }).expect(201)).body;
    const wired = (await api('post', '/devices', { name: 'Direct server', type: 'SERVER', status: 'MAINTENANCE', portId: sw.ports[0].id }).expect(201)).body;
    expect(wired.connectionStatus.state).toBe('CONNECTED'); expect(wired.status).toBe('MAINTENANCE');
    await api('patch', '/devices/' + wired.id, { wiredConnectionExpected: false }).expect(200);
    expect((await api('get', '/devices/' + wired.id).expect(200)).body.connectionStatus.state).toBe('CONNECTED');
    const wireless = (await api('post', '/devices', { name: 'Wireless endpoint ' + suffix, wiredConnectionExpected: false }).expect(201)).body;
    expect(wireless.connectionStatus.state).toBe('NOT_REQUIRED'); expect(wireless.status).toBe('ACTIVE');
    for (const value of [null, 'false', 0]) await api('patch', '/devices/' + wireless.id, { wiredConnectionExpected: value }).expect(400);
    await api('patch', '/devices/' + wireless.id, { wiredConnectionExpected: true }, reader).expect(403);
    await api('get', '/devices/' + wireless.id, undefined, admin, other).expect(404);
    const backup = app.get(BackupService), doc = await backup.export(tenant);
    const restored = await backup.import({ doc, photos: [], notes: [] });
    expect((await db.device.findFirstOrThrow({ where: { tenantId: restored.tenantId, name: wireless.name } })).wiredConnectionExpected).toBe(false);
  });

  it('distinguishes empty patches, shared devices, remote outlets and direct uplinks', async () => {
    const node = (await api('post', '/switches', { hostname: 'Patched status ' + suffix, rackId: rack, portCount: 2 }).expect(201)).body;
    const pid = node.ports[0].id;
    const panel = (await api('post', '/patchpanels', { name: 'Patched status panel', rackId: rack, portCount: 2 }).expect(201)).body;
    const near = panel.ports[0].id, far = panel.ports[1].id;
    const dose = (await api('post', '/outlets', { label: 'Patched status outlet', roomId: room }).expect(201)).body.id;
    const status = async () => (await api('get', '/ports/' + pid).expect(200)).body.status;
    expect(await status()).toBe('FREE');
    await api('patch', '/ports/' + pid, { patchPanelPortId: near }).expect(200); expect(await status()).toBe('PATCHED');
    await api('patch', '/patchpanels/ports/' + near + '/link', { outletId: dose }).expect(200); expect(await status()).toBe('PATCHED');
    const backup = app.get(BackupService), legacy = await backup.export(tenant);
    legacy.ports.find(p => p.id === pid)!.status = 'FREE';
    const restored = await backup.import({ doc: legacy, photos: [], notes: [] });
    const restoredNode = await db.switch.findFirstOrThrow({ where: { tenantId: restored.tenantId, hostname: node.hostname }, include: { ports: true } });
    expect(restoredNode.ports.find(p => p.name === node.ports[0].name)!.status).toBe('PATCHED');
    const phone = (await api('post', '/devices', { name: 'Patched shared phone', type: 'PHONE', outletId: dose }).expect(201)).body.id;
    const pc = (await api('post', '/devices', { name: 'Patched shared PC', outletId: dose }).expect(201)).body.id;
    expect(await status()).toBe('ACTIVE');
    await api('delete', '/devices/' + phone).expect(200); expect(await status()).toBe('ACTIVE');
    await api('patch', '/ports/' + pid, { patchPanelPortId: null }).expect(200); expect(await status()).toBe('FREE');
    const intact = await db.patchPanelPort.findUniqueOrThrow({ where: { id: near } }); expect(intact.outletId).toBe(dose);
    expect((await db.device.findUniqueOrThrow({ where: { id: pc } })).outletId).toBe(dose);
    await api('delete', '/devices/' + pc).expect(200);
    await api('patch', '/patchpanels/ports/' + near + '/link', { outletId: null }).expect(200);
    // Legacy/imported one-way panel links must also propagate outlet changes.
    await db.patchPanelPort.update({ where: { id: near }, data: { linkedPanelPortId: far } });
    await db.patchPanelPort.update({ where: { id: far }, data: { outletId: dose } });
    await api('patch', '/ports/' + pid, { patchPanelPortId: near }).expect(200); expect(await status()).toBe('PATCHED');
    const remote = (await api('post', '/devices', { name: 'Patched far-end PC', outletId: dose }).expect(201)).body.id;
    expect(await status()).toBe('ACTIVE');
    await api('delete', '/devices/' + remote).expect(200); expect(await status()).toBe('PATCHED');
    await api('delete', '/outlets/' + dose).expect(200); expect(await status()).toBe('PATCHED');
    await api('delete', '/patchpanels/' + panel.id).expect(200); expect(await status()).toBe('FREE');
    const peer = (await api('post', '/switches', { hostname: 'Patched status peer ' + suffix, portCount: 1 }).expect(201)).body;
    await api('patch', '/ports/' + pid + '/direct-link', { targetPortId: peer.ports[0].id }).expect(200); expect(await status()).toBe('UPLINK');
    await api('patch', '/ports/' + pid + '/direct-link', { targetPortId: null }).expect(200); expect(await status()).toBe('FREE');
  });
  it('atomically consumes reservations for technicians and rejects mismatched addresses', async () => {
    const reservation = await db.ipReservation.create({ data: { tenantId: tenant, ipAddress: '10.95.0.10' } });
    await api('post', '/devices', { name: 'Wrong IP', reservationId: reservation.id, ipAddress: '10.95.0.11' }, technician).expect(409);
    expect(await db.ipReservation.count({ where: { id: reservation.id } })).toBe(1);
    const created = await api('post', '/devices', { name: 'Reserved', reservationId: reservation.id, ipAddress: reservation.ipAddress }, technician).expect(201);
    expect(created.body.ipAddress).toBe(reservation.ipAddress); expect(await db.ipReservation.count({ where: { id: reservation.id } })).toBe(0);
    await api('post', '/devices', { name: 'Duplicate', reservationId: reservation.id, ipAddress: reservation.ipAddress }, technician).expect(404);
  });
  it('protects allocation against competing patch/device writes', async () => {
    const results = await Promise.all([api('post', '/devices', { name: 'Race device', portId: ports[0] }), api('patch', '/ports/' + ports[0], { patchPanelPortId: panelPort })]);
    expect(results.filter(res => res.status < 300)).toHaveLength(1);
    const rejected = results.find(res => res.status >= 300)!;
    // If the device commits before the patch request reads the port, the
    // existing precheck rejects the occupied port with 400. Overlapping
    // transactions instead return 409. Neither ordering may double-allocate.
    if (rejected.status === 400) {
      expect(results[0].status).toBe(201);
      expect(results[1].status).toBe(400);
      expect(rejected.body.message).toContain('direkt angeschlossen');
    } else {
      expect(rejected.status).toBe(409);
    }
    const final = await db.port.findUniqueOrThrow({ where: { id: ports[0] }, include: { device: true } });
    if (results[0].status === 201) {
      expect(final.device?.id).toBe(results[0].body.id);
      expect(final.patchPanelPortId).toBeNull();
    } else {
      expect(final.patchPanelPortId).toBe(panelPort);
      expect(final.device).toBeNull();
    }
  });
  it('matches duplicate-row import previews with real updates', async () => {
    const body = { csv: 'name;type;serialNumber\nPreview A;PC;REVIEW-DUP\nPreview B;PC;REVIEW-DUP', updateExisting: true, allowMissingRoom: true };
    const preview = await api('post', '/import/devices', { ...body, dryRun: true }).expect(201);
    const real = await api('post', '/import/devices', body).expect(201);
    for (const key of ['created', 'updated', 'skipped', 'errors']) expect(preview.body[key]).toEqual(real.body[key]);
    expect(await db.device.count({ where: { tenantId: tenant, serialNumber: 'REVIEW-DUP' } })).toBe(1);
  });
  it('rejects stale edits and inconsistent outlet rooms; replaces without partial side effects', async () => {
    const original = await api('post', '/devices', { name: 'Original', outletId: outlet, ipAddress: '10.95.0.20' }).expect(201);
    const first = await api('patch', '/devices/' + original.body.id, { name: 'First', expectedUpdatedAt: original.body.updatedAt }).expect(200);
    await api('patch', '/devices/' + original.body.id, { name: 'Stale', expectedUpdatedAt: original.body.updatedAt }).expect(409);
    await api('patch', '/devices/' + original.body.id, { roomId: null }).expect(409);
    const replacement = await api('post', '/devices', { name: 'Replacement', ipAddress: '10.95.0.21' }).expect(201);
    await api('post', '/devices/' + original.body.id + '/replace', { replacementId: replacement.body.id, transferIp: true }).expect(409);
    expect((await db.device.findUniqueOrThrow({ where: { id: original.body.id } })).status).toBe('ACTIVE');
    await api('patch', '/devices/' + replacement.body.id, { ipAddress: null }).expect(200);
    await api('post', '/devices/' + original.body.id + '/replace', { replacementId: replacement.body.id, transferIp: true, expectedUpdatedAt: first.body.updatedAt }).expect(201);
    const current = await db.device.findUniqueOrThrow({ where: { id: replacement.body.id } }); expect(current.outletId).toBe(outlet); expect(current.roomId).toBe(room); expect(current.ipAddress).toBe('10.95.0.20');
    await api('post', '/devices/' + original.body.id + '/replace', { replacementId: replacement.body.id, transferIp: true }).expect(409);
  });
  it('keeps the device room for explicitly selected external outlets and later inventory edits', async () => {
    const sourceRoom = await db.room.findUniqueOrThrow({ where: { id: room } });
    const externalRoom = await db.room.create({ data: { tenantId: tenant, floorId: sourceRoom.floorId, name: 'External room' } });
    const externalOutlet = await db.outlet.create({ data: { tenantId: tenant, roomId: externalRoom.id, label: 'External free outlet' } });
    const legacy = await api('post', '/devices', { name: 'Legacy room inference', roomId: room, outletId: externalOutlet.id }).expect(201);
    expect(legacy.body.roomId).toBe(externalRoom.id);
    const created = await api('post', '/devices', { name: 'External cable', roomId: room, outletId: externalOutlet.id, keepRoom: true }).expect(201);
    expect(created.body.roomId).toBe(room); expect(created.body.outletId).toBe(externalOutlet.id);
    await api('patch', '/devices/' + created.body.id, { name: 'External cable renamed' }).expect(200);
    const preserved = await db.device.findUniqueOrThrow({ where: { id: created.body.id } });
    expect(preserved.roomId).toBe(room); expect(preserved.outletId).toBe(externalOutlet.id);
    const device = await api('post', '/devices', { name: 'External cable assigned later', roomId: room }).expect(201);
    await api('patch', '/devices/' + device.body.id, { roomId: room, outletId: externalOutlet.id }).expect(409);
    const assigned = await api('patch', '/devices/' + device.body.id, { roomId: room, outletId: externalOutlet.id, keepRoom: true }).expect(200);
    expect(assigned.body.roomId).toBe(room); expect(assigned.body.outletId).toBe(externalOutlet.id);
    const defective = await db.outlet.create({ data: { tenantId: tenant, roomId: externalRoom.id, label: 'External defective', defective: true } });
    await api('patch', '/devices/' + device.body.id, { outletId: defective.id, keepRoom: true }).expect(400);
    const foreign = await db.outlet.create({ data: { tenantId: other, label: 'Foreign outlet' } });
    await api('patch', '/devices/' + device.body.id, { outletId: foreign.id, keepRoom: true }).expect(404);
    await api('patch', '/devices/' + device.body.id, { keepRoom: 'true' }).expect(400);
    const unchanged = await db.device.findUniqueOrThrow({ where: { id: device.body.id } });
    expect(unchanged.roomId).toBe(room); expect(unchanged.outletId).toBe(externalOutlet.id);
  });
  it('returns shared outlet assignments across rooms in device, room, outlet and port views', async () => {
    const sourceRoom = await db.room.findUniqueOrThrow({ where: { id: room } });
    const secondRoom = await db.room.create({ data: { tenantId: tenant, floorId: sourceRoom.floorId, name: 'Shared neighbour' } });
    const shared = await db.outlet.create({ data: { tenantId: tenant, roomId: room, label: 'Shared outlet' } });
    const pc = await db.device.create({ data: { tenantId: tenant, name: 'Shared PC', type: 'PC', roomId: room, outletId: shared.id } });
    const phone = await db.device.create({ data: { tenantId: tenant, name: 'Shared phone', type: 'PHONE', status: 'PLANNED', roomId: secondRoom.id, outletId: shared.id } });
    const expected = [pc.id, phone.id].sort((a, b) => a - b);
    const ids = (items: { id: number }[]) => items.map(item => item.id).sort((a, b) => a - b);
    const list = await api('get', '/devices').expect(200);
    expect(ids(list.body.find((item: { id: number }) => item.id === pc.id).outlet.devices)).toEqual(expected);
    const detail = await api('get', '/devices/' + pc.id).expect(200);
    expect(ids(detail.body.outlet.devices)).toEqual(expected);
    const roomDetail = await api('get', '/rooms/' + room).expect(200);
    expect(ids(roomDetail.body.outlets.find((item: { id: number }) => item.id === shared.id).devices)).toEqual(expected);
    expect(roomDetail.body.devices.some((item: { id: number }) => item.id === phone.id)).toBe(false);
    const outletDetail = await api('get', '/outlets/' + shared.id).expect(200);
    expect(ids(outletDetail.body.devices)).toEqual(expected);
    const panel = await db.patchPanelPort.findUniqueOrThrow({ where: { id: panelPort } });
    const near = await db.patchPanelPort.findUniqueOrThrow({ where: { patchPanelId_number: { patchPanelId: panel.patchPanelId, number: 3 } } });
    const far = await db.patchPanelPort.findUniqueOrThrow({ where: { patchPanelId_number: { patchPanelId: panel.patchPanelId, number: 4 } } });
    await db.patchPanelPort.update({ where: { id: far.id }, data: { outletId: shared.id } });
    await db.patchPanelPort.update({ where: { id: near.id }, data: { linkedPanelPortId: far.id } });
    await db.port.update({ where: { id: ports[2] }, data: { patchPanelPortId: near.id } });
    const switchDetail = await api('get', '/switches/' + switchId).expect(200);
    expect(ids(switchDetail.body.ports.find((item: { id: number }) => item.id === ports[2]).patchPanelPort.linkedPanelPort.outlet.devices)).toEqual(expected);
    const panelDetail = await api('get', '/patchpanels/' + panel.patchPanelId).expect(200);
    expect(ids(panelDetail.body.ports.find((item: { id: number }) => item.id === near.id).linkedPanelPort.outlet.devices)).toEqual(expected);
    await db.port.update({ where: { id: ports[2] }, data: { patchPanelPortId: null } });
    await db.patchPanelPort.update({ where: { id: near.id }, data: { linkedPanelPortId: null } });
    await db.patchPanelPort.update({ where: { id: far.id }, data: { outletId: null } });
    await api('get', '/devices/' + pc.id, undefined, admin, other).expect(404);
  });
  it('freezes check scope, includes full chains and keeps append-only history', async () => {
    const initial = await api('get', '/documentation/room/' + room).expect(200);
    await api('post', '/documentation/room/' + room + '/check', { fingerprint: initial.body.fingerprint, note: 'First check' }).expect(201);
    await api('patch', '/ports/' + ports[1], { patchPanelPortId: panelPort }).then(async result => { if (result.status === 409) { await api('patch', '/ports/' + ports[0], { patchPanelPortId: null }).expect(200); await api('patch', '/ports/' + ports[1], { patchPanelPortId: panelPort }).expect(200); } else expect(result.status).toBe(200); });
    const changed = await api('get', '/documentation/room/' + room).expect(200); expect(changed.body.changedSinceCheck).toBe(true);
    await api('post', '/documentation/room/' + room + '/check', { fingerprint: initial.body.fingerprint }).expect(409);
    await api('post', '/documentation/room/' + room + '/check', { fingerprint: changed.body.fingerprint, note: 'Second check' }).expect(201);
    expect((await api('get', '/documentation/room/' + room + '/history').expect(200)).body).toHaveLength(2);
    const pdf = await api('get', '/export/racks/cabinet.pdf?rackIds=' + rack).expect(200); expect(pdf.headers['content-type']).toContain('application/pdf');
  });
  it('versions walkthrough drafts and preserves attachments, views, checks and settings in backup', async () => {
    const status = await api('get', '/documentation/room/' + room).expect(200);
    const draft = await api('put', '/documentation/room/' + room + '/draft', { fingerprint: status.body.fingerprint, state: { active: true, checked: { ['outlet:' + outlet]: status.body.items.find((item: { key: string }) => item.key === 'outlet:' + outlet).fingerprint }, notes: { ['outlet:' + outlet]: 'Label inspected' } } }).expect(200);
    await api('put', '/documentation/room/' + room + '/draft', { fingerprint: status.body.fingerprint, state: {} }).expect(409);
    const file = { category: 'ATTACHMENT', name: 'manual.pdf', contentType: 'application/pdf', content: Buffer.from('%PDF-1.7\nreview').toString('base64'), data: {} };
    await api('post', '/resources/outlet/' + outlet, file).expect(201); await api('post', '/resources/outlet/' + outlet, file, reader).expect(403);
    const resource = (await api('get', '/resources/outlet/' + outlet).expect(200)).body[0]; expect(resource.content).toBeUndefined();
    await api('get', '/resources/outlet/' + outlet, undefined, admin, other).expect(404);
    await api('post', '/resources/outlet/' + outlet, { category: 'CABLE', name: 'Cable', data: { cableId: 'CAB-01', length: 15 } }).expect(201);
    const originalRoom = await db.room.findUniqueOrThrow({ where: { id: room }, include: { floor: { include: { building: true } } } });
    await api('post', '/saved-views', { scope: 'devices', name: 'Review view', state: { search: 'Review', site: originalRoom.floor.building.siteId } }).expect(201);
    await db.issueWorkflow.create({ data: { tenantId: tenant, key: 'SCAN:Scan:987654', reason: 'Scan history is not part of a tenant backup' } });
    const exported = await request(app.getHttpServer()).get(`/api/backup/tenant/${tenant}/export`).set('Authorization', 'Bearer ' + admin).set('X-Tenant-Id', String(tenant)).buffer(true).parse((res, cb) => { const chunks: Buffer[] = []; res.on('data', (chunk: Buffer) => chunks.push(chunk)); res.on('end', () => cb(null, Buffer.concat(chunks))); }).expect(200);
    const preview = await request(app.getHttpServer()).post('/api/backup/preview').set('Authorization', 'Bearer ' + admin).set('X-Tenant-Id', String(tenant)).attach('file', exported.body, 'backup.zip').expect(200); expect(preview.body.valid).toBe(true); expect(preview.body.counts.objectResources).toBe(2);
    const imported = await request(app.getHttpServer()).post('/api/backup/import').set('Authorization', 'Bearer ' + admin).set('X-Tenant-Id', String(tenant)).attach('file', exported.body, 'backup.zip').expect(201);
    const tid = imported.body.tenantId; expect(await db.objectResource.count({ where: { tenantId: tid } })).toBe(2); expect(await db.walkthroughDraft.count({ where: { tenantId: tid } })).toBe(1); expect(await db.documentationEvent.count({ where: { tenantId: tid } })).toBe(2); expect(await db.savedView.count({ where: { tenantId: tid } })).toBe(1);
    const newRoom = await db.room.findFirstOrThrow({ where: { tenantId: tid, name: 'Room' } });
    expect(imported.body.counts.savedViews).toBe(1); expect(imported.body.counts.issueWorkflows).toBe(0); expect(imported.body.skipped.issueWorkflows).toBe(1);
    const restored = await api('get', '/documentation/room/' + newRoom.id, undefined, admin, tid).expect(200);
    expect(restored.body.fingerprint).toBe(status.body.fingerprint);
    expect(restored.body.changedSinceCheck).toBe(false);
    const restoredView = await db.savedView.findFirstOrThrow({ where: { tenantId: tid } });
    const restoredSite = await db.site.findFirstOrThrow({ where: { tenantId: tid } });
    expect((restoredView.state as { site: number }).site).toBe(restoredSite.id);
    expect(draft.body.updatedAt).toBeTruthy();
  });
  it('requires a completion reason for open plan items and preserves it', async () => {
    const plan = await api('post', '/patchplans', { title: 'Review plan' }).expect(201);
    await api('post', `/patchplans/${plan.body.id}/items`, { action: 'DISCONNECT', switchPortId: ports[1] }).expect(201);
    await api('post', `/patchplans/${plan.body.id}/approve`, {}).expect(201);
    await api('post', `/patchplans/${plan.body.id}/implement`, {}).expect(400);
    await api('post', `/patchplans/${plan.body.id}/implement`, { openItemsReason: 'Physical work verified separately' }).expect(201);
    expect((await db.patchPlan.findUniqueOrThrow({ where: { id: plan.body.id } })).completionNote).toBe('Physical work verified separately');
  });
  it('finds historic changes beyond the first page and resolves cross-tenant labels safely', async () => {
    await db.auditLog.create({ data: { tenantId: tenant, objectType: 'Device', objectId: 'historic', action: 'UPDATE', newValue: { name: 'UniqueHistoricReview' } } });
    await db.auditLog.createMany({ data: Array.from({ length: 510 }, (_, id) => ({ tenantId: tenant, objectType: 'Device', objectId: String(id), action: 'UPDATE', newValue: { name: 'Recent' } })) });
    const found = await api('get', '/audit?take=100&q=UniqueHistoricReview').expect(200); expect(found.body).toHaveLength(1);
    await api('get', '/search/resolve?path=' + encodeURIComponent('/switches/' + switchId + '?port=' + ports[2])).expect(200);
    await api('get', '/search/resolve?path=' + encodeURIComponent('/switches/' + switchId), undefined, technician, other).expect(403);
    await api('get', '/export/inventory?kind=devices&format=csv').expect(200);
  });
  it('restricts integration field ownership and applies the approved device version atomically', async () => {
    const device = await db.device.create({ data: { tenantId: tenant, name: 'DNS old' } });
    const source = await api('post', '/resources/tenant/' + tenant, { category: 'INTEGRATION', name: 'DNS', data: { source: 'DNS', ownedFields: ['name'] } }).expect(201);
    await api('delete', `/resources/tenant/${tenant}/${source.body.id}`, undefined, technician).expect(403);
    await api('put', `/resources/tenant/${tenant}/${source.body.id}`, { category: 'ATTACHMENT', name: 'tampered.txt', data: {}, content: Buffer.from('test').toString('base64'), contentType: 'text/plain', expectedUpdatedAt: source.body.updatedAt }, technician).expect(403);
    const rows = [{ deviceId: device.id, expectedUpdatedAt: device.updatedAt.toISOString(), name: 'DNS new' }];
    await api('post', `/resources/integrations/${source.body.id}/preview`, { rows }).expect(201); expect((await db.device.findUniqueOrThrow({ where: { id: device.id } })).name).toBe('DNS old');
    await api('post', `/resources/integrations/${source.body.id}/apply`, { rows }).expect(201);
    await api('post', `/resources/integrations/${source.body.id}/apply`, { rows }).expect(409);
    await api('post', `/resources/integrations/${source.body.id}/preview`, { rows: [{ ...rows[0], ipAddress: '10.0.0.1' }] }).expect(400);
  });
  it('uses the same IP conflict rules in integration preview and execution', async () => {
    const a = await db.device.create({ data: { tenantId: tenant, name: 'Feed A' } });
    const b = await db.device.create({ data: { tenantId: tenant, name: 'Feed B' } });
    const source = await api('post', '/resources/tenant/' + tenant, { category: 'INTEGRATION', name: 'DHCP', data: { source: 'DHCP', ownedFields: ['ipAddress'] } }).expect(201);
    const rows = [a, b].map(device => ({ deviceId: device.id, expectedUpdatedAt: device.updatedAt.toISOString(), ipAddress: '10.95.0.91' }));
    await api('post', `/resources/integrations/${source.body.id}/preview`, { rows }).expect(409);
    await api('post', `/resources/integrations/${source.body.id}/apply`, { rows }).expect(409);
    expect((await db.device.findUniqueOrThrow({ where: { id: a.id } })).ipAddress).toBeNull();
  });
  it('enrolls MFA, never exposes secrets, and consumes recovery codes once', async () => {
    const setup = await api('post', '/auth/mfa/setup', { password: 'Review123!' }).expect(201);
    const confirm = await api('post', '/auth/mfa/confirm', { otpCode: totp(setup.body.secret, Math.floor(Date.now() / 30000)) }).expect(201);
    const email = 'admin' + suffix + '@review.test';
    await request(app.getHttpServer()).post('/api/auth/login').send({ email, password: 'Review123!' }).expect(401);
    const loggedIn = await request(app.getHttpServer()).post('/api/auth/login').send({ email, password: 'Review123!', otpCode: confirm.body.recoveryCodes[0] }).expect(200);
    expect(loggedIn.body.user.mfaSecretEnc).toBeUndefined();
    await request(app.getHttpServer()).post('/api/auth/login').send({ email, password: 'Review123!', otpCode: confirm.body.recoveryCodes[0] }).expect(401);
    const current = await api('get', '/users/me', undefined, loggedIn.body.accessToken).expect(200); expect(current.body.mfaRecoveryHashes).toBeUndefined();
  });
});
