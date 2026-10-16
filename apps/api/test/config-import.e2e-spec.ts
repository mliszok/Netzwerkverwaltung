import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import * as bcrypt from 'bcryptjs';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { TenantContext } from '../src/common/tenant/tenant-context.service';
import { TenantContextMiddleware } from '../src/common/tenant/tenant-context.middleware';

describe('Configuration import', () => {
  let app: INestApplication, db: PrismaService, tenant: number, other: number;
  let admin: string, reader: string, technician: string;
  const api = (path: string, body: unknown, token = admin, tenantId = tenant) =>
    request(app.getHttpServer())
      .post('/api' + path)
      .set('Authorization', 'Bearer ' + token)
      .set('X-Tenant-Id', String(tenantId))
      .send(body as object);
  const options = {
    format: 'CISCO_IOS',
    createMissingVlans: true,
    updateVlanNames: false,
    replaceTaggedVlans: false,
    includeVlans: true,
  };
  const fixture = async (kind: 'SWITCH' | 'SD_RED' = 'SWITCH') => {
    const node = await db.switch.create({
      data: {
        tenantId: tenant,
        hostname: 'Import ' + Date.now(),
        kind,
        ports: { create: [{ name: 'Gi1/0/1', description: 'Before' }, { name: 'Gi1/0/2' }] },
      },
      include: { ports: { orderBy: { id: 'asc' } } },
    });
    return { node, path: `/import/switches/${node.id}/configuration` };
  };
  beforeAll(async () => {
    if (!/^\/netzwerkverwaltung_test(?:_|$)/.test(new URL(process.env.DATABASE_URL ?? '').pathname))
      throw new Error('Dedicated test database required');
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    const middleware = new TenantContextMiddleware(module.get(TenantContext));
    app.use(middleware.use.bind(middleware));
    await app.init();
    db = module.get(PrismaService);
    tenant = (await db.tenant.create({ data: { name: 'Config import ' + Date.now() } })).id;
    other = (await db.tenant.create({ data: { name: 'Other config import ' + Date.now() } })).id;
    for (const role of ['ADMIN', 'TECHNICIAN', 'READER'] as const) {
      const email = `config-${role}-${Date.now()}@review.test`;
      await db.user.create({
        data: {
          email,
          name: role,
          role,
          passwordHash: await bcrypt.hash('Review123!', 4),
          tenants: { create: { tenantId: tenant } },
        },
      });
      const result = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email, password: 'Review123!' })
        .expect(200);
      if (role === 'ADMIN') admin = result.body.accessToken;
      else if (role === 'READER') reader = result.body.accessToken;
      else technician = result.body.accessToken;
    }
  }, 60000);
  afterAll(async () => {
    if (app) await app.close();
  });

  it('previews without writes, applies atomically, preserves connections and never audits source credentials', async () => {
    const { node, path } = await fixture(),
      port = node.ports[0];
    const peer = node.ports[1];
    await db.port.update({ where: { id: port.id }, data: { linkedPortId: peer.id } });
    const payload = {
      ...options,
      configuration:
        'username hidden password SECRET_NEVER_AUDIT\nvlan 231\n name Office\n!\ninterface GigabitEthernet1/0/1\n description Desk\n switchport mode access\n switchport access vlan 231',
    };
    const count = await db.auditLog.count({ where: { tenantId: tenant } });
    const preview = (await api(path + '/preview', payload, technician).expect(201)).body;
    expect(preview).toMatchObject({ canApply: true, changes: 2 });
    expect(await db.vlan.count({ where: { tenantId: tenant, vlanId: 231 } })).toBe(0);
    expect(await db.auditLog.count({ where: { tenantId: tenant } })).toBe(count);
    await api(path + '/apply', { ...payload, previewToken: preview.previewToken }, technician)
      .expect(201)
      .expect(({ body }) => expect(body).toEqual({ appliedPorts: 1, createdVlans: 1, renamedVlans: 0 }));
    expect(await db.port.findUniqueOrThrow({ where: { id: port.id }, include: { vlan: true } })).toMatchObject({
      name: port.name,
      description: 'Desk',
      linkedPortId: peer.id,
      status: 'UPLINK',
      vlan: { vlanId: 231, name: 'Office' },
    });
    const logs = await db.auditLog.findMany({ where: { tenantId: tenant } });
    expect(logs).toHaveLength(count + 2);
    expect(JSON.stringify(logs)).not.toContain('SECRET_NEVER_AUDIT');
    expect(logs.find((log) => log.objectType === 'Ports')?.newValue).toMatchObject({
      via: 'configuration-import',
      description: 'Desk',
    });
    await api(path + '/apply', { ...payload, previewToken: preview.previewToken }).expect(409);
  });

  it('enforces roles, tenant boundaries, typed options and target ownership', async () => {
    const { node, path } = await fixture(),
      foreign = await fixture();
    const body = { ...options, configuration: 'interface Gi1/0/1\n description Permission check' };
    await api(path + '/preview', body, reader).expect(403);
    await api(path + '/apply', { ...body, previewToken: 'a'.repeat(64) }, reader).expect(403);
    await api(path + '/preview', body, admin, other).expect(404);
    await api(path + '/preview', { ...body, includeVlans: 'true' }).expect(400);
    await api(path + '/preview', { ...body, unexpected: true }).expect(400);
    await api(path + '/preview', { ...body, portMap: { 'Gi1/0/1': foreign.node.ports[0].id } }).expect(400);
    await api(path + '/preview', { ...body, portMap: { 'Gi1/0/1': String(node.ports[0].id) } }).expect(400);
  });

  it('requires explicit mapping or skipping and rejects duplicate target assignments', async () => {
    const { node, path } = await fixture();
    const body = {
      ...options,
      configuration: 'interface 1/1\n description First\n!\ninterface 1/2\n description Second',
    };
    const missing = (await api(path + '/preview', body).expect(201)).body;
    expect(missing.canApply).toBe(false);
    expect(missing.errors).toHaveLength(2);
    const duplicate = { ...body, portMap: { '1/1': node.ports[0].id, '1/2': node.ports[0].id } };
    expect((await api(path + '/preview', duplicate).expect(201)).body.canApply).toBe(false);
    const mapped = { ...body, portMap: { '1/1': node.ports[0].id, '1/2': 0 } };
    const preview = (await api(path + '/preview', mapped).expect(201)).body;
    expect(preview.ports[1].skipped).toBe(true);
    expect(preview.canApply).toBe(true);
    await api(path + '/apply', { ...mapped, previewToken: preview.previewToken }).expect(201);
    expect((await db.port.findUniqueOrThrow({ where: { id: node.ports[1].id } })).description).toBeNull();
  });

  it.each(['port', 'tag', 'vlan', 'options'] as const)(
    'rejects a stale %s snapshot without partial writes',
    async (change) => {
      const { node, path } = await fixture();
      const vlan = await db.vlan.create({
        data: { tenantId: tenant, vlanId: 300 + ['port', 'tag', 'vlan', 'options'].indexOf(change), name: 'Existing' },
      });
      const body = {
        ...options,
        configuration: `vlan ${vlan.vlanId}\n name Existing\n!\ninterface Gi1/0/1\n description Stale import\n switchport mode trunk\n switchport trunk allowed vlan ${vlan.vlanId}`,
      };
      const preview = (await api(path + '/preview', body).expect(201)).body;
      if (change === 'port')
        await db.port.update({ where: { id: node.ports[0].id }, data: { description: 'Concurrent edit' } });
      if (change === 'tag') await db.portTaggedVlan.create({ data: { portId: node.ports[0].id, vlanId: vlan.id } });
      if (change === 'vlan') await db.vlan.update({ where: { id: vlan.id }, data: { name: 'Concurrent name' } });
      const count = await db.auditLog.count({ where: { tenantId: tenant } });
      await api(path + '/apply', {
        ...body,
        ...(change === 'options' ? { replaceTaggedVlans: true } : {}),
        previewToken: preview.previewToken,
      }).expect(409);
      expect(await db.auditLog.count({ where: { tenantId: tenant } })).toBe(count);
      expect((await db.port.findUniqueOrThrow({ where: { id: node.ports[0].id } })).description).not.toBe(
        'Stale import',
      );
    },
  );

  it('merges tagged VLANs by default, replaces explicitly and preserves names unless opted in', async () => {
    const { node, path } = await fixture();
    const old = await db.vlan.create({ data: { tenantId: tenant, vlanId: 401, name: 'Keep old' } });
    const existing = await db.vlan.create({ data: { tenantId: tenant, vlanId: 402, name: 'Original name' } });
    await db.portTaggedVlan.create({ data: { portId: node.ports[0].id, vlanId: old.id } });
    const body = {
      ...options,
      configuration:
        'vlan 402\n name New name\n!\ninterface Gi1/0/1\n switchport mode trunk\n switchport trunk allowed vlan 402',
    };
    const merge = (await api(path + '/preview', body).expect(201)).body;
    expect(merge.ports[0].after.tagged).toEqual([401, 402]);
    expect(merge.vlans.find((v: { vlanId: number }) => v.vlanId === 402).action).toBe('KEEP');
    const replace = { ...body, replaceTaggedVlans: true, updateVlanNames: true };
    const preview = (await api(path + '/preview', replace).expect(201)).body;
    await api(path + '/apply', { ...replace, previewToken: preview.previewToken }).expect(201);
    expect(await db.portTaggedVlan.findMany({ where: { portId: node.ports[0].id } })).toEqual([
      expect.objectContaining({ vlanId: existing.id }),
    ]);
    expect((await db.vlan.findUniqueOrThrow({ where: { id: existing.id } })).name).toBe('New name');
  });

  it('blocks missing VLANs and supports description-only imports on SD-RED', async () => {
    const { node, path } = await fixture('SD_RED');
    const body = {
      ...options,
      configuration:
        'interface Gi1/0/1\n description Description only\n switchport mode access\n switchport access vlan 499',
    };
    expect((await api(path + '/preview', body).expect(201)).body.canApply).toBe(false);
    const payload = { ...body, includeVlans: false, createMissingVlans: false };
    const preview = (await api(path + '/preview', payload).expect(201)).body;
    await api(path + '/apply', { ...payload, previewToken: preview.previewToken }).expect(201);
    expect((await db.port.findUniqueOrThrow({ where: { id: node.ports[0].id } })).description).toBe('Description only');
    expect(await db.vlan.count({ where: { tenantId: tenant, vlanId: 499 } })).toBe(0);
    const target = await fixture();
    expect(
      (await api(target.path + '/preview', { ...body, createMissingVlans: false }).expect(201)).body.canApply,
    ).toBe(false);
  });
});
