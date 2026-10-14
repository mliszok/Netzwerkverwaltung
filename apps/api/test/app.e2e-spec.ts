import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { unzipSync, strFromU8 } from 'fflate';
import * as bcrypt from 'bcryptjs';
import { JwtService } from '@nestjs/jwt';
import { createHash } from 'crypto';
import { AppModule } from '../src/app.module';
import { AuthService } from '../src/auth/auth.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { TenantContext } from '../src/common/tenant/tenant-context.service';
import { TenantContextMiddleware } from '../src/common/tenant/tenant-context.middleware';

/**
 * e2e-Tests fuer die sicherheitskritischen Kernmechanismen:
 * Auth/RBAC, Mandanten-Isolation, automatischer Port-Status und Verkabelung.
 * Laeuft gegen eine eigene Testdatenbank (.env.test).
 */
describe('Netzwerkverwaltung API (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  let t1: number;
  let t2: number;
  let adminToken: string;
  let techToken: string;
  let readerToken: string;

  const login = async (email: string, password: string) => {
    const res = await request(app.getHttpServer()).post('/api/auth/login').send({ email, password });
    return res.body.accessToken as string;
  };

  // Hilfsfunktionen fuer authentifizierte Requests inkl. Mandant.
  const get = (path: string, token: string, tenant?: number) => {
    const r = request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${token}`);
    return tenant !== undefined ? r.set('X-Tenant-Id', String(tenant)) : r;
  };
  const post = (path: string, token: string, body: object, tenant?: number) => {
    const r = request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${token}`).send(body);
    return tenant !== undefined ? r.set('X-Tenant-Id', String(tenant)) : r;
  };
  // Der Backup-Export liefert ein ZIP. Ohne eigenen Parser wuerde supertest den
  // Body als Zeichenkette behandeln und die Binaerdaten unbrauchbar machen.
  const getBinary = (path: string, token: string, tenant: number) =>
    get(path, token, tenant)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
  const postFile = (path: string, token: string, file: Buffer, name: string, tenant: number) =>
    request(app.getHttpServer())
      .post(path)
      .set('Authorization', `Bearer ${token}`)
      .set('X-Tenant-Id', String(tenant))
      .attach('file', file, name);
  const patch = (path: string, token: string, body: object, tenant?: number) => {
    const r = request(app.getHttpServer()).patch(path).set('Authorization', `Bearer ${token}`).send(body);
    return tenant !== undefined ? r.set('X-Tenant-Id', String(tenant)) : r;
  };

  beforeAll(async () => {
    if (!/^\/netzwerkverwaltung_test(?:_|$)/.test(new URL(process.env.DATABASE_URL ?? '').pathname)) throw new Error('Abbruch: Keine Testdatenbank konfiguriert.');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.getHttpAdapter().getInstance().set('trust proxy', 1);
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    const tenantMiddleware = new TenantContextMiddleware(moduleRef.get(TenantContext));
    app.use(tenantMiddleware.use.bind(tenantMiddleware));
    await app.init();
    prisma = app.get(PrismaService);

    // Sicherheitsnetz: niemals gegen eine andere als die Testdatenbank laufen.
    if (!(process.env.DATABASE_URL ?? '').includes('netzwerkverwaltung_test')) {
      throw new Error(`Abbruch: DATABASE_URL zeigt nicht auf die Testdatenbank: ${process.env.DATABASE_URL}`);
    }

    // Datenbank leeren (deterministischer Startzustand).
    await prisma.$executeRawUnsafe(
      'TRUNCATE "Device","Outlet","Port","PatchPanelPort","Switch","PatchPanel","Rack","Room","Floor","Building","Site","Vlan","UserTenant","User","Tenant","AuditLog" RESTART IDENTITY CASCADE',
    );

    const ten1 = await prisma.tenant.create({ data: { name: 'T1' } });
    const ten2 = await prisma.tenant.create({ data: { name: 'T2' } });
    t1 = ten1.id;
    t2 = ten2.id;

    await prisma.user.create({
      data: { email: 'admin@test.de', name: 'Admin', role: 'ADMIN', passwordHash: await bcrypt.hash('admin123', 10) },
    });
    await prisma.user.create({
      data: {
        email: 'tech@test.de',
        name: 'Tech',
        role: 'TECHNICIAN',
        passwordHash: await bcrypt.hash('tech123', 10),
        tenants: { create: [{ tenantId: t1 }] },
      },
    });
    await prisma.user.create({
      data: {
        email: 'reader@test.de',
        name: 'Reader',
        role: 'READER',
        passwordHash: await bcrypt.hash('reader123', 10),
        tenants: { create: [{ tenantId: t1 }] },
      },
    });

    adminToken = await login('admin@test.de', 'admin123');
    techToken = await login('tech@test.de', 'tech123');
    readerToken = await login('reader@test.de', 'reader123');
  });

  afterAll(async () => {
    await app.close();
  });

  describe('Auth & RBAC', () => {
    it('Login liefert ein Token', () => {
      expect(adminToken).toBeTruthy();
      expect(techToken).toBeTruthy();
    });

    it('register akzeptiert kein role-Feld (verhindert Rechte-Eskalation)', async () => {
      await post('/api/auth/register', adminToken, {
        email: 'x@y.de',
        name: 'X',
        password: 'Str0ngPass!2026',
        role: 'ADMIN',
      }).expect(400);
    });

    it('Reader darf nicht schreiben (403), Techniker schon (201)', async () => {
      await post('/api/vlans', readerToken, { vlanId: 10, name: 'Mgmt' }, t1).expect(403);
      const res = await post('/api/vlans', techToken, { vlanId: 10, name: 'Mgmt' }, t1).expect(201);
      expect(res.body.vlanId).toBe(10);
    });

    it('Nur Admin darf löschen', async () => {
      const v = await post('/api/vlans', techToken, { vlanId: 11, name: 'Tmp' }, t1).expect(201);
      await request(app.getHttpServer())
        .delete(`/api/vlans/${v.body.id}`)
        .set('Authorization', `Bearer ${techToken}`)
        .set('X-Tenant-Id', String(t1))
        .expect(403);
      await request(app.getHttpServer())
        .delete(`/api/vlans/${v.body.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-Id', String(t1))
        .expect(200);
    });
  });

  describe('Mandanten-Isolation', () => {
    let siteT1: number;

    it('ohne X-Tenant-Id wird der Datenzugriff abgelehnt (400)', async () => {
      await get('/api/sites', adminToken).expect(400);
    });

    it('in T1 angelegte Daten sind in T2 nicht sichtbar', async () => {
      const res = await post('/api/sites', adminToken, { name: 'Standort-T1' }, t1).expect(201);
      siteT1 = res.body.id;
      const inT1 = await get('/api/sites', adminToken, t1).expect(200);
      const inT2 = await get('/api/sites', adminToken, t2).expect(200);
      expect(inT1.body.map((s: { id: number }) => s.id)).toContain(siteT1);
      expect(inT2.body.map((s: { id: number }) => s.id)).not.toContain(siteT1);
    });

    it('Detailzugriff über Mandantengrenze hinweg liefert 404', async () => {
      await get(`/api/sites/${siteT1}`, adminToken, t2).expect(404);
      await get(`/api/sites/${siteT1}`, adminToken, t1).expect(200);
    });

    it('Reader ohne Zugriff auf T2 erhält 403', async () => {
      await get('/api/sites', readerToken, t1).expect(200);
      await get('/api/sites', readerToken, t2).expect(403);
    });

    it('VLAN-ID darf in zwei Mandanten gleich sein', async () => {
      // VLAN 10 existiert bereits in T1 (oben). In T2 erneut anlegbar.
      await post('/api/vlans', adminToken, { vlanId: 10, name: 'Mgmt-T2' }, t2).expect(201);
    });
  });

  describe('Port-Status-Automatik', () => {
    let switchId: number;
    let portId: number;
    let deviceId: number;

    beforeAll(async () => {
      const sw = await post('/api/switches', adminToken, { hostname: 'sw-test', portCount: 2 }, t1).expect(201);
      switchId = sw.body.id;
      portId = sw.body.ports[0].id;
      const dev = await post('/api/devices', adminToken, { name: 'PC-Test', type: 'PC' }, t1).expect(201);
      deviceId = dev.body.id;
    });

    const portStatus = async () => {
      const sw = await get(`/api/switches/${switchId}`, adminToken, t1).expect(200);
      return sw.body.ports.find((p: { id: number }) => p.id === portId).status;
    };

    it('frischer Port ist FREE', async () => {
      expect(await portStatus()).toBe('FREE');
    });

    it('manuelles Setzen des Status ist nicht möglich (400)', async () => {
      await patch(`/api/ports/${portId}`, adminToken, { status: 'ACTIVE' }, t1).expect(400);
    });

    it('Gerät direkt anschließen -> ACTIVE, trennen -> FREE', async () => {
      await patch(`/api/devices/${deviceId}`, adminToken, { portId }, t1).expect(200);
      expect(await portStatus()).toBe('ACTIVE');
      await patch(`/api/devices/${deviceId}`, adminToken, { portId: null }, t1).expect(200);
      expect(await portStatus()).toBe('FREE');
    });

    it('mode TRUNK -> UPLINK, ACCESS -> FREE', async () => {
      await patch(`/api/ports/${portId}`, adminToken, { mode: 'TRUNK' }, t1).expect(200);
      expect(await portStatus()).toBe('UPLINK');
      await patch(`/api/ports/${portId}`, adminToken, { mode: 'ACCESS' }, t1).expect(200);
      expect(await portStatus()).toBe('FREE');
    });

    it('direkte Port-Verbindung zu SD-RED -> UPLINK, trennen -> FREE', async () => {
      const red = await post(
        '/api/switches',
        adminToken,
        { hostname: 'red-direct', kind: 'SD_RED', portCount: 1 },
        t1,
      ).expect(201);
      const redPortId = red.body.ports[0].id;

      await patch(`/api/ports/${portId}/direct-link`, adminToken, { targetPortId: redPortId }, t1).expect(200);
      expect(await portStatus()).toBe('UPLINK');
      let redDetail = await get(`/api/switches/${red.body.id}`, adminToken, t1).expect(200);
      expect(redDetail.body.ports.find((p: { id: number }) => p.id === redPortId).status).toBe('UPLINK');

      await patch(`/api/ports/${portId}/direct-link`, adminToken, { targetPortId: null }, t1).expect(200);
      expect(await portStatus()).toBe('FREE');
      redDetail = await get(`/api/switches/${red.body.id}`, adminToken, t1).expect(200);
      expect(redDetail.body.ports.find((p: { id: number }) => p.id === redPortId).status).toBe('FREE');
    });

    it('Verkabelung Port->Patchfeld->Dose + Gerät an Dose -> ACTIVE', async () => {
      const panel = await post('/api/patchpanels', adminToken, { name: 'pp-test', portCount: 2 }, t1).expect(201);
      const ppPortId = panel.body.ports[0].id;
      const outlet = await post('/api/outlets', adminToken, { label: 'DO-test' }, t1).expect(201);

      await patch(`/api/ports/${portId}`, adminToken, { patchPanelPortId: ppPortId }, t1).expect(200);
      await patch(`/api/patchpanels/ports/${ppPortId}/link`, adminToken, { outletId: outlet.body.id }, t1).expect(200);
      expect(await portStatus()).toBe('PATCHED'); // gepatcht, noch kein Gerät an der Dose

      await patch(`/api/devices/${deviceId}`, adminToken, { outletId: outlet.body.id }, t1).expect(200);
      expect(await portStatus()).toBe('ACTIVE');

      // aufräumen: Gerät von der Dose lösen
      await patch(`/api/devices/${deviceId}`, adminToken, { outletId: null }, t1).expect(200);
      expect(await portStatus()).toBe('PATCHED');
    });
  });

  describe('Verkabelung – mandantenübergreifendes Tampering', () => {
    it('Switch-Port nicht mit Patchfeld-Port eines fremden Mandanten verbindbar (404)', async () => {
      const swT1 = await post('/api/switches', adminToken, { hostname: 'sw-tamper', portCount: 1 }, t1).expect(201);
      const portT1 = swT1.body.ports[0].id;
      const panelT2 = await post('/api/patchpanels', adminToken, { name: 'pp-T2', portCount: 1 }, t2).expect(201);
      const ppPortT2 = panelT2.body.ports[0].id;
      await patch(`/api/ports/${portT1}`, adminToken, { patchPanelPortId: ppPortT2 }, t1).expect(404);
    });

    it('Gerät nicht direkt an Switch-Port eines fremden Mandanten anschließbar (404)', async () => {
      const swT2 = await post('/api/switches', adminToken, { hostname: 'sw-T2', portCount: 1 }, t2).expect(201);
      const portT2 = swT2.body.ports[0].id;
      const devT1 = await post('/api/devices', adminToken, { name: 'dev-tamper', type: 'PC' }, t1).expect(201);
      await patch(`/api/devices/${devT1.body.id}`, adminToken, { portId: portT2 }, t1).expect(404);
    });

    it('Switch-Port nicht direkt mit Port eines fremden Mandanten verbindbar (404)', async () => {
      const swT1 = await post('/api/switches', adminToken, { hostname: 'sw-direct-t1', portCount: 1 }, t1).expect(201);
      const swT2 = await post('/api/switches', adminToken, { hostname: 'sw-direct-t2', portCount: 1 }, t2).expect(201);
      await patch(
        `/api/ports/${swT1.body.ports[0].id}/direct-link`,
        adminToken,
        { targetPortId: swT2.body.ports[0].id },
        t1,
      ).expect(404);
    });

    it('Patchfeld-Port nicht mit Dose eines fremden Mandanten verknüpfbar (404)', async () => {
      const panelT1 = await post('/api/patchpanels', adminToken, { name: 'pp-link', portCount: 1 }, t1).expect(201);
      const ppPortT1 = panelT1.body.ports[0].id;
      const outletT2 = await post('/api/outlets', adminToken, { label: 'do-T2' }, t2).expect(201);
      await patch(`/api/patchpanels/ports/${ppPortT1}/link`, adminToken, { outletId: outletT2.body.id }, t1).expect(
        404,
      );
    });
  });

  describe('Fremdschlüssel-Tampering – Stammdaten (Tenant-Isolation)', () => {
    // Legt eine vollstaendige Raumkette (Site->Building->Floor->Room) im Mandanten an
    // und liefert die Room-ID zurueck.
    const makeRoom = async (tenant: number, name: string): Promise<number> => {
      const site = await post('/api/sites', adminToken, { name: `S-${name}` }, tenant).expect(201);
      const b = await post('/api/buildings', adminToken, { name: `B-${name}`, siteId: site.body.id }, tenant).expect(
        201,
      );
      const f = await post('/api/floors', adminToken, { name: `F-${name}`, buildingId: b.body.id }, tenant).expect(201);
      const r = await post('/api/rooms', adminToken, { name: `R-${name}`, floorId: f.body.id }, tenant).expect(201);
      return r.body.id;
    };

    let roomT2: number;
    let rackT2: number;
    let vlanT2: number;

    beforeAll(async () => {
      roomT2 = await makeRoom(t2, 'tamper');
      const rack = await post('/api/racks', adminToken, { name: 'rack-T2', roomId: roomT2 }, t2).expect(201);
      rackT2 = rack.body.id;
      const vlan = await post('/api/vlans', adminToken, { vlanId: 777, name: 'vlan-T2' }, t2).expect(201);
      vlanT2 = vlan.body.id;
    });

    it('Port nicht mit VLAN eines fremden Mandanten belegbar (404)', async () => {
      const sw = await post('/api/switches', adminToken, { hostname: 'sw-vlan-tamper', portCount: 1 }, t1).expect(201);
      await patch(`/api/ports/${sw.body.ports[0].id}`, adminToken, { vlanId: vlanT2 }, t1).expect(404);
    });

    it('Rack nicht in einem Raum eines fremden Mandanten anlegbar (404)', async () => {
      await post('/api/racks', adminToken, { name: 'rack-tamper', roomId: roomT2 }, t1).expect(404);
    });

    it('Switch nicht in ein Rack eines fremden Mandanten setzbar (404)', async () => {
      await post('/api/switches', adminToken, { hostname: 'sw-rack-tamper', portCount: 1, rackId: rackT2 }, t1).expect(
        404,
      );
    });

    it('Patchfeld nicht in ein Rack eines fremden Mandanten setzbar (404)', async () => {
      await post('/api/patchpanels', adminToken, { name: 'pp-rack-tamper', portCount: 1, rackId: rackT2 }, t1).expect(
        404,
      );
    });

    it('Patchfeld-Anlage mit Dose in fremdem Raum wird abgelehnt (404)', async () => {
      await post(
        '/api/patchpanels',
        adminToken,
        { name: 'pp-outlet-tamper', portCount: 1, outlets: [{ portNumber: 1, label: 'X', roomId: roomT2 }] },
        t1,
      ).expect(404);
    });

    it('Datendose nicht in einem Raum eines fremden Mandanten anlegbar (404)', async () => {
      await post('/api/outlets', adminToken, { label: 'do-room-tamper', roomId: roomT2 }, t1).expect(404);
    });

    it('Gerät nicht in einem Raum eines fremden Mandanten anlegbar (404)', async () => {
      await post('/api/devices', adminToken, { name: 'dev-room-tamper', type: 'PC', roomId: roomT2 }, t1).expect(404);
    });

    it('Topologie-Confirm: fremder lokaler Port wird abgelehnt (400)', async () => {
      // Zwei T1-Switche + ein erkannter Nachbarschafts-Link (direkt in der DB geseedet).
      const swA = await post('/api/switches', adminToken, { hostname: 'topo-A', portCount: 1 }, t1).expect(201);
      const swB = await post('/api/switches', adminToken, { hostname: 'topo-B', portCount: 1 }, t1).expect(201);
      const swForeign = await post('/api/switches', adminToken, { hostname: 'topo-foreign', portCount: 1 }, t2).expect(
        201,
      );

      const scan = await prisma.topologyScan.create({ data: { tenantId: t1, status: 'DONE', source: 'LLDP_SNMP' } });
      const link = await prisma.neighborLink.create({
        data: {
          scanId: scan.id,
          tenantId: t1,
          localSwitchId: swA.body.id,
          localPortId: swA.body.ports[0].id,
          matchedSwitchId: swB.body.id,
          matchState: 'MATCHED',
          reviewState: 'PENDING',
        },
      });

      // Untergeschobener lokaler Port aus einem fremden Mandanten -> abgelehnt.
      await post(
        '/api/topology/links/confirm',
        adminToken,
        { neighborLinkId: link.id, localPortId: swForeign.body.ports[0].id },
        t1,
      ).expect(400);
    });
  });

  describe('Benutzerverwaltung', () => {
    it('Nicht-Admin darf die Benutzerliste nicht abrufen (403)', async () => {
      await get('/api/users', readerToken, t1).expect(403);
      await get('/api/users', adminToken, t1).expect(200);
    });

    it('Admin legt Benutzer mit Mandanten-Zuordnung an', async () => {
      const res = await post(
        '/api/users',
        adminToken,
        { name: 'Neu', email: 'neu@test.de', password: 'Str0ngPass!2026', role: 'TECHNICIAN', tenantIds: [t1] },
        t1,
      ).expect(201);
      expect(res.body.tenants.map((t: { id: number }) => t.id)).toContain(t1);
      expect(res.body).not.toHaveProperty('passwordHash');
      await request(app.getHttpServer())
        .delete(`/api/users/${res.body.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-Id', String(t1))
        .expect(200);
    });

    it('Passwort-Policy: zu kurzes oder gängiges Passwort wird abgelehnt (400)', async () => {
      await post(
        '/api/users',
        adminToken,
        { name: 'Schwach', email: 'schwach@test.de', password: 'kurz', role: 'READER', tenantIds: [t1] },
        t1,
      ).expect(400);
      await post(
        '/api/users',
        adminToken,
        { name: 'Schwach2', email: 'schwach2@test.de', password: 'Passwort1234', role: 'READER', tenantIds: [t1] },
        t1,
      ).expect(400);
    });

    it('Selbst-Update ändert den Namen, aber keine Rolle', async () => {
      await patch('/api/users/me', readerToken, { name: 'Leser neu' }, t1).expect(200);
      await patch('/api/users/me', readerToken, { role: 'ADMIN' }, t1).expect(400);
    });

    it('Standard-Mandant nur für zugängliche Mandanten setzbar', async () => {
      await patch('/api/users/me', readerToken, { defaultTenantId: t1 }, t1).expect(200);
      await patch('/api/users/me', readerToken, { defaultTenantId: t2 }, t1).expect(403);
    });
  });

  describe('Mandantenverwaltung', () => {
    it('Nicht-Admin darf keine Mandanten anlegen (403)', async () => {
      await post('/api/tenants', readerToken, { name: 'X' }, t1).expect(403);
    });

    it('Reader sieht nur zugewiesene Mandanten, Admin alle', async () => {
      const r = await get('/api/tenants', readerToken).expect(200);
      expect(r.body.map((t: { id: number }) => t.id)).toEqual([t1]);
      const a = await get('/api/tenants', adminToken).expect(200);
      expect(a.body.length).toBeGreaterThanOrEqual(2);
    });

    it('Anlegen, Umbenennen und Löschen eines leeren Mandanten', async () => {
      const created = await post('/api/tenants', adminToken, { name: 'Temp' }, t1).expect(201);
      await patch(`/api/tenants/${created.body.id}`, adminToken, { name: 'Temp-2' }, t1).expect(200);
      await request(app.getHttpServer())
        .delete(`/api/tenants/${created.body.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-Id', String(t1))
        .expect(200);
    });

    it('Mandant mit Daten lässt sich nicht löschen (409)', async () => {
      // t1 enthält Daten aus vorigen Tests.
      await request(app.getHttpServer())
        .delete(`/api/tenants/${t1}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-Id', String(t1))
        .expect(409);
    });
  });

  describe('Geräte-Anschlussregeln', () => {
    it('Gerät an einer Dose ist nicht direkt am Switch-Port anschließbar (400)', async () => {
      const sw = await post('/api/switches', adminToken, { hostname: 'sw-rule', portCount: 1 }, t1).expect(201);
      const portId = sw.body.ports[0].id;
      const outlet = await post('/api/outlets', adminToken, { label: 'do-rule' }, t1).expect(201);
      const dev = await post(
        '/api/devices',
        adminToken,
        { name: 'dev-rule', type: 'PC', outletId: outlet.body.id },
        t1,
      ).expect(201);
      await patch(`/api/devices/${dev.body.id}`, adminToken, { portId }, t1).expect(400);
    });

    it('Anlegen mit Dose UND Direktanschluss gleichzeitig wird abgelehnt (400)', async () => {
      const sw = await post('/api/switches', adminToken, { hostname: 'sw-rule2', portCount: 1 }, t1).expect(201);
      const portId = sw.body.ports[0].id;
      const outlet = await post('/api/outlets', adminToken, { label: 'do-rule2' }, t1).expect(201);
      await post(
        '/api/devices',
        adminToken,
        { name: 'dev-rule2', type: 'PC', outletId: outlet.body.id, portId },
        t1,
      ).expect(400);
    });
  });

  describe('Export', () => {
    it('ohne X-Tenant-Id wird der Export abgelehnt (400)', async () => {
      await get('/api/export/connections?format=csv', adminToken).expect(400);
    });

    it('Patchplan-Export liefert alle drei Formate mit korrektem Content-Type', async () => {
      await get('/api/export/connections?format=csv', adminToken, t1).expect(200).expect('Content-Type', /csv/);
      await get('/api/export/connections?format=xlsx', adminToken, t1)
        .expect(200)
        .expect('Content-Type', /spreadsheetml/);
      await get('/api/export/connections?format=pdf', adminToken, t1).expect(200).expect('Content-Type', /pdf/);
    });

    it('Portlisten-CSV enthält die Kopfzeile', async () => {
      const res = await get('/api/export/ports?format=csv', adminToken, t1).expect(200);
      const text = res.text ?? Buffer.from(res.body).toString('utf8');
      expect(text).toContain('Switch');
      expect(text).toContain('Endgerät');
    });
  });

  describe('Defekt-Markierung von Datendosen', () => {
    it('Dose als defekt markieren setzt das Flag', async () => {
      const outlet = await post('/api/outlets', adminToken, { label: 'do-defekt' }, t1).expect(201);
      expect(outlet.body.defective).toBe(false);
      await patch(`/api/outlets/${outlet.body.id}`, adminToken, { defective: true }, t1)
        .expect(200)
        .expect((r) => expect(r.body.defective).toBe(true));
    });

    it('Gerät lässt sich nicht an eine defekte Dose anschließen (400)', async () => {
      const outlet = await post('/api/outlets', adminToken, { label: 'do-block' }, t1).expect(201);
      await patch(`/api/outlets/${outlet.body.id}`, adminToken, { defective: true }, t1).expect(200);
      // ... weder beim Anlegen ...
      await post('/api/devices', adminToken, { name: 'dev-block', type: 'PC', outletId: outlet.body.id }, t1).expect(
        400,
      );
      // ... noch beim nachträglichen Zuweisen.
      const dev = await post('/api/devices', adminToken, { name: 'dev-block2', type: 'PC' }, t1).expect(201);
      await patch(`/api/devices/${dev.body.id}`, adminToken, { outletId: outlet.body.id }, t1).expect(400);
    });
  });

  describe('Zentrales Auditlog (Interceptor)', () => {
    it('Anlegen und Ändern einer Dose erzeugen CREATE- und UPDATE-Einträge', async () => {
      const outlet = await post('/api/outlets', adminToken, { label: 'do-audit' }, t1).expect(201);
      await patch(`/api/outlets/${outlet.body.id}`, adminToken, { defective: true }, t1).expect(200);

      const audit = await get(`/api/audit?objectType=Outlets&objectId=${outlet.body.id}`, adminToken, t1).expect(200);
      const actions = audit.body.map((e: { action: string }) => e.action);
      expect(actions).toContain('CREATE');
      expect(actions).toContain('UPDATE');

      const update = audit.body.find((e: { action: string }) => e.action === 'UPDATE');
      expect(update.newValue?.defective).toBe(true);
      expect(update.user?.name).toBe('Admin');
    });

    it('Auth-Routen landen nicht im Auditlog (kein Passwort-Leak)', async () => {
      await request(app.getHttpServer()).post('/api/auth/login').send({ email: 'admin@test.de', password: 'admin123' });
      const audit = await get('/api/audit?objectType=Auth', adminToken, t1).expect(200);
      expect(audit.body.length).toBe(0);
    });
  });

  describe('Session-/Token-Sicherheit', () => {
    const rawLogin = (email: string, password: string) =>
      request(app.getHttpServer()).post('/api/auth/login').send({ email, password });
    const refreshCookie = (res: { headers: Record<string, string | string[] | undefined> }) => {
      const raw = res.headers['set-cookie'];
      const cookies = Array.isArray(raw) ? raw : raw ? [raw] : [];
      const cookie = cookies.find((value) => value.startsWith('nv_refresh='));
      expect(cookie).toBeDefined();
      return cookie!.split(';')[0];
    };
    const rawRefresh = (cookie: string) =>
      request(app.getHttpServer()).post('/api/auth/refresh').set('Cookie', cookie).send({});

    it('Login gibt den Refresh-Token nur als geschütztes Cookie aus', async () => {
      const login = await request(app.getHttpServer())
        .post('/api/auth/login')
        .set('X-Forwarded-Proto', 'https')
        .send({ email: 'admin@test.de', password: 'admin123' })
        .expect(200);
      expect(login.body.accessToken).toBeTruthy();
      expect(login.body.refreshToken).toBeUndefined();
      const setCookie = (login.headers['set-cookie'] as unknown as string[]).join('; ');
      expect(setCookie).toContain('nv_refresh=');
      expect(setCookie).toContain('HttpOnly');
      expect(setCookie).toContain('Secure');
      expect(setCookie).toContain('SameSite=Strict');
      expect(setCookie).toContain('Path=/api/auth');
    });

    it('Refresh rotiert das Cookie; Wiederholung ist kurzzeitig idempotent und danach ungültig', async () => {
      const login = await rawLogin('admin@test.de', 'admin123').expect(200);
      const firstCookie = refreshCookie(login);
      const refreshed = await rawRefresh(firstCookie).expect(200);
      const secondCookie = refreshCookie(refreshed);
      expect(secondCookie).not.toBe(firstCookie);
      expect(refreshed.body.refreshToken).toBeUndefined();

      const repeated = await rawRefresh(firstCookie).expect(200);
      expect(refreshCookie(repeated)).toBe(secondCookie);
      const payload = JSON.parse(Buffer.from(firstCookie.split('.')[1], 'base64url').toString()) as { sid: string };
      await prisma.authSession.update({ where: { id: payload.sid }, data: { previousValidUntil: new Date(Date.now() - 1) } });
      await rawRefresh(firstCookie).expect(401);
      await rawRefresh(secondCookie).expect(200);
    });

    it('parallele Tabs bekommen denselben gültigen Refresh-Nachfolger', async () => {
      const login = await rawLogin('admin@test.de', 'admin123').expect(200);
      const cookie = refreshCookie(login);
      const results = await Promise.all([rawRefresh(cookie), rawRefresh(cookie)]);
      expect(results.map((res) => res.status)).toEqual([200, 200]);
      expect(refreshCookie(results[0])).toBe(refreshCookie(results[1]));
      await rawRefresh(refreshCookie(results[0])).expect(200);
    });

    it('unabhängige Browser bleiben angemeldet und Logout betrifft nur die eigene Sitzung', async () => {
      const login = () => request(app.getHttpServer()).post('/api/auth/login').set('X-Forwarded-For', '192.0.2.44').send({ email: 'admin@test.de', password: 'admin123' });
      const a = await login().expect(200), b = await login().expect(200);
      const renewedA = await rawRefresh(refreshCookie(a)).expect(200);
      const renewedB = await rawRefresh(refreshCookie(b)).expect(200);
      await request(app.getHttpServer()).post('/api/auth/logout').set('Authorization', 'Bearer ' + renewedA.body.accessToken).expect(200);
      await rawRefresh(refreshCookie(renewedA)).expect(401);
      await rawRefresh(refreshCookie(renewedB)).expect(200);
    });

    it('übernimmt bestehende Cookies beim Update auch bei gleichzeitigen Tabs', async () => {
      const user = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@test.de' } });
      const legacy = new JwtService().sign({ sub: user.id, email: user.email, role: user.role }, { secret: process.env.JWT_REFRESH_SECRET, expiresIn: '7d' });
      await prisma.user.update({ where: { id: user.id }, data: { refreshToken: createHash('sha256').update(legacy).digest('hex') } });
      const responses = await Promise.all([rawRefresh('nv_refresh=' + legacy), rawRefresh('nv_refresh=' + legacy)]);
      expect(responses.map(r => r.status)).toEqual([200, 200]);
      expect(refreshCookie(responses[0])).toBe(refreshCookie(responses[1]));
      expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).refreshToken).toBeNull();
      const payload = JSON.parse(Buffer.from(refreshCookie(responses[0]).split('.')[1], 'base64url').toString()) as { sid: string };
      await prisma.authSession.update({ where: { id: payload.sid }, data: { expiresAt: new Date(Date.now() - 1) } });
      await app.get(AuthService).purgeExpiredSessions();
      expect(await prisma.authSession.count({ where: { id: payload.sid } })).toBe(0);
      await rawRefresh(refreshCookie(responses[0])).expect(401);
    });

    it('Passwortänderung durch Admin macht bestehende Refresh-Token ungültig (401)', async () => {
      const u = await post(
        '/api/users',
        adminToken,
        { name: 'Sess', email: 'sess@test.de', password: 'Str0ngPass!2026', role: 'READER', tenantIds: [t1] },
        t1,
      ).expect(201);
      const login = await rawLogin('sess@test.de', 'Str0ngPass!2026').expect(200);
      // Sicherheitskritische Änderung -> gespeicherter Refresh-Token wird geleert.
      await patch(`/api/users/${u.body.id}`, adminToken, { password: 'Str0ngPass!2030' }, t1).expect(200);
      await rawRefresh(refreshCookie(login)).expect(401);
    });

    it('Rollenänderung macht bestehende Refresh-Token ungültig (401)', async () => {
      const u = await post(
        '/api/users',
        adminToken,
        { name: 'SessR', email: 'sessr@test.de', password: 'Str0ngPass!2026', role: 'READER', tenantIds: [t1] },
        t1,
      ).expect(201);
      const login = await rawLogin('sessr@test.de', 'Str0ngPass!2026').expect(200);
      await patch(`/api/users/${u.body.id}`, adminToken, { role: 'TECHNICIAN' }, t1).expect(200);
      await rawRefresh(refreshCookie(login)).expect(401);
    });

    it('reine Namensänderung lässt den Refresh-Token gültig (200)', async () => {
      const u = await post(
        '/api/users',
        adminToken,
        { name: 'SessN', email: 'sessn@test.de', password: 'Str0ngPass!2026', role: 'READER', tenantIds: [t1] },
        t1,
      ).expect(201);
      const login = await rawLogin('sessn@test.de', 'Str0ngPass!2026').expect(200);
      await patch(`/api/users/${u.body.id}`, adminToken, { name: 'SessN-neu' }, t1).expect(200);
      await rawRefresh(refreshCookie(login)).expect(200);
    });
  });

  describe('Backup Export/Import (Restore)', () => {
    it('Export und Re-Import legen einen neuen Mandanten an und erhalten kind/medium', async () => {
      // SD-RED (kind) + LWL-Patchfeld (medium) anlegen, dann exportieren/importieren.
      await post('/api/switches', adminToken, { hostname: 'sw-backup', kind: 'SD_RED', wanPortCount: 1 }, t1).expect(
        201,
      );
      await post('/api/patchpanels', adminToken, { name: 'pp-backup', medium: 'FIBER', portCount: 2 }, t1).expect(201);

      const exported = await getBinary(`/api/backup/tenant/${t1}/export`, adminToken, t1).expect(200);
      const archiv = exported.body as Buffer;
      // Im Archiv liegt backup.json; SNMP-Secrets duerfen dort NICHT auftauchen.
      const backupJson = strFromU8(unzipSync(new Uint8Array(archiv))['backup.json']);
      expect(backupJson).not.toMatch(/snmpCommunityEnc|snmpV3AuthKeyEnc|snmpV3PrivKeyEnc/);

      const imp = await postFile('/api/backup/import', adminToken, archiv, 'backup.zip', t1).expect(201);
      const newTenantId = imp.body.tenantId as number;
      expect(newTenantId).toBeTruthy();

      // Im neuen Mandanten müssen kind und medium erhalten sein.
      const sws = await get('/api/switches', adminToken, newTenantId).expect(200);
      expect(
        sws.body.some((s: { hostname: string; kind: string }) => s.hostname === 'sw-backup' && s.kind === 'SD_RED'),
      ).toBe(true);
      const panels = await get('/api/patchpanels', adminToken, newTenantId).expect(200);
      expect(
        panels.body.some((p: { name: string; medium: string }) => p.name === 'pp-backup' && p.medium === 'FIBER'),
      ).toBe(true);
    });

    it('Import mit falscher Version wird abgelehnt (400)', async () => {
      await post('/api/backup/import', adminToken, { backup: { version: 99, sites: [] } }, t1).expect(400);
    });
  });

  describe('Upload-Härtung (Rack-Foto)', () => {
    const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);

    it('lehnt Nicht-Bilder trotz image/*-MIME ab (400) und akzeptiert echte Bild-Signatur (201)', async () => {
      const rack = await post('/api/racks', adminToken, { name: 'rack-foto' }, t1).expect(201);
      const url = `/api/racks/${rack.body.id}/photo`;
      // Gefälschter MIME-Typ, aber kein Bildinhalt -> abgelehnt.
      await request(app.getHttpServer())
        .post(url)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-Id', String(t1))
        .attach('file', Buffer.from('das ist kein bild'), { filename: 'fake.png', contentType: 'image/png' })
        .expect(400);
      // Echte PNG-Signatur -> akzeptiert.
      await request(app.getHttpServer())
        .post(url)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('X-Tenant-Id', String(t1))
        .attach('file', PNG_HEADER, { filename: 'real.png', contentType: 'image/png' })
        .expect(201);
    });
  });

  describe('Health-Endpoint', () => {
    it('GET /health ist öffentlich und meldet DB-Status (200)', async () => {
      const res = await request(app.getHttpServer()).get('/api/health').expect(200);
      expect(res.body.status).toBe('ok');
      expect(res.body.db).toBe('up');
      expect(typeof res.body.version).toBe('string');
      expect(typeof res.body.uptimeSeconds).toBe('number');
    });
  });

  describe('Systemupdates', () => {
    it('meldet einem Admin den nicht konfigurierten separaten Updater', async () => {
      const res = await get('/api/system/update', adminToken).expect(200);
      expect(res.body.configured).toBe(false);
      expect(res.body.updateAvailable).toBe(false);
    });

    it('ist für Nicht-Administratoren gesperrt', async () => {
      await get('/api/system/update', readerToken, t1).expect(403);
      await get('/api/system/update', techToken, t1).expect(403);
    });

    it('startet ohne eingerichteten nv-updater keine Prüfung', async () => {
      await post('/api/system/update/check', adminToken, {}).expect(503);
    });
  });

  describe('Datenqualität / Validierung', () => {
    it('ungültige IP/MAC bei Geräten werden abgelehnt (400)', async () => {
      await post('/api/devices', adminToken, { name: 'bad-ip', type: 'PC', ipAddress: '999.1.1.1' }, t1).expect(400);
      await post(
        '/api/devices',
        adminToken,
        { name: 'bad-mac', type: 'PC', macAddress: 'ZZ:11:22:33:44:55' },
        t1,
      ).expect(400);
    });

    it('gültige IP/MAC werden akzeptiert (201)', async () => {
      await post(
        '/api/devices',
        adminToken,
        { name: 'good-net', type: 'PC', ipAddress: '10.0.0.5', macAddress: '00:11:22:33:44:55' },
        t1,
      ).expect(201);
    });

    it('doppelter Switch-Hostname im selben Mandanten wird abgelehnt (409)', async () => {
      await post('/api/switches', adminToken, { hostname: 'dup-host', portCount: 1 }, t1).expect(201);
      await post('/api/switches', adminToken, { hostname: 'dup-host', portCount: 1 }, t1).expect(409);
      // Im anderen Mandanten ist derselbe Hostname erlaubt.
      await post('/api/switches', adminToken, { hostname: 'dup-host', portCount: 1 }, t2).expect(201);
    });
  });

  describe('Geführte Workflows', () => {
    it('Backup-Vorschau meldet Mandant/Counts (valid) und falsche Version (invalid)', async () => {
      const exported = await getBinary(`/api/backup/tenant/${t1}/export`, adminToken, t1).expect(200);
      const ok = await postFile('/api/backup/preview', adminToken, exported.body as Buffer, 'backup.zip', t1).expect(
        200,
      );
      expect(ok.body.valid).toBe(true);
      expect(ok.body.tenantName).toBe('T1');
      expect(typeof ok.body.counts.switches).toBe('number');

      const bad = await post('/api/backup/preview', adminToken, { backup: { version: 99, sites: [] } }, t1).expect(200);
      expect(bad.body.valid).toBe(false);
      expect(bad.body.issues.length).toBeGreaterThan(0);
    });

    it('SNMP-Test ohne Management-IP meldet ok=false (200)', async () => {
      const sw = await post('/api/switches', adminToken, { hostname: 'sw-snmptest', portCount: 1 }, t1).expect(201);
      const res = await post(`/api/switches/${sw.body.id}/snmp-test`, adminToken, {}, t1).expect(200);
      expect(res.body.ok).toBe(false);
      expect(typeof res.body.message).toBe('string');
    });
  });
});
