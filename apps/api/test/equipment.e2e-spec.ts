import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { TenantContext } from '../src/common/tenant/tenant-context.service';
import { TenantContextMiddleware } from '../src/common/tenant/tenant-context.middleware';
import { BackupService } from '../src/backup/backup.module';
import { readBackupFile } from '../src/backup/backup-archive';
import type { EquipmentPreset } from '../src/equipment/catalog';
import { defaultsFor } from '../src/equipment/validation';
describe('Equipment templates and connections', () => {
  let app: INestApplication,
    db: PrismaService,
    backup: BackupService,
    tid: number,
    other: number,
    roomId: number,
    rackId: number;
  let admin: string, tech: string, reader: string;
  let types: Array<EquipmentPreset & { id: number; updatedAt: string }>,
    upsId: number,
    pduId: number,
    serverId: number,
    nodeId: number,
    outputId: number,
    inputId: number,
    connectionId: number;
  const call = (method: 'get' | 'post' | 'patch' | 'delete', path: string, token = admin, tenant = tid) =>
    request(app.getHttpServer())
      [method]('/api' + path)
      .set('Authorization', 'Bearer ' + token)
      .set('X-Tenant-Id', String(tenant));
  const type = (key: string) => types.find((t) => t.key === key)!;
  const typePayload = (t: EquipmentPreset) => ({
    name: t.name,
    target: t.target,
    icon: t.icon,
    color: t.color,
    fields: t.fields,
    capabilities: t.capabilities,
  });
  const create = (key: string, name: string, extra: Record<string, unknown> = {}) =>
    call('post', '/equipment', tech).send({
      typeId: type(key).id,
      values: { ...defaultsFor(type(key).fields), name, ...extra },
      roomId,
      ...(key === 'ups' || key === 'pdu' ? { rackId } : {}),
    });
  beforeAll(async () => {
    if (!/^\/netzwerkverwaltung_test(?:_|$)/.test(new URL(process.env.DATABASE_URL ?? '').pathname))
      throw new Error('Dedicated test database required.');
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    const middleware = new TenantContextMiddleware(module.get(TenantContext));
    app.use(middleware.use.bind(middleware));
    await app.init();
    db = module.get(PrismaService);
    backup = module.get(BackupService);
    tid = (await db.tenant.create({ data: { name: 'Equipment ' + Date.now() } })).id;
    other = (await db.tenant.create({ data: { name: 'Equipment other ' + Date.now() } })).id;
    for (const role of ['ADMIN', 'TECHNICIAN', 'READER'] as const) {
      const user = await db.user.create({
        data: {
          name: role,
          role,
          email: `${role}-${tid}@equipment.test`,
          passwordHash: 'unused',
          tenants: { create: { tenantId: tid } },
        },
      });
      const token = module
        .get(JwtService)
        .sign({ sub: user.id, role, email: user.email }, { secret: process.env.JWT_ACCESS_SECRET });
      if (role === 'ADMIN') admin = token;
      else if (role === 'TECHNICIAN') tech = token;
      else reader = token;
    }
    const site = await db.site.create({ data: { tenantId: tid, name: 'QA Site' } });
    const building = await db.building.create({ data: { tenantId: tid, siteId: site.id, name: 'QA Building' } });
    const floor = await db.floor.create({ data: { tenantId: tid, buildingId: building.id, name: 'EG' } });
    roomId = (await db.room.create({ data: { tenantId: tid, floorId: floor.id, name: 'Server' } })).id;
    rackId = (await db.rack.create({ data: { tenantId: tid, roomId, name: 'QA Rack', heightUnits: 42 } })).id;
  }, 60000);
  afterAll(async () => {
    if (app) await app.close();
  });
  it('initializes the catalog once when a fresh tenant receives concurrent reads', async () => {
    const tenantId = (await db.tenant.create({ data: { name: 'Concurrent catalog ' + Date.now() } })).id;
    const user = await db.user.findUniqueOrThrow({ where: { email: `ADMIN-${tid}@equipment.test` } });
    await db.userTenant.create({ data: { tenantId, userId: user.id } });
    const responses = await Promise.all(
      Array.from({ length: 8 }, () => call('get', '/equipment-types', admin, tenantId).expect(200)),
    );
    for (const response of responses) {
      expect(Array.isArray(response.body)).toBe(true);
      expect(response.body.map((entry: { key: string }) => entry.key)).toEqual(
        expect.arrayContaining(['pc', 'switch', 'legacy-device']),
      );
    }
    expect(await db.equipmentTypeDefinition.count({ where: { tenantId, key: 'legacy-device' } })).toBe(1);
  });
  it('provides all presets and limits type administration to admins', async () => {
    types = (await call('get', '/equipment-types', reader).expect(200)).body;
    expect(types.map((t) => t.key)).toEqual(
      expect.arrayContaining(['ups', 'kvm', 'pdu', 'firewall', 'server', 'storage', 'sensor']),
    );
    await call('post', '/equipment-types', tech)
      .send(typePayload(type('ups')))
      .expect(403);
    const custom = await call('post', '/equipment-types')
      .send({
        ...typePayload(type('ups')),
        name: 'Custom UPS',
        fields: [...type('ups').fields, { key: 'custom_owner', label: 'Owner', section: 'Extras', kind: 'text' }],
      })
      .expect(201);
    await call('get', `/equipment-types`, admin, other)
      .expect(200)
      .then((r) => expect(r.body.some((t: { id: number }) => t.id === custom.body.id)).toBe(false));
    await call('patch', `/equipment-types/${custom.body.id}`, admin, other)
      .send({ ...typePayload(type('ups')), expectedUpdatedAt: custom.body.updatedAt })
      .expect(404);
  });
  it('creates real equipment with units, zero-U mounting and tenant-scoped locations', async () => {
    const ups = await create('ups', 'QA UPS', {
      ratedVA: 1500,
      ratedW: 900,
      batteryReplacedAt: '2026-10-13',
      vendor: 'Test',
      managementIp: '10.90.0.20',
    }).expect(201);
    upsId = ups.body.id;
    const pdu = await create('pdu', 'QA PDU').expect(201);
    pduId = pdu.body.id;
    expect(pdu.body.rackDevice.rackUnits).toBe(0);
    expect(pdu.body.rackPosition).toBeNull();
    expect(ups.body.values.ratedVA).toBe(1500);
    expect(ups.body.roomId).toBe(roomId);
    const server = await create('server', 'QA Server').expect(201);
    serverId = server.body.id;
    expect(server.body.device.name).toBe('QA Server');
    await call('get', `/equipment/${upsId}`, admin, other).expect(404);
    await call('post', '/equipment', reader)
      .send({ typeId: type('ups').id, values: { name: 'No' } })
      .expect(403);
    await call('post', '/equipment', admin, other)
      .send({ typeId: type('ups').id, values: { name: 'Cross' } })
      .expect(400);
    await create('ups', 'Bad', { ratedVA: -2 }).expect(400);
  });
  it('creates native network ports and protects connected ports from removal', async () => {
    const node = await create('firewall', 'QA Firewall', { portCount: 2, portNamePattern: 'LAN{n}' }).expect(201);
    nodeId = node.body.id;
    const native = await call('get', `/switches/${node.body.objectId}`).expect(200);
    expect(native.body.kind).toBe('CUSTOM');
    expect(native.body.ports.map((p: { name: string }) => p.name)).toEqual(['LAN1', 'LAN2']);
    await db.device.create({ data: { tenantId: tid, name: 'Connected', portId: native.body.ports[1].id } });
    const current = (await call('get', `/equipment/${nodeId}`).expect(200)).body;
    await call('patch', `/equipment/${nodeId}`)
      .send({
        typeId: current.typeId,
        values: { ...current.values, portCount: 1 },
        roomId,
        expectedUpdatedAt: current.updatedAt,
        expectedObjectUpdatedAt: current.objectUpdatedAt,
      })
      .expect(409);
    expect((await call('get', `/switches/${node.body.objectId}`).expect(200)).body.ports).toHaveLength(2);
  });
  it('connects power endpoints and rejects mismatched functions, directions and double assignments', async () => {
    outputId = (
      await call('post', `/equipment/${upsId}/endpoints`, tech)
        .send({
          name: 'Output 1',
          category: 'POWER',
          connector: 'C13',
          role: 'Versorgung',
          direction: 'OUTPUT',
          attributes: { group: 'A' },
        })
        .expect(201)
    ).body.id;
    inputId = (
      await call('post', `/equipment/${pduId}/endpoints`, tech)
        .send({
          name: 'Input A',
          category: 'POWER',
          connector: 'C14',
          role: 'Einspeisung',
          direction: 'INPUT',
          attributes: {},
        })
        .expect(201)
    ).body.id;
    const c = await call('post', '/equipment/connections', tech)
      .send({ aId: outputId, bId: inputId, cableId: 'Power-001' })
      .expect(201);
    connectionId = c.body.id;
    for (const id of [upsId, pduId])
      expect(
        await db.auditLog.count({
          where: {
            tenantId: tid,
            objectType: 'Equipment',
            objectId: String(id),
            newValue: { path: ['operation'], equals: 'connect' },
          },
        }),
      ).toBe(1);
    await call('post', '/equipment/connections', tech).send({ aId: inputId, bId: outputId }).expect(409);
    const endpoint = (await call('get', `/equipment/${upsId}`).expect(200)).body.endpoints.find(
      (e: { id: number }) => e.id === outputId,
    );
    expect(endpoint.connectionsA[0].b.profileId).toBe(pduId);
    await call('delete', `/equipment/${upsId}/endpoints/${outputId}`, tech).expect(409);
    const kvm = await create('kvm', 'QA KVM', {
      kvmComputers: [
        {
          channel: 1,
          computer: { kind: 'device', id: (await call('get', `/equipment/${serverId}`).expect(200)).body.objectId },
          adapter: 'USB/HDMI',
        },
      ],
    }).expect(201);
    const consoleId = (
      await call('post', `/equipment/${kvm.body.id}/endpoints`, tech)
        .send({
          name: 'Channel 1',
          category: 'KVM',
          connector: 'Kombiniert',
          role: 'Computer',
          direction: 'OUTPUT',
          attributes: {},
        })
        .expect(201)
    ).body.id;
    expect(
      await db.auditLog.count({ where: { tenantId: tid, objectType: 'Equipment', objectId: String(kvm.body.id) } }),
    ).toBeGreaterThanOrEqual(2);
    await call('post', '/equipment/connections', tech).send({ aId: consoleId, bId: inputId }).expect(400);
    await call('delete', `/equipment/connections/${connectionId}`, reader).expect(403);
  });
  it('preserves rows, references, units, endpoints and connections through archive restore', async () => {
    const archive = await backup.exportArchive(tid);
    const parsed = readBackupFile(archive.data);
    expect(backup.preview(parsed).issues).toEqual([]);
    const restored = await backup.import(parsed);
    const profiles = await db.equipmentProfile.findMany({
      where: { tenantId: restored.tenantId },
      include: { type: true, rackDevice: true },
    });
    const ups = profiles.find((p) => p.rackDevice?.name === 'QA UPS')!;
    expect(ups.rackDevice?.vendor).toBe('Test');
    expect((ups.values as { ratedVA: number }).ratedVA).toBe(1500);
    expect(ups.roomId).not.toBe(roomId);
    const link = await db.equipmentConnection.findFirstOrThrow({
      where: { tenantId: restored.tenantId },
      include: { a: true, b: true },
    });
    expect(link.cableId).toBe('Power-001');
    expect(link.a.profileId).not.toBe(upsId);
    expect(link.b.profileId).not.toBe(pduId);
    const kvm = profiles.find((p) => p.type.key === 'kvm')!;
    const ref = (kvm.values as { kvmComputers: Array<{ computer: { id: number } }> }).kvmComputers[0].computer;
    expect(await db.device.findFirst({ where: { id: ref.id, tenantId: restored.tenantId } })).not.toBeNull();
    expect(ref.id).not.toBe((await call('get', `/equipment/${serverId}`).expect(200)).body.objectId);
    expect((parsed.doc as { version: number }).version).toBe(4);
  });
  it('checks stale edits, retains removed field values and prevents schema changes in use', async () => {
    const old = (await call('get', `/equipment/${upsId}`).expect(200)).body;
    const result = await call('patch', `/equipment/${upsId}`, tech)
      .send({
        typeId: old.typeId,
        values: { ...old.values, ratedW: 1000 },
        rackId,
        roomId,
        expectedUpdatedAt: old.updatedAt,
        expectedObjectUpdatedAt: old.objectUpdatedAt,
      })
      .expect(200);
    await call('patch', `/equipment/${upsId}`, tech)
      .send({
        typeId: old.typeId,
        values: old.values,
        rackId,
        roomId,
        expectedUpdatedAt: old.updatedAt,
        expectedObjectUpdatedAt: old.objectUpdatedAt,
      })
      .expect(409);
    const currentType = (await call('get', '/equipment-types').expect(200)).body.find(
      (t: { id: number }) => t.id === old.typeId,
    );
    await call('patch', `/equipment-types/${old.typeId}`)
      .send({
        ...typePayload(currentType),
        fields: currentType.fields.map((f: { key: string }) => (f.key === 'ratedVA' ? { ...f, kind: 'text' } : f)),
        expectedUpdatedAt: currentType.updatedAt,
      })
      .expect(400);
    await call('patch', `/equipment-types/${old.typeId}`)
      .send({
        ...typePayload(currentType),
        fields: currentType.fields.filter((f: { key: string }) => f.key !== 'ratedW'),
        expectedUpdatedAt: currentType.updatedAt,
      })
      .expect(200);
    expect((await call('get', `/equipment/${upsId}`).expect(200)).body.values.ratedW).toBe(1000);
    expect(result.body.values.ratedW).toBe(1000);
  });
  it('exports template fields and units for readers and records audit events', async () => {
    const csv = await call('get', '/equipment/export?format=csv', reader).expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text).toContain('ratedVA');
    expect(csv.text).toContain('VA');
    expect(await db.auditLog.count({ where: { tenantId: tid, objectType: 'Equipment' } })).toBeGreaterThan(0);
  });
  it('disconnects without removing equipment or endpoints', async () => {
    await call('delete', `/equipment/connections/${connectionId}`, tech).expect(200);
    expect(await db.equipmentEndpoint.count({ where: { id: { in: [inputId, outputId] } } })).toBe(2);
  });
  const editPayload = (
    p: {
      typeId: number;
      values: Record<string, unknown>;
      roomId: number | null;
      rackId: number | null;
      rackPosition: number | null;
      updatedAt: string;
      objectUpdatedAt: string;
    },
    values: Record<string, unknown> = {},
  ) => ({
    typeId: p.typeId,
    values: { ...p.values, ...values },
    roomId: p.roomId,
    rackId: p.rackId,
    rackPosition: p.rackPosition,
    expectedUpdatedAt: p.updatedAt,
    expectedObjectUpdatedAt: p.objectUpdatedAt,
  });
  it('generates counted power and KVM interfaces and protects occupied tail channels', async () => {
    const ups = (await create('ups', 'Generated UPS', { powerInputCount: 1, powerOutputCount: 2 }).expect(201)).body;
    const pdu = (await create('pdu', 'Generated PDU', { powerInputCount: 1 }).expect(201)).body;
    const output = ups.endpoints.find(
      (e: { sourceField: string; sourceIndex: number }) => e.sourceField === 'powerOutputCount' && e.sourceIndex === 2,
    );
    const input = pdu.endpoints.find((e: { sourceField: string }) => e.sourceField === 'powerInputCount');
    expect(output.connector).toBe('C13');
    expect(input.connector).toBe('C14');
    const link = (
      await call('post', '/equipment/connections', tech).send({ aId: output.id, bId: input.id }).expect(201)
    ).body;
    await call('patch', `/equipment/${ups.id}`, tech)
      .send(editPayload(ups, { powerOutputCount: 1 }))
      .expect(409);
    await call('delete', `/equipment/${ups.id}/endpoints/${output.id}`, tech).expect(409);
    await call('delete', `/equipment/connections/${link.id}`, tech).expect(200);
    const saved = (
      await call('patch', `/equipment/${ups.id}`, tech)
        .send(editPayload(ups, { powerOutputCount: 1 }))
        .expect(200)
    ).body;
    expect(saved.endpoints.filter((e: { sourceField: string }) => e.sourceField === 'powerOutputCount')).toHaveLength(
      1,
    );
    const kvm = (await create('kvm', 'Generated KVM', { kvmChannels: 4 }).expect(201)).body;
    expect(kvm.endpoints.filter((e: { category: string }) => e.category === 'KVM')).toHaveLength(4);
    const consoleServer = (await create('console-server', 'Generated Console', { consolePorts: 3 }).expect(201)).body;
    expect(consoleServer.endpoints.filter((e: { category: string }) => e.category === 'CONSOLE')).toHaveLength(3);
    const parsed = readBackupFile((await backup.exportArchive(tid)).data);
    expect(backup.preview(parsed).issues).toEqual([]);
    const restored = await backup.import(parsed);
    expect(
      await db.equipmentEndpoint.count({ where: { tenantId: restored.tenantId, sourceField: 'kvmChannels' } }),
    ).toBeGreaterThanOrEqual(4);
  });
  it('converts a mounted rack device without duplicating inventory or losing attachments and references', async () => {
    const original = (
      await call('post', '/equipment', tech)
        .send({
          typeId: type('other').id,
          values: {
            ...defaultsFor(type('other').fields),
            name: 'Converted appliance',
            inventoryNumber: 'INV-42',
            powerInputCount: 1,
          },
          roomId,
          rackId,
          rackPosition: 20,
        })
        .expect(201)
    ).body;
    await db.objectResource.create({
      data: {
        tenantId: tid,
        kind: 'rackdevice',
        objectId: original.objectId,
        name: 'Manual.txt',
        category: 'ATTACHMENT',
        contentType: 'text/plain',
        content: Buffer.from('Manual').toString('base64'),
        data: {},
      },
    });
    const kvm = (
      await create('kvm', 'Conversion ref', {
        kvmComputers: [{ channel: 1, computer: { kind: 'rackdevice', id: original.objectId }, adapter: 'USB' }],
      }).expect(201)
    ).body;
    await call('patch', `/equipment/${original.id}`)
      .send({ ...editPayload(original, { portCount: 2 }), typeId: type('firewall').id })
      .expect(400);
    const converted = (
      await call('post', `/equipment/${original.id}/convert`)
        .send({ ...editPayload(original, { portCount: 2, portNamePattern: 'ETH{n}' }), typeId: type('firewall').id })
        .expect(201)
    ).body;
    expect(converted.id).toBe(original.id);
    expect(converted.kind).toBe('switch');
    expect(converted.rackPosition).toBe(20);
    expect(converted.values.inventoryNumber).toBe('INV-42');
    expect(converted.endpoints.some((e: { category: string }) => e.category === 'POWER')).toBe(true);
    expect(await db.rackDevice.findUnique({ where: { id: original.objectId } })).toBeNull();
    expect(
      await db.objectResource.findFirst({
        where: { tenantId: tid, kind: 'switch', objectId: converted.objectId, name: 'Manual.txt' },
      }),
    ).not.toBeNull();
    const ref = (await call('get', `/equipment/${kvm.id}`).expect(200)).body.values.kvmComputers[0].computer;
    expect(ref).toMatchObject({ kind: 'switch', id: converted.objectId });
    const occupied = (await call('get', `/equipment/${nodeId}`).expect(200)).body;
    await call('post', `/equipment/${nodeId}/convert`)
      .send({ ...editPayload(occupied), typeId: type('other').id })
      .expect(409);
  });
  it('links a rack server NIC to a native port, prevents competing assignments and cleans native deletion', async () => {
    // An already existing legacy rack server remains editable after its duplicate creation preset is retired.
    const category = await db.rackDeviceCategory.create({ data: { tenantId: tid, name: 'Legacy Server' } });
    const native = await db.rackDevice.create({ data: { tenantId: tid, name: 'Rack server', categoryId: category.id } });
    const profile = await db.equipmentProfile.create({ data: { tenantId: tid, rackDeviceId: native.id, typeId: type('rack-server').id, values: { ...defaultsFor(type('rack-server').fields), name: 'Rack server' } } });
    const server = (await call('get', `/equipment/${profile.id}`).expect(200)).body;
    const endpoint = (
      await call('post', `/equipment/${server.id}/endpoints`, tech)
        .send({
          name: 'NIC 1',
          category: 'NETWORK',
          connector: 'RJ45',
          direction: 'BIDIRECTIONAL',
          role: 'Management',
          attributes: { speed: '1 Gbit/s' },
        })
        .expect(201)
    ).body;
    const node = (await create('firewall', 'Rack peer', { portCount: 1 }).expect(201)).body;
    const peer = node.endpoints.find((e: { category: string }) => e.category === 'NETWORK');
    await call('post', '/equipment/connections', tech).send({ aId: endpoint.id, bId: peer.id }).expect(201);
    expect((await db.port.findUniqueOrThrow({ where: { id: peer.portId } })).status).toBe('ACTIVE');
    await call('post', '/devices', tech).send({ name: 'Competing', portId: peer.portId }).expect(409);
    await db.rackDevice.delete({ where: { id: server.objectId } });
    expect((await db.port.findUniqueOrThrow({ where: { id: peer.portId } })).status).toBe('FREE');
    expect(await db.equipmentConnection.count({ where: { OR: [{ aId: peer.id }, { bId: peer.id }] } })).toBe(0);
  });
  it('clears repeated references after native deletion and keeps backup validation valid', async () => {
    const server = (await create('server', 'To remove').expect(201)).body;
    const kvm = (
      await create('kvm', 'Deletion ref', {
        kvmComputers: [{ channel: 1, computer: { kind: 'device', id: server.objectId }, adapter: 'USB' }],
      }).expect(201)
    ).body;
    await db.device.delete({ where: { id: server.objectId } });
    expect((await call('get', `/equipment/${kvm.id}`).expect(200)).body.values.kvmComputers[0].computer).toBeNull();
    expect(backup.preview(readBackupFile((await backup.exportArchive(tid)).data)).issues).toEqual([]);
  });
  it('rejects cross-tenant references and obeys VLAN and SNMP capabilities', async () => {
    const foreign = await db.device.create({ data: { tenantId: other, name: 'Foreign' } });
    await create('kvm', 'Bad reference', {
      kvmComputers: [{ channel: 1, computer: { kind: 'device', id: foreign.id } }],
    }).expect(400);
    const node = (await create('modem', 'No VLAN', { portCount: 1 }).expect(201)).body;
    const port = node.endpoints.find((e: { category: string }) => e.category === 'NETWORK');
    const vlan = await db.vlan.create({ data: { tenantId: tid, vlanId: 90, name: 'Protected' } });
    await call('patch', `/ports/${port.portId}`, tech).send({ vlanId: vlan.id }).expect(400);
    await call('post', `/switches/${node.objectId}/poll-status`).expect(400);
    const firewall = (await call('get', `/equipment/${nodeId}`).expect(200)).body;
    await db.port.update({
      where: { id: firewall.endpoints.find((e: { category: string }) => e.category === 'NETWORK').portId },
      data: { vlanId: vlan.id },
    });
    await call('patch', `/equipment/${nodeId}`, tech)
      .send({ ...editPayload(firewall), typeId: type('modem').id })
      .expect(409);
  });
  it('reflects native room, MAC, status and lifecycle changes without overwriting them', async () => {
    const device = (
      await create('server', 'Native synced', { status: 'Reserve', macAddress: 'AA:BB:CC:DD:EE:01' }).expect(201)
    ).body;
    expect(device.device.status).toBe('SPARE');
    expect(device.device.macAddress).toBe('AA:BB:CC:DD:EE:01');
    await db.device.update({
      where: { id: device.objectId },
      data: { status: 'MAINTENANCE', macAddress: 'AA:BB:CC:DD:EE:02', commissionedAt: new Date('2026-10-12') },
    });
    const updated = (await call('get', `/equipment/${device.id}`).expect(200)).body;
    expect(updated.values).toMatchObject({
      status: 'In Wartung',
      macAddress: 'AA:BB:CC:DD:EE:02',
      commissionedAt: '2026-10-12',
    });
    await call('patch', `/equipment/${device.id}`, tech).send(editPayload(device)).expect(409);
  });
  it('allows only one concurrent connection even when the endpoint changes sides', async () => {
    const a = (await create('pdu', 'Concurrent A', { powerOutputCount: 1 }).expect(201)).body;
    const b = (await create('pdu', 'Concurrent B', { powerOutputCount: 1 }).expect(201)).body;
    const target = (await create('pdu', 'Concurrent target', { powerInputCount: 1 }).expect(201)).body;
    const first = a.endpoints.find((e: { sourceField: string }) => e.sourceField === 'powerOutputCount').id;
    const second = b.endpoints.find((e: { sourceField: string }) => e.sourceField === 'powerOutputCount').id;
    const input = target.endpoints.find((e: { sourceField: string }) => e.sourceField === 'powerInputCount').id;
    const results = await Promise.all([
      call('post', '/equipment/connections', tech).send({ aId: first, bId: input }),
      call('post', '/equipment/connections', tech).send({ aId: input, bId: second }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await db.equipmentConnection.count({ where: { OR: [{ aId: input }, { bId: input }] } })).toBe(1);
  });
  it('deactivates templates without removing existing objects and blocks legacy creation', async () => {
    const current = (await call('get', '/equipment-types').expect(200)).body.find(
      (t: { key: string }) => t.key === 'switch',
    );
    await call('patch', `/equipment-types/${current.id}`)
      .send({ ...typePayload(current), archived: true, expectedUpdatedAt: current.updatedAt })
      .expect(200);
    await call('post', '/switches', tech).send({ hostname: 'Deactivated switch', portCount: 1 }).expect(400);
    await call('post', '/equipment', tech)
      .send({ typeId: current.id, values: { name: 'Unavailable' } })
      .expect(400);
    await call('delete', `/equipment-types/${current.id}`).expect(400);
    await call('delete', `/equipment-types/${type('ups').id}`, tech).expect(403);
  });
  it('includes infrastructure management addresses in IPAM and avoids physical-port warnings for virtual machines', async () => {
    const subnet = await db.subnet.create({ data: { tenantId: tid, name: 'Infrastructure', cidr: '10.90.0.0/24' } });
    const ups = (await call('get', `/equipment/${upsId}`).expect(200)).body;
    const occupancy = (await call('get', `/subnets/${subnet.id}`, reader).expect(200)).body;
    expect(occupancy.used).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: 'rackdevice', id: ups.objectId, ip: '10.90.0.20' })]),
    );
    const lookup = (await call('get', '/ipam/lookup?ip=10.90.0.20', reader).expect(200)).body;
    expect(lookup.conflicts).toContainEqual(expect.objectContaining({ kind: 'rackdevice', name: 'QA UPS' }));
    const vm = (await create('vm', 'No physical jack').expect(201)).body;
    const consistency = (await call('get', '/dashboard/consistency', reader).expect(200)).body;
    expect(
      consistency.issues.some(
        (i: { objectType: string; objectId: number; type: string }) =>
          i.objectType === 'Device' && i.objectId === vm.objectId && i.type === 'GERAET_OHNE_DOSE',
      ),
    ).toBe(false);
    expect((await call('get', '/dashboard', reader).expect(200)).body.customNodes).toBeGreaterThan(0);
    const node = (await call('get', `/equipment/${nodeId}`).expect(200)).body;
    const endpoint = node.endpoints.find((e: { category: string }) => e.category === 'NETWORK');
    await call('patch', `/equipment/${nodeId}/endpoints/${endpoint.id}`, tech)
      .send({
        name: endpoint.name,
        category: 'NETWORK',
        connector: 'SFP+',
        role: 'Uplink',
        direction: 'BIDIRECTIONAL',
        attributes: {},
        expectedUpdatedAt: endpoint.updatedAt,
      })
      .expect(200);
    expect((await db.port.findUniqueOrThrow({ where: { id: endpoint.portId } })).medium).toBe('SFP');
    await db.port.update({ where: { id: endpoint.portId }, data: { medium: 'COPPER' } });
    expect(
      (await call('get', `/equipment/${nodeId}`).expect(200)).body.endpoints.find(
        (e: { id: number }) => e.id === endpoint.id,
      ).connector,
    ).toBe('RJ45');
  });
  it('uses custom endpoint types in ordinary creation, bulk editing, export and CSV import', async () => {
    const definition = (await call('post', '/equipment-types').send({
      ...typePayload(type('pc')), name: 'Laborterminal',
      fields: [...type('pc').fields, { key: 'custom_asset', label: 'Anlagenkennung', kind: 'text', section: 'Inventar', required: true }],
    }).expect(201)).body;
    await call('post', '/devices', reader).send({ name: 'Forbidden' }).expect(403);
    await call('post', '/devices', tech).send({ name: 'Missing asset', equipmentTypeId: definition.id }).expect(400);
    const device = (await call('post', '/devices', tech).send({ name: 'Terminal 1', equipmentTypeId: definition.id, equipmentValues: { custom_asset: 'LAB-001' }, roomId }).expect(201)).body;
    expect(device.equipmentProfile.type.name).toBe('Laborterminal');
    expect(device.type).toBe('OTHER');
    await call('patch', `/devices/${device.id}`, tech).send({ expectedUpdatedAt: device.updatedAt, equipmentValues: { custom_asset: '' } }).expect(400);
    expect((await call('get', '/devices').expect(200)).body.find((item: { id: number }) => item.id === device.id).equipmentProfile.typeId).toBe(definition.id);
    const exported = await call('get', `/export/inventory?kind=devices&ids=${device.id}&format=csv`).expect(200);
    expect(exported.text).toContain('Laborterminal');
    expect(exported.text).toContain('LAB-001');
    const peer = (await create('firewall', 'Custom endpoint peer', { portCount: 1 }).expect(201)).body;
    const port = peer.endpoints.find((endpoint: { category: string }) => endpoint.category === 'NETWORK');
    await call('patch', `/devices/${device.id}`, tech).send({ expectedUpdatedAt: device.updatedAt, portId: port.portId }).expect(200);
    expect((await call('get', `/ports/${port.portId}`).expect(200)).body.device.equipmentProfile.type.name).toBe('Laborterminal');
    const plain = (await call('post', '/devices', tech).send({ name: 'Ordinary PC', type: 'PC' }).expect(201)).body;
    await call('patch', '/devices/bulk', tech).send({ ids: [plain.id], data: { equipmentTypeId: definition.id } }).expect(400);
    expect((await db.device.findUniqueOrThrow({ where: { id: plain.id } })).type).toBe('PC');
    const csv = `name;type;equipmentValues\nImported terminal;${definition.key};"{""custom_asset"":""LAB-002""}"`;
    const dry = (await call('post', '/import/devices', tech).send({ csv, dryRun: true }).expect(201)).body;
    expect(dry.errors).toEqual([]); expect(dry.created).toBe(1);
    expect(await db.device.count({ where: { tenantId: tid, name: 'Imported terminal' } })).toBe(0);
    const imported = (await call('post', '/import/devices', tech).send({ csv }).expect(201)).body;
    expect(imported.errors).toEqual([]);
    expect((await db.device.findFirstOrThrow({ where: { tenantId: tid, name: 'Imported terminal' }, include: { equipmentProfile: true } })).equipmentProfile?.typeId).toBe(definition.id);
    await call('post', '/devices', admin, other).send({ name: 'Foreign definition', equipmentTypeId: definition.id }).expect(400);
  });
  it('places an existing endpoint in a rack without duplicating it or losing its cable and tracks physical changes', async () => {
    const rack = await db.rack.create({ data: { tenantId: tid, roomId, name: 'Server mounts', heightUnits: 12 } });
    const secondRack = await db.rack.create({ data: { tenantId: tid, roomId, name: 'Server moved', heightUnits: 12 } });
    const outlet = await db.outlet.create({ data: { tenantId: tid, roomId, label: 'Server cable' } });
    const device = (await call('post', '/devices', tech).send({ name: 'Single server', equipmentTypeId: type('server').id, outletId: outlet.id, equipmentValues: { powerInputCount: 2 } }).expect(201)).body;
    const initial = (await call('get', `/equipment/${device.equipmentProfile.id}`).expect(200)).body;
    expect(initial.endpoints.filter((endpoint: { sourceField: string }) => endpoint.sourceField === 'powerInputCount')).toHaveLength(2);
    const place = (profile: { id: number; updatedAt: string; objectUpdatedAt: string }, rid: number, position: number) => call('patch', `/equipment/${profile.id}/placement`, tech).send({ rackId: rid, rackPosition: position, rackUnits: 2, mountMode: 'HE-belegend', expectedUpdatedAt: profile.updatedAt, expectedObjectUpdatedAt: profile.objectUpdatedAt });
    await place(initial, rack.id, 12).expect(400);
    const placed = (await place(initial, rack.id, 3).expect(200)).body;
    expect(placed.objectId).toBe(device.id); expect(placed.device.outletId).toBe(outlet.id);
    const detail = (await call('get', `/racks/${rack.id}`).expect(200)).body;
    expect(detail.deviceMounts).toHaveLength(1); expect(detail.deviceMounts[0].deviceId).toBe(device.id);
    expect(detail.photoRevision).toBeGreaterThan(0);
    const otherDevice = (await call('post', '/devices', tech).send({ name: 'Overlapping server', roomId, equipmentTypeId: type('server').id }).expect(201)).body;
    const otherProfile = (await call('get', `/equipment/${otherDevice.equipmentProfile.id}`).expect(200)).body;
    await place(otherProfile, rack.id, 4).expect(409);
    await place(initial, secondRack.id, 1).expect(409);
    const moved = (await place(placed, secondRack.id, 5).expect(200)).body;
    expect(moved.objectId).toBe(device.id); expect(moved.device.outletId).toBe(outlet.id);
    expect(await db.device.count({ where: { tenantId: tid, name: 'Single server' } })).toBe(1);
    await call('patch', `/racks/${secondRack.id}/layout`, tech).send({ items: [{ type: 'device', id: device.id, rackPosition: 8 }] }).expect(200);
    expect((await db.equipmentProfile.findUniqueOrThrow({ where: { deviceId: device.id } })).rackPosition).toBe(8);
    const photoRevision = (await db.rack.findUniqueOrThrow({ where: { id: secondRack.id } })).photoRevision;
    const saved = (await call('get', `/devices/${device.id}`).expect(200)).body;
    await call('patch', `/devices/${device.id}`, tech).send({ expectedUpdatedAt: saved.updatedAt, serialNumber: 'PHYSICAL-CHANGE' }).expect(200);
    expect((await db.rack.findUniqueOrThrow({ where: { id: secondRack.id } })).photoRevision).toBeGreaterThan(photoRevision);
    const archive = readBackupFile((await backup.exportArchive(tid)).data);
    expect(backup.preview(archive).issues).toEqual([]);
    const restored = await backup.import(archive);
    const restoredDevice = await db.device.findFirstOrThrow({ where: { tenantId: restored.tenantId, name: 'Single server' }, include: { equipmentProfile: { include: { rack: true } }, outlet: true } });
    expect(restoredDevice.equipmentProfile?.rack?.name).toBe('Server moved');
    expect(restoredDevice.equipmentProfile?.rackPosition).toBe(8);
    expect(restoredDevice.equipmentProfile?.rackUnits).toBe(2);
    expect(restoredDevice.equipmentProfile?.rackId).not.toBe(secondRack.id);
    expect(restoredDevice.outlet?.label).toBe('Server cable');
    const withoutRoom = await db.rack.create({ data: { tenantId: tid, name: 'Rack without room' } });
    const located = (await call('patch', `/devices/${otherDevice.id}`, tech).send({ expectedUpdatedAt: otherDevice.updatedAt, rackId: withoutRoom.id, mountMode: 'HE-belegend', rackUnits: 1, rackPosition: 1 }).expect(200)).body;
    expect(located.roomId).toBeNull(); expect(located.equipmentProfile.roomId).toBeNull();
  });
  it('creates mixed-media network ports, SD-RED WAN ports and passive rack accessories from the shared catalog', async () => {
    await create('firewall', '   ').expect(400);
    const firewall = (await create('firewall', 'Mixed media', { portCount: 6, sfpPortCount: 2 }).expect(201)).body;
    const ports = await db.port.findMany({ where: { switchId: firewall.objectId } });
    expect(ports.filter(port => port.medium === 'SFP')).toHaveLength(2);
    await create('firewall', 'Invalid SFP', { portCount: 2, sfpPortCount: 3 }).expect(400);
    const red = (await create('sd-red', 'WAN ports', { portCount: 4, wanPortCount: 2 }).expect(201)).body;
    expect((await db.port.findMany({ where: { switchId: red.objectId } })).map(port => port.name)).toEqual(expect.arrayContaining(['LAN1', 'LAN4', 'WAN1', 'WAN2']));
    const shelf = (await create('shelf', 'Fachboden').expect(201)).body;
    expect(shelf.kind).toBe('rackdevice');
    expect(type('shelf').fields.some(field => ['hostname', 'managementIp', 'portCount'].includes(field.key))).toBe(false);
    expect((await call('get', '/equipment-types').expect(200)).body.filter((entry: { key: string; archived: boolean }) => ['rack-server', 'rack-storage'].includes(entry.key)).every((entry: { archived: boolean }) => entry.archived)).toBe(true);
  });
  it('accepts an endpoint type with only a name and preserves older objects when a new required field is added', async () => {
    const minimal = { name: 'Minimal endpoint', target: 'device', icon: 'endpoint', color: '#607d8b', capabilities: type('pc').capabilities, fields: [{ key: 'name', label: 'Name', kind: 'text', section: 'Allgemein', required: true, binding: 'name' }] };
    const definition = (await call('post', '/equipment-types').send(minimal).expect(201)).body;
    const device = (await call('post', '/devices', tech).send({ name: 'Minimal device', equipmentTypeId: definition.id, equipmentValues: { name: 'Minimal device' }, mountMode: 'Freistehend', rackUnits: 0 }).expect(201)).body;
    await call('patch', `/equipment-types/${definition.id}`).send({ ...minimal, expectedUpdatedAt: definition.updatedAt, fields: [...minimal.fields, { key: 'custom_new', label: 'Neue Pflichtangabe', kind: 'text', section: 'Inventar', required: true }] }).expect(200);
    await call('patch', `/devices/${device.id}`, tech).send({ name: 'Minimal device edited', expectedUpdatedAt: device.updatedAt }).expect(200);
    await call('post', '/devices', tech).send({ name: 'New incomplete device', equipmentTypeId: definition.id }).expect(400);
  });
});
