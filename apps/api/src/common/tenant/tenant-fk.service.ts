import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { TenantContext } from './tenant-context.service';

/**
 * Zentrale Pruefung von Fremdschluesseln gegen den aktiven Mandanten (P0
 * Tenant-Isolation). Schreib-Endpunkte uebernehmen IDs aus dem Request-Body
 * (roomId, rackId, vlanId, patchPanelPortId, ...). Ohne Pruefung koennte ein
 * Angreifer eine fremde ID unterschieben und so mandantenuebergreifend
 * verknuepfen. Diese Helfer laden den Datensatz mandantengefiltert und werfen
 * 404, wenn er nicht zum aktiven Mandanten gehoert (kein Hinweis auf Existenz
 * in einem fremden Mandanten).
 *
 * Konvention: Wert `null`/`undefined` ist erlaubt (= Beziehung loeschen/leer)
 * und wird durchgereicht, damit Optional-Felder weiter geleert werden koennen.
 */
@Injectable()
export class TenantFkService {
  constructor(
    private prisma: PrismaService,
    private tenant: TenantContext,
  ) {}

  /** Raum muss zum aktiven Mandanten gehoeren. */
  async assertRoom(roomId?: number | null): Promise<void> {
    if (roomId == null) return;
    const tenantId = this.tenant.requireTenantId();
    const hit = await this.prisma.room.findFirst({ where: { id: roomId, tenantId }, select: { id: true } });
    if (!hit) throw new NotFoundException('Raum nicht gefunden');
  }

  /** Rack muss zum aktiven Mandanten gehoeren. */
  async assertRack(rackId?: number | null): Promise<void> {
    if (rackId == null) return;
    const tenantId = this.tenant.requireTenantId();
    const hit = await this.prisma.rack.findFirst({ where: { id: rackId, tenantId }, select: { id: true } });
    if (!hit) throw new NotFoundException('Rack nicht gefunden');
  }

  /** VLAN muss zum aktiven Mandanten gehoeren. */
  async assertVlan(vlanId?: number | null): Promise<void> {
    if (vlanId == null) return;
    const tenantId = this.tenant.requireTenantId();
    const hit = await this.prisma.vlan.findFirst({ where: { id: vlanId, tenantId }, select: { id: true } });
    if (!hit) throw new NotFoundException('VLAN nicht gefunden');
  }

  /** Switch muss zum aktiven Mandanten gehoeren. */
  async assertSwitch(switchId?: number | null): Promise<void> {
    if (switchId == null) return;
    const tenantId = this.tenant.requireTenantId();
    const hit = await this.prisma.switch.findFirst({ where: { id: switchId, tenantId }, select: { id: true } });
    if (!hit) throw new NotFoundException('Switch nicht gefunden');
  }

  /** Outlet (Datendose) muss zum aktiven Mandanten gehoeren. */
  async assertOutlet(outletId?: number | null): Promise<void> {
    if (outletId == null) return;
    const tenantId = this.tenant.requireTenantId();
    const hit = await this.prisma.outlet.findFirst({ where: { id: outletId, tenantId }, select: { id: true } });
    if (!hit) throw new NotFoundException('Datendose nicht gefunden');
  }

  /** Switch-Port muss (ueber seinen Switch) zum aktiven Mandanten gehoeren. */
  async assertPort(portId?: number | null): Promise<void> {
    if (portId == null) return;
    const tenantId = this.tenant.requireTenantId();
    const hit = await this.prisma.port.findFirst({ where: { id: portId, switch: { tenantId } }, select: { id: true } });
    if (!hit) throw new NotFoundException('Port nicht gefunden');
  }

  /** Patchfeld muss zum aktiven Mandanten gehoeren. */
  async assertPatchPanel(patchPanelId?: number | null): Promise<void> {
    if (patchPanelId == null) return;
    const tenantId = this.tenant.requireTenantId();
    const hit = await this.prisma.patchPanel.findFirst({ where: { id: patchPanelId, tenantId }, select: { id: true } });
    if (!hit) throw new NotFoundException('Patchfeld nicht gefunden');
  }

  /** Rack-Geraete-Kategorie muss zum aktiven Mandanten gehoeren. */
  async assertRackDeviceCategory(categoryId?: number | null): Promise<void> {
    if (categoryId == null) return;
    const tenantId = this.tenant.requireTenantId();
    const hit = await this.prisma.rackDeviceCategory.findFirst({
      where: { id: categoryId, tenantId },
      select: { id: true },
    });
    if (!hit) throw new NotFoundException('Kategorie nicht gefunden');
  }

  /** Patchfeld-Port muss (ueber sein Patchfeld) zum aktiven Mandanten gehoeren. */
  async assertPatchPanelPort(patchPanelPortId?: number | null): Promise<void> {
    if (patchPanelPortId == null) return;
    const tenantId = this.tenant.requireTenantId();
    const hit = await this.prisma.patchPanelPort.findFirst({
      where: { id: patchPanelPortId, patchPanel: { tenantId } },
      select: { id: true },
    });
    if (!hit) throw new NotFoundException('Patchfeld-Port nicht gefunden');
  }
}
