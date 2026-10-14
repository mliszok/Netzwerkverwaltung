import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import * as bcrypt from 'bcryptjs';
import { mkdir, writeFile } from 'node:fs/promises';
export default async function setup() {
  const target = new URL(process.env.DATABASE_URL ?? '');
  if (!/^\/netzwerkverwaltung_test(?:_|$)/.test(target.pathname)) throw new Error('Browser tests require a dedicated test database.');
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: target.href }) });
  try {
    const suffix = Date.now();
    const tenant = await prisma.tenant.create({ data: { name: 'Browser QA ' + suffix, patchPlanningEnabled: true } });
    const secondTenant = await prisma.tenant.create({ data: { name: 'Browser other ' + suffix } });
    const email = 'browser' + suffix + '@review.test', noTenantEmail = 'empty' + suffix + '@review.test';
    const technicianEmail = 'technician' + suffix + '@review.test', readerEmail = 'reader' + suffix + '@review.test';
    await prisma.user.create({ data: { email, name: 'Browser QA', role: 'ADMIN', passwordHash: await bcrypt.hash('Review123!', 10), defaultTenantId: tenant.id } });
    await prisma.user.create({ data: { email: noTenantEmail, name: 'Reader without tenant', role: 'READER', passwordHash: await bcrypt.hash('Review123!', 10) } });
    for (const [address, role] of [[technicianEmail, 'TECHNICIAN'], [readerEmail, 'READER']] as const) {
      await prisma.user.create({ data: { email: address, name: role, role, passwordHash: await bcrypt.hash('Review123!', 10), defaultTenantId: tenant.id, tenants: { create: { tenantId: tenant.id } } } });
    }
    const site = await prisma.site.create({ data: { tenantId: tenant.id, name: 'QA Site' } });
    const rooms: number[] = [];
    for (const name of ['Haus A', 'Haus B']) {
      const building = await prisma.building.create({ data: { tenantId: tenant.id, siteId: site.id, name } });
      const floor = await prisma.floor.create({ data: { tenantId: tenant.id, buildingId: building.id, name: 'EG' } });
      rooms.push((await prisma.room.create({ data: { tenantId: tenant.id, floorId: floor.id, name: 'Raum 01' } })).id);
    }
    const rack = await prisma.rack.create({ data: { tenantId: tenant.id, roomId: rooms[0], name: 'QA Rack', heightUnits: 42 } });
    const firstRoom = await prisma.room.findUniqueOrThrow({where:{id:rooms[0]},select:{floorId:true}});
    const groupingRoom = await prisma.room.create({data:{tenantId:tenant.id,floorId:firstRoom.floorId,name:'Raum 02'}});
    await prisma.outlet.create({data:{tenantId:tenant.id,roomId:groupingRoom.id,label:'QA Raum 02 Dose'}});
    const sw = await prisma.switch.create({ data: { tenantId: tenant.id, rackId: rack.id, rackPosition: 40, hostname: 'QA Switch', portCount: 4, ports: { create: Array.from({ length: 4 }, (_, n) => ({ name: 'Gi' + (n + 1) })) } } });
    const panel = await prisma.patchPanel.create({ data: { tenantId: tenant.id, rackId: rack.id, rackPosition: 20, name: 'QA Patchfeld', portCount: 4, ports: { create: Array.from({ length: 4 }, (_, n) => ({ number: n + 1 })) } } });
    const outlet = await prisma.outlet.create({ data: { tenantId: tenant.id, roomId: rooms[0], label: 'QA Dose' } });
    const newOutlet = await prisma.outlet.create({ data: { tenantId: tenant.id, roomId: rooms[0], label: 'QA freie Dose' } });
    const externalOutlet = await prisma.outlet.create({ data: { tenantId: tenant.id, roomId: rooms[1], label: 'QA externe freie Dose' } });
    const externalOccupied = await prisma.outlet.create({ data: { tenantId: tenant.id, roomId: rooms[1], label: 'QA externe belegte Dose' } });
    await prisma.device.create({ data: { tenantId: tenant.id, name: 'QA externes Telefon', roomId: rooms[1], outletId: externalOccupied.id } });
    await prisma.outlet.create({ data: { tenantId: tenant.id, roomId: rooms[1], label: 'QA externe defekte Dose', defective: true } });
    await prisma.outlet.create({ data: { tenantId: secondTenant.id, label: 'QA mandantenfremde Dose' } });
    const otherRack = await prisma.rack.create({ data: { tenantId: tenant.id, roomId: rooms[0], name: 'QA anderes Rack', heightUnits: 42 } });
    await prisma.switch.create({ data: { tenantId: tenant.id, rackId: otherRack.id, hostname: 'QA Switch anderes Rack', portCount: 2, ports: { create: [{ name: 'Gi1' }, { name: 'Gi2' }] } } });
    await prisma.patchPanelPort.update({ where: { patchPanelId_number: { patchPanelId: panel.id, number: 1 } }, data: { outletId: outlet.id } });
    const device = await prisma.device.create({ data: { tenantId: tenant.id, name: 'QA PC', roomId: rooms[0], outletId: outlet.id, ipAddress: '10.97.0.10' } });
    const sharedOutlet = await prisma.outlet.create({ data: { tenantId: tenant.id, roomId: rooms[0], label: 'QA geteilte Dose' } });
    const sharedDevice = await prisma.device.create({ data: { tenantId: tenant.id, name: 'QA geteilter PC', type: 'PC', roomId: rooms[0], outletId: sharedOutlet.id } });
    await prisma.device.create({ data: { tenantId: tenant.id, name: 'QA geteiltes Telefon', type: 'PHONE', status: 'PLANNED', roomId: rooms[1], outletId: sharedOutlet.id } });
    const sharedPort = await prisma.patchPanelPort.update({ where: { patchPanelId_number: { patchPanelId: panel.id, number: 3 } }, data: { outletId: sharedOutlet.id } });
    await prisma.port.update({ where: { switchId_name: { switchId: sw.id, name: 'Gi3' } }, data: { patchPanelPortId: sharedPort.id, status: 'ACTIVE' } });
    await prisma.device.create({ data: { tenantId: tenant.id, name: 'QA Ersatzgerät', status: 'PLANNED' } });
    await prisma.device.create({ data: { tenantId: secondTenant.id, name: 'Other tenant device' } });
    await prisma.subnet.create({ data: { tenantId: tenant.id, name: 'QA Subnet', cidr: '10.97.0.0/24' } });
    await mkdir('test-results', { recursive: true });
    await writeFile('test-results/seed.json', JSON.stringify({ email, noTenantEmail, technicianEmail, readerEmail, tenantId: tenant.id, tenantName: tenant.name, otherTenantId: secondTenant.id, otherTenantName: secondTenant.name, rooms, rackId: rack.id, switchId: sw.id, panelId: panel.id, outletId: outlet.id, newOutletId: newOutlet.id, externalOutletId: externalOutlet.id, sharedOutletId: sharedOutlet.id, sharedDeviceId: sharedDevice.id, sharedPortId: sharedPort.id, deviceId: device.id }));
  } finally { await prisma.$disconnect(); }
}
