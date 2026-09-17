/**
 * Seed-Skript: legt einen Admin-Benutzer und eine durchgehende Beispiel-
 * Verbindungskette an (Standort -> ... -> Switch-Port -> Patchfeld -> Dose ->
 * Telefon), damit das System sofort mit realistischen Daten ausprobierbar ist.
 *
 * Ausfuehren:  npm run prisma:seed  (im Workspace apps/api)
 *
 * Produktionsschutz: Mit NODE_ENV=production wird der Seed verweigert, es sei
 * denn SEED_ALLOW_PRODUCTION=true ist gesetzt. Das Admin-Passwort kommt aus
 * SEED_ADMIN_PASSWORD (Pflicht in Produktion); ausserhalb der Produktion gilt
 * als Fallback das Entwicklungs-Standardpasswort. Fuer die produktive
 * Erstinstallation ist "bootstrap-admin" (docker-entrypoint.sh) vorgesehen.
 */
import { PrismaClient, Role, PortMode, PortStatus, DeviceType } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import * as bcrypt from 'bcryptjs';
import { isStrongPassword, MIN_PASSWORD_LENGTH } from '../src/common/validators/strong-password.validator';

const DEV_DEFAULT_PASSWORD = 'admin123';

/** Liefert das Admin-Passwort fuer den Seed oder wirft, wenn der Lauf unzulaessig ist. */
function resolveSeedConfig(): { adminEmail: string; adminPassword: string; fromEnv: boolean } {
  const isProd = process.env.NODE_ENV === 'production';
  if (isProd && process.env.SEED_ALLOW_PRODUCTION !== 'true') {
    throw new Error(
      'Seed in Produktion verweigert (NODE_ENV=production). Fuer die Erstinstallation ' +
        '"bootstrap-admin" verwenden oder den Lauf ausdruecklich mit SEED_ALLOW_PRODUCTION=true freigeben.',
    );
  }
  const adminEmail = process.env.SEED_ADMIN_EMAIL?.trim() || 'admin@example.com';
  const fromEnv = !!process.env.SEED_ADMIN_PASSWORD;
  if (!fromEnv && isProd) {
    throw new Error('SEED_ADMIN_PASSWORD muss in Produktion gesetzt sein (kein Standardpasswort).');
  }
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || DEV_DEFAULT_PASSWORD;
  if (isProd && !isStrongPassword(adminPassword)) {
    throw new Error(
      `SEED_ADMIN_PASSWORD ist zu schwach (mindestens ${MIN_PASSWORD_LENGTH} Zeichen und kein triviales Passwort).`,
    );
  }
  return { adminEmail, adminPassword, fromEnv };
}

const prisma = new PrismaClient({
  adapter: new PrismaPg(
    { connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10_000 },
    { onPoolError: (err) => console.error('[pg pool] Fehler:', err) },
  ),
});

