import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { JwtService } from '@nestjs/jwt';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { TenantContext } from '../src/common/tenant/tenant-context.service';
import { TenantContextMiddleware } from '../src/common/tenant/tenant-context.middleware';
import { BackupService } from '../src/backup/backup.module';
import { readBackupFile } from '../src/backup/backup-archive';

describe('Floor plans', () => {
  let app: INestApplication,
    db: PrismaService,
    backup: BackupService,
    tid: number,
    other: number,
    buildingId: number,
    floorId: number,
    roomId: number,
    wrongRoom: number,
    planId: number,
    version: string;
  let admin: string, tech: string, reader: string;
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1sAAAAASUVORK5CYII=',
    'base64',
  );
  const pdf = Buffer.from('%PDF-1.7\nTest');
  const call = (method: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string, token = admin, tenantId = tid) =>
    request(app.getHttpServer())
      [method]('/api' + path)
      .set('Authorization', 'Bearer ' + token)
      .set('X-Tenant-Id', String(tenantId));
  const upload = (token = admin, floor = floorId) =>
    call('post', '/floor-plans', token)
      .field('floorId', floor)
      .field('name', 'EG Plan')
      .field('page', 1)
      .attach('file', pdf, 'floor.pdf')
      .attach('preview', png, 'preview.png');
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
    tid = (await db.tenant.create({ data: { name: 'Plans ' + Date.now() } })).id;
    other = (await db.tenant.create({ data: { name: 'Plans other ' + Date.now() } })).id;
    for (const role of ['ADMIN', 'TECHNICIAN', 'READER'] as const) {
      const user = await db.user.create({
        data: {
          name: role,
          email: `${role}-${tid}@plans.test`,
          passwordHash: 'unused',
          role,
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
    const site = await db.site.create({ data: { tenantId: tid, name: 'Rathaus' } });
    buildingId = (await db.building.create({ data: { tenantId: tid, siteId: site.id, name: 'Building' } })).id;
    floorId = (await db.floor.create({ data: { tenantId: tid, buildingId, name: 'EG' } })).id;
    const second = await db.floor.create({ data: { tenantId: tid, buildingId, name: 'OG' } });
    roomId = (await db.room.create({ data: { tenantId: tid, floorId, name: 'Server' } })).id;
    wrongRoom = (await db.room.create({ data: { tenantId: tid, floorId: second.id, name: 'Other' } })).id;
  }, 60000);
  afterAll(async () => {
    if (app) await app.close();
  });
  it('uploads a plan for writers; rejects reader writes and nonexistent floors', async () => {
    await upload(reader).expect(403);
    await upload(tech, 2147483647).expect(404);
    const result = await upload(tech).expect(201);
    planId = result.body.id;
    version = result.body.updatedAt;
    expect(result.body.content).toBeUndefined();
    expect(result.body.width).toBe(1);
    await call('get', '/floor-plans?buildingId=' + buildingId, reader).expect(200);
  });
  it('protects metadata, preview and original across tenant boundaries', async () => {
    for (const path of [
      `/floor-plans/${planId}`,
      `/floor-plans/${planId}/file`,
      `/floor-plans/${planId}/preview`,
      '/floor-plans?buildingId=' + buildingId,
    ])
      await call('get', path, admin, other).expect(404);
    const file = await call('get', `/floor-plans/${planId}/file`, reader).expect(200);
    expect(file.headers['content-disposition']).toContain('attachment');
    expect(file.body).toEqual(pdf);
    const image = await call('get', `/floor-plans/${planId}/preview`, reader).expect(200);
    expect(image.body).toEqual(png);
  });
  it('validates same-floor areas and rejects stale/concurrent writes', async () => {
    const area = { roomId, x: 0.1, y: 0.1, width: 0.3, height: 0.3 };
    const put = (areas: object[], expectedUpdatedAt = version, token = tech) =>
      call('put', `/floor-plans/${planId}/areas`, token).send({ areas, expectedUpdatedAt });
    await put([area], version, reader).expect(403);
    await put([{ ...area, roomId: wrongRoom }]).expect(400);
    await put([{ ...area, width: 0.99 }]).expect(400);
    await put([area, area]).expect(400);
    const results = await Promise.all([put([area]), put([{ ...area, x: 0.2 }])]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    await put([area]).expect(409);
    version = results.find((r) => r.status === 200)!.body.updatedAt;
    const saved = await call('get', `/floor-plans/${planId}`).expect(200);
    expect(saved.body.areas).toHaveLength(1);
    await db.room.update({ where: { id: roomId }, data: { name: 'Renamed' } });
    expect((await call('get', `/floor-plans/${planId}`).expect(200)).body.areas[0].room.name).toBe('Renamed');
  });
  it('restores original files and room references in a new tenant', async () => {
    const parts = [
      { roomId, x: 0.1, y: 0.1, width: 0.2, height: 0.5 },
      { roomId, x: 0.1, y: 0.4, width: 0.5, height: 0.2 },
    ];
    const saved = await call('put', `/floor-plans/${planId}/areas`, tech)
      .send({ areas: parts, expectedUpdatedAt: version })
      .expect(200);
    version = saved.body.updatedAt;
    const context = await call('get', `/floor-plans/room/${roomId}`, reader).expect(200);
    expect(context.body.plans[0].areas).toHaveLength(2);
    expect(context.body.plans[0].content).toBeUndefined();
    expect(context.body.buildingId).toBe(buildingId);
    await call('get', `/floor-plans/room/${roomId}`, admin, other).expect(404);
    const archive = await backup.exportArchive(tid),
      parsed = readBackupFile(archive.data);
    expect(backup.preview(parsed).valid).toBe(true);
    const result = await backup.import(parsed);
    const restored = await db.floorPlan.findFirstOrThrow({
      where: { tenantId: result.tenantId },
      include: { areas: { include: { room: true } } },
    });
    expect(restored.content).toBe(pdf.toString('base64'));
    expect(restored.preview).toBe(png.toString('base64'));
    expect(restored.areas[0].roomId).not.toBe(roomId);
    expect(restored.areas[0].room.floorId).toBe(restored.floorId);
    expect(restored.areas).toHaveLength(2);
    expect(new Set(restored.areas.map((a) => a.roomId)).size).toBe(1);
  });
  it('keeps old plans on upload and removes mappings when a room changes floors', async () => {
    const newer = await upload().expect(201);
    expect(newer.body.id).not.toBe(planId);
    expect((await call('get', `/floor-plans/${newer.body.id}`).expect(200)).body.areas).toEqual([]);
    const context = await call('get', `/floor-plans/room/${roomId}`, reader).expect(200);
    expect(context.body.latestPlanId).toBe(newer.body.id);
    expect(context.body.plans[0].id).toBe(planId);
    const target = await db.room.findUniqueOrThrow({ where: { id: wrongRoom } });
    await call('patch', '/rooms/' + roomId)
      .send({ floorId: target.floorId })
      .expect(200);
    expect(await db.floorPlanArea.count({ where: { planId } })).toBe(0);
    expect((await call('get', `/floor-plans/room/${roomId}`, reader).expect(200)).body.plans).toEqual([]);
    await call('delete', `/floor-plans/${planId}`, tech).send({ expectedUpdatedAt: version }).expect(403);
    await call('delete', `/floor-plans/${planId}`)
      .send({ expectedUpdatedAt: new Date(0).toISOString() })
      .expect(409);
    await call('delete', `/floor-plans/${planId}`).send({ expectedUpdatedAt: version }).expect(200);
    expect(await db.room.count({ where: { id: roomId } })).toBe(1);
  });
});
