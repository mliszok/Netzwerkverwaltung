import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import * as bcrypt from 'bcryptjs';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { TenantContext } from '../src/common/tenant/tenant-context.service';
import { TenantContextMiddleware } from '../src/common/tenant/tenant-context.middleware';
import { BackupService } from '../src/backup/backup.module';
import { readBackupFile, buildBackupArchive } from '../src/backup/backup-archive';

describe('Rack photo history and physical revisions', () => {
  let app: INestApplication, db: PrismaService, backup: BackupService, tenant: number, other: number;
  let rack: number, second: number, sw: number, panel: number, port: number, panelPort: number;
  let admin: string, reader: string;
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
  const api = (method: 'get' | 'post' | 'patch' | 'delete', path: string, body?: unknown, token = admin, tid = tenant) => {
    const req = request(app.getHttpServer())[method]('/api' + path).set('Authorization', 'Bearer ' + token).set('X-Tenant-Id', String(tid));
    return body === undefined ? req : req.send(body as object);
  };
  const upload = (fields: Record<string, string> = {}, token = admin, tid = tenant) => {
    const req = api('post', `/racks/${rack}/photo`, undefined, token, tid);
    for (const [key, value] of Object.entries(fields)) req.field(key, value);
    return req.attach('file', png, { filename: 'rack.png', contentType: 'image/png' });
  };
  const detail = async (id = rack) => (await api('get', '/racks/' + id).expect(200)).body;
  const confirm = async () => {
    const r = await detail();
    await api('post', `/racks/${rack}/photo-check`, { photoId: r.photo.id, expectedRevision: r.photoRevision, note: 'Physically inspected' }).expect(201);
    return detail();
  };
  beforeAll(async () => {
    if (!/^\/netzwerkverwaltung_test(?:_|$)/.test(new URL(process.env.DATABASE_URL ?? '').pathname)) throw new Error('A dedicated test database is required.');
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication(); app.setGlobalPrefix('api'); app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    const middleware = new TenantContextMiddleware(module.get(TenantContext)); app.use(middleware.use.bind(middleware));
    await app.init(); db = module.get(PrismaService); backup = module.get(BackupService);
    const suffix = Date.now();
    tenant = (await db.tenant.create({ data: { name: 'Rack photos ' + suffix } })).id;
    other = (await db.tenant.create({ data: { name: 'Rack photos foreign ' + suffix } })).id;
    for (const role of ['ADMIN', 'READER'] as const) {
      const email = `rack-photo-${role}-${suffix}@test.local`;
      await db.user.create({ data: { email, name: 'Photo ' + role, role, passwordHash: await bcrypt.hash('Photo123!', 10), tenants: { create: { tenantId: tenant } } } });
      const login = await request(app.getHttpServer()).post('/api/auth/login').send({ email, password: 'Photo123!' }).expect(200);
      if (role === 'ADMIN') admin = login.body.accessToken; else reader = login.body.accessToken;
    }
    rack = (await api('post', '/racks', { name: 'Photo Rack' }).expect(201)).body.id;
    second = (await api('post', '/racks', { name: 'Second Photo Rack' }).expect(201)).body.id;
    sw = (await api('post', '/switches', { hostname: 'Photo switch', rackId: rack, rackPosition: 30, portCount: 2 }).expect(201)).body.id;
    panel = (await api('post', '/patchpanels', { name: 'Photo panel', rackId: second, rackPosition: 20, portCount: 2 }).expect(201)).body.id;
    port = (await db.port.findFirstOrThrow({ where: { switchId: sw } })).id;
    panelPort = (await db.patchPanelPort.findFirstOrThrow({ where: { patchPanelId: panel } })).id;
  }, 60000);
  afterAll(async () => { if (app) await app.close(); });

  it('preserves upload/capture metadata and leaves old uploads unverified', async () => {
    await upload({ capturedAt: '2025-01-02T10:00:00.000Z', comment: 'Before replacement' }).expect(201);
    const r = await detail(); expect(r.photo.checkedRevision).toBeNull(); expect(r.photo.capturedAt).toBe('2025-01-02T10:00:00.000Z'); expect(r.photo.uploadedByName).toBe('Photo ADMIN');
    expect(r.photo.uploadedAt).not.toBe(r.photo.capturedAt);
    expect(r.photo.baselineRevision).toBe(0);
    expect(r.photo.data).toBeUndefined();
    await upload({ capturedAt: '2099-01-01T00:00:00.000Z' }).expect(400);
    await upload({ capturedAt: 'invalid' }).expect(400);
    await upload({ current: 'true' }).expect(409);
    expect((await api('get', `/racks/${rack}/photos`).expect(200)).body).toHaveLength(1);
  });
  it('creates append-only photo versions and checks, with stale-write protection', async () => {
    const r = await confirm();
    const revision = r.photoRevision;
    await api('patch', `/switches/${sw}`, { rackPosition: 31 }).expect(200);
    await api('post', `/racks/${rack}/photo-check`, { photoId: r.photo.id, expectedRevision: revision }).expect(409);
    await upload({ current: 'true', expectedRevision: String(revision) }).expect(409);
    const changed = await detail(); expect(changed.photoRevision).toBeGreaterThan(revision);
    await upload({ current: 'true', expectedRevision: String(changed.photoRevision), comment: 'After replacement' }).expect(201);
    const latest = await detail(); expect(latest.photo.id).not.toBe(r.photo.id); expect(latest.photo.checkedRevision).toBe(latest.photoRevision);
    const history = (await api('get', `/racks/${rack}/photos`).expect(200)).body;
    expect(history).toHaveLength(2); expect(history[1].checks[0].note).toBe('Physically inspected');
    await api('get', `/racks/${rack}/photos/${r.photo.id}`).expect(200).expect('Content-Type', /image\/png/);
    await api('post', `/racks/${rack}/photo-check`, { photoId: r.photo.id, expectedRevision: latest.photoRevision }).expect(409);
  });
  it('retains unverified status until inspection and detects subsequent changes', async () => {
    await upload().expect(201);
    const before = await detail(); expect(before.photo.checkedRevision).toBeNull(); expect(before.photo.baselineRevision).toBe(before.photoRevision);
    await api('patch', `/switches/${sw}`, { serialNumber: 'Photo replacement' }).expect(200);
    const after = await detail(); expect(after.photo.checkedRevision).toBeNull(); expect(after.photo.baselineRevision).toBeLessThan(after.photoRevision);
    await confirm();
  });
  it('ignores logical edits, no-ops, automatic status and LLDP discovery', async () => {
    const start = (await confirm()).photoRevision;
    await api('patch', `/switches/${sw}`, { managementIp: '10.99.0.1', description: 'Inventory correction', firmware: 'Updated' }).expect(200);
    await api('patch', `/switches/${sw}`, { rackPosition: 31 }).expect(200);
    await api('patch', `/ports/${port}`, { description: 'Logical note', mode: 'TRUNK' }).expect(200);
    await db.port.update({ where: { id: port }, data: { linkActive: true, linkStatusAt: new Date() } });
    const peer = await db.switch.create({ data: { tenantId: tenant, hostname: 'LLDP peer', ports: { create: { name: 'P1' } } } });
    const peerPort = await db.port.findFirstOrThrow({ where: { switchId: peer.id } });
    await db.port.update({ where: { id: port }, data: { linkedPortId: peerPort.id, linkDiscoverySource: 'LLDP' } });
    await db.port.update({ where: { id: port }, data: { linkedPortId: null } });
    await db.port.update({ where: { id: port }, data: { linkDiscoverySource: null } });
    expect((await detail()).photoRevision).toBe(start);
  });
  it('records both racks for patching and moving, including deleted hardware', async () => {
    const before = await detail(), otherBefore = await detail(second);
    await api('patch', `/ports/${port}`, { patchPanelPortId: panelPort }).expect(200);
    expect((await detail()).photoRevision).toBeGreaterThan(before.photoRevision);
    expect((await detail(second)).photoRevision).toBeGreaterThan(otherBefore.photoRevision);
    await api('patch', `/ports/${port}`, { patchPanelPortId: null }).expect(200);
    const old = await detail(), destination = await detail(second);
    // A direct transactional move also covers imports; the regular UI requires
    // removing mounted hardware first, which is independently tracked.
    await db.switch.update({ where: { id: sw }, data: { rackId: second, rackPosition: 31 } });
    expect((await detail()).photoRevision).toBeGreaterThan(old.photoRevision);
    expect((await detail(second)).photoRevision).toBeGreaterThan(destination.photoRevision);
    await db.switch.update({ where: { id: sw }, data: { rackId: rack, rackPosition: 31 } });
    const disposable = (await api('post', '/switches', { hostname: 'Removed switch', rackId: rack, rackPosition: 5, portCount: 2 }).expect(201)).body.id;
    await api('delete', `/switches/${disposable}`).expect(200);
    const changes = (await api('get', `/racks/${rack}/photo-changes`).expect(200)).body;
    expect(changes.some((item: { action: string; objectName: string }) => item.action === 'DELETE' && item.objectName === 'Removed switch')).toBe(true);
    expect(changes.find((item: { objectId: number; action: string }) => item.objectId === sw && item.action === 'UPDATE').oldValue.rackId).toBe(second);
  });
  it('captures bulk layout and ancillary rack hardware atomically', async () => {
    const before = (await detail()).photoRevision;
    await api('patch', `/racks/${rack}/layout`, { items: [{ type: 'switch', id: sw, rackPosition: 32 }] }).expect(200);
    expect((await detail()).photoRevision).toBeGreaterThan(before);
    const category = await db.rackDeviceCategory.create({ data: { tenantId: tenant, name: 'Photo UPS' } });
    const device = await db.rackDevice.create({ data: { tenantId: tenant, categoryId: category.id, rackId: rack, name: 'UPS', rackPosition: 1 } });
    const checked = await confirm();
    await db.rackDevice.delete({ where: { id: device.id } });
    expect((await detail()).photoRevision).toBeGreaterThan(checked.photoRevision);
    const start = (await detail()).photoRevision;
    await expect(db.$transaction(async tx => { await tx.switch.update({ where: { id: sw }, data: { rackPosition: 33 } }); throw new Error('abort'); })).rejects.toThrow('abort');
    expect((await detail()).photoRevision).toBe(start);
  });
  it('keeps photo history when removing the displayed photo and scopes access', async () => {
    const photo = (await detail()).photo;
    await upload({}, reader).expect(403);
    await api('post', `/racks/${rack}/photo-check`, { photoId: photo.id, expectedRevision: (await detail()).photoRevision }, reader).expect(403);
    await api('get', `/racks/${rack}/photos`, undefined, admin, other).expect(404);
    await api('get', `/racks/${rack}/photos/${photo.id}`, undefined, admin, other).expect(404);
    await api('get', `/racks/${second}/photos/${photo.id}`).expect(404);
    await api('get', `/racks/${rack}/photo-changes`, undefined, admin, other).expect(404);
    await api('get', `/racks/${rack}/photos`, undefined, reader).expect(200);
    await api('delete', `/racks/${rack}/photo`).expect(200);
    expect((await detail()).photo).toBeNull();
    expect((await api('get', `/racks/${rack}/photos`).expect(200)).body).toHaveLength(3);
    await api('get', `/racks/${rack}/photos/${photo.id}`).expect(200);
    await upload({ capturedAt: '2026-01-02T10:00:00.000Z', current: 'true', expectedRevision: String((await detail()).photoRevision) }).expect(201);
  });
  it('round-trips every photo, timestamp, check and physical revision in tenant backup', async () => {
    await api('patch', `/switches/${sw}`, { rackPosition: 33 }).expect(200);
    const original = await detail();
    const archive = await backup.exportArchive(tenant), parsed = readBackupFile(archive.data);
    expect(parsed.photos).toHaveLength(4);
    const preview = backup.preview(parsed); expect(preview.issues).toEqual([]);
    const imported = await backup.import(parsed);
    const restored = await db.rack.findFirstOrThrow({ where: { tenantId: imported.tenantId, name: 'Photo Rack' }, include: { photo: true, photos: { include: { checks: true } }, photoChanges: true } });
    expect(restored.photoRevision).toBe(original.photoRevision); expect(restored.photo!.capturedAt!.toISOString()).toBe(original.photo.capturedAt);
    expect(restored.photo!.checkedRevision).toBe(original.photo.checkedRevision); expect(restored.photos).toHaveLength(4);
    expect(restored.photos.some(p => p.checks.some(c => c.note === 'Physically inspected'))).toBe(true);
    expect(restored.photoChanges).toHaveLength(await db.rackPhotoChange.count({ where: { rackId: rack } }));
    expect(restored.photoChanges.filter(c => c.objectType === 'Switch' && c.action === 'DELETE').every(c => c.objectId < 0)).toBe(true);
    expect(backup.preview(readBackupFile((await backup.exportArchive(imported.tenantId)).data)).issues).toEqual([]);
    await expect(backup.import({ ...parsed, photos: [] })).rejects.toThrow('ZIP');
    expect(backup.preview({ ...parsed, photos: [] }).valid).toBe(false);
  });
  it('imports legacy photo archives as unverified without losing the displayed photo', async () => {
    const old = buildBackupArchive({ version: 2, tenant: { name: 'Legacy photo' }, sites: [], racks: [{ id: 9, name: 'Legacy rack' }] }, [{ rackId: 9, mimeType: 'image/png', data: new Uint8Array(png) }]);
    const imported = await backup.import(readBackupFile(old));
    const legacy = await db.rack.findFirstOrThrow({ where: { tenantId: imported.tenantId }, include: { photo: true } });
    expect(legacy.photo).not.toBeNull(); expect(legacy.photo!.checkedRevision).toBeNull(); expect(legacy.photo!.capturedAt).toBeNull(); expect(legacy.photoRevision).toBe(0);
  });
});