async function main() {
  // --- Admin-Benutzer ---
  const { adminEmail, adminPassword, fromEnv } = resolveSeedConfig();
  if (!fromEnv) {
    console.warn(
      `SEED_ADMIN_PASSWORD nicht gesetzt – verwende das Entwicklungs-Standardpasswort "${DEV_DEFAULT_PASSWORD}".`,
    );
  }
  const admin = await prisma.user.upsert({
    where: { email: adminEmail },
    update: {},
    create: {
      email: adminEmail,
      name: 'Administrator',
      passwordHash: await bcrypt.hash(adminPassword, 10),
      role: Role.ADMIN,
    },
  });
  // Passwort nur ausgeben, wenn es der bekannte Entwicklungs-Standard ist.
  console.log(
    `Admin-Benutzer: ${adminEmail}${fromEnv ? ' (Passwort aus SEED_ADMIN_PASSWORD)' : ` / ${adminPassword}`}`,
  );

  // --- Standard-Mandant + Admin-Zuordnung ---
  const tenant = await prisma.tenant.upsert({
    where: { name: 'Standard-Mandant' },
    update: { patchPlanningEnabled: true },
    create: { name: 'Standard-Mandant', patchPlanningEnabled: true },
  });
  await prisma.userTenant.upsert({
    where: { userId_tenantId: { userId: admin.id, tenantId: tenant.id } },
    update: {},
    create: { userId: admin.id, tenantId: tenant.id },
  });
  const tenantId = tenant.id;

  // --- VLANs ---
  const vlanData = [
    { vlanId: 10, name: 'Management', color: '#9c27b0', description: 'Netzwerk-Management' },
    { vlanId: 20, name: 'Clients', color: '#2e7d32', description: 'Arbeitsplaetze' },
    { vlanId: 120, name: 'Voice', color: '#ed6c02', description: 'VoIP-Telefonie' },
  ];
  const vlans: Record<number, number> = {};
  for (const v of vlanData) {
    const vlan = await prisma.vlan.upsert({
      where: { tenantId_vlanId: { tenantId, vlanId: v.vlanId } },
      update: {},
      create: { ...v, tenantId },
    });
    vlans[v.vlanId] = vlan.id;
  }

  // --- Standort-Hierarchie ---
  const site = await prisma.site.create({
    data: { name: 'Hamburg', address: 'Beispielstr. 1, 20095 Hamburg', tenantId },
  });
  const building = await prisma.building.create({ data: { name: 'Hauptgebaeude', siteId: site.id, tenantId } });
  const floor = await prisma.floor.create({
    data: { name: '2. Obergeschoss', level: 2, buildingId: building.id, tenantId },
  });
  const room = await prisma.room.create({
    data: { name: 'Raum 2.14', description: 'Empfang', floorId: floor.id, tenantId },
  });

  // --- Rack ---
  const rack = await prisma.rack.create({ data: { name: 'Rack OG2-A', heightUnits: 42, roomId: room.id, tenantId } });

  // --- Switch mit 48 Ports ---
  const sw = await prisma.switch.create({
    data: {
      hostname: 'SW-OG2-01',
      vendor: 'Cisco',
      model: 'Catalyst 9200',
      managementIp: '10.10.10.5',
      serialNumber: 'FCW1234A1B2',
      firmware: '17.9.3',
      rackId: rack.id,
      rackPosition: 20,
      portCount: 48,
      description: 'Access Switch OG2',
      tenantId,
    },
  });

  // Alle 48 Ports anlegen (standardmaessig frei)
  for (let i = 1; i <= 48; i++) {
    await prisma.port.create({
      data: {
        name: `Gi1/0/${i}`,
        switchId: sw.id,
        mode: PortMode.ACCESS,
        status: PortStatus.FREE,
        speed: '1G',
        duplex: 'auto',
        vlanId: vlans[20],
      },
    });
  }
  // Uplink auf Port 48
  await prisma.port.update({
    where: { switchId_name: { switchId: sw.id, name: 'Gi1/0/48' } },
    data: { description: 'Uplink Core', mode: PortMode.TRUNK, status: PortStatus.UPLINK, vlanId: vlans[10] },
  });

  // --- Patchfeld mit 48 Ports ---
  const panel = await prisma.patchPanel.create({
    data: { name: 'PF-A', rackId: rack.id, rackPosition: 22, portCount: 48, tenantId },
  });
  for (let i = 1; i <= 48; i++) {
    await prisma.patchPanelPort.create({ data: { number: i, patchPanelId: panel.id } });
  }

  // --- Datendose ---
  const outlet = await prisma.outlet.create({
    data: { label: 'D-214-02', description: 'Arbeitsplatz Empfang', roomId: room.id, tenantId },
  });

  // --- Verbindungskette verdrahten ---
  // Patchfeld-Port 24 <-> Dose D-214-02
  const ppPort24 = await prisma.patchPanelPort.update({
    where: { patchPanelId_number: { patchPanelId: panel.id, number: 24 } },
    data: { outletId: outlet.id },
  });
  // Switch-Port Gi1/0/24 <-> Patchfeld-Port 24, VLAN Voice, aktiv
  await prisma.port.update({
    where: { switchId_name: { switchId: sw.id, name: 'Gi1/0/24' } },
    data: {
      description: 'Empfang Telefon',
      status: PortStatus.ACTIVE,
      vlanId: vlans[120],
      patchPanelPortId: ppPort24.id,
    },
  });

  // --- Endgeraet (Telefon) an der Dose ---
  await prisma.device.create({
    data: {
      name: 'Telefon Empfang',
      type: DeviceType.PHONE,
      ipAddress: '10.10.120.42',
      macAddress: 'AA:BB:CC:DD:EE:24',
      roomId: room.id,
      outletId: outlet.id,
      tenantId,
    },
  });

  console.log('Beispiel-Verbindungskette angelegt: SW-OG2-01 Gi1/0/24 -> PF-A:24 -> D-214-02 -> Telefon Empfang');
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
