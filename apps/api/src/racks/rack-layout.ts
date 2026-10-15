import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@prisma/client';

// Gemeinsame Rack-Belegungslogik (Höheneinheiten) für Switches, Patchfelder und
// Rack-Geräte. Wird vom Rack-Layout-Endpunkt (Drag & Drop) und von den
// Anlege-/Änderungs-Endpunkten der einzelnen Objekte genutzt, damit HE-
// Überschneidungen überall gleich geprüft werden.

/** Prisma-Client oder laufende Transaktion (beide haben dieselben Delegates). */
export type RackDb = PrismaClient | Prisma.TransactionClient;

export type RackItemType = 'switch' | 'patchpanel' | 'rackdevice' | 'device';

export const RACK_ITEM_LABEL: Record<RackItemType, string> = {
  switch: 'Switch',
  patchpanel: 'Patchfeld',
  rackdevice: 'Rack-Gerät',
  device: 'Endgerät',
};

/** Ein im Rack montiertes Objekt mit Position (unterste HE) und Bauhöhe. */
export interface RackPlacement {
  type: RackItemType;
  id: number;
  /** Anzeigename für Fehlermeldungen. */
  name: string;
  /** Unterste belegte Höheneinheit (1-basiert). */
  position: number;
  /** Bauhöhe in HE (>= 1). */
  units: number;
}

export interface RackOccupancy {
  rackId: number;
  heightUnits: number;
  /** Nur Objekte mit gesetzter Position. */
  items: RackPlacement[];
}

export const rackItemKey = (type: RackItemType, id: number) => `${type}:${id}`;

/**
 * Lädt alle montierten Objekte eines Racks (Switches, Patchfelder, Rack-Geräte)
 * mit Position und Bauhöhe. Wirft nicht, wenn das Rack fehlt (liefert null) –
 * die Mandantenprüfung erledigt der aufrufende Service.
 */
export async function loadRackOccupancy(db: RackDb, rackId: number): Promise<RackOccupancy | null> {
  const rack = await db.rack.findUnique({
    where: { id: rackId },
    select: {
      id: true,
      heightUnits: true,
      switches: { select: { id: true, hostname: true, rackPosition: true, rackUnits: true } },
      patchPanels: { select: { id: true, name: true, rackPosition: true, rackUnits: true } },
      rackDevices: { select: { id: true, name: true, rackPosition: true, rackUnits: true } },
      deviceMounts: { where: { deviceId: { not: null } }, select: { deviceId: true, rackPosition: true, rackUnits: true, device: { select: { name: true } } } },
    },
  });
  if (!rack) return null;
  const items: RackPlacement[] = [];
  for (const s of rack.switches) {
    if (s.rackPosition != null)
      items.push({ type: 'switch', id: s.id, name: s.hostname, position: s.rackPosition, units: s.rackUnits });
  }
  for (const p of rack.patchPanels) {
    if (p.rackPosition != null)
      items.push({ type: 'patchpanel', id: p.id, name: p.name, position: p.rackPosition, units: p.rackUnits });
  }
  for (const d of rack.rackDevices) {
    if (d.rackPosition != null)
      items.push({ type: 'rackdevice', id: d.id, name: d.name, position: d.rackPosition, units: d.rackUnits });
  }
  for (const mount of rack.deviceMounts ?? []) {
    if (mount.rackPosition != null && mount.deviceId != null && mount.device) items.push({ type: 'device', id: mount.deviceId, name: mount.device.name, position: mount.rackPosition, units: mount.rackUnits });
  }
  return { rackId: rack.id, heightUnits: rack.heightUnits, items };
}

/**
 * Prüft eine vollständige Belegung auf Rack-Grenzen und HE-Überschneidungen.
 * Grenzverletzung -> 400, Überschneidung -> 409 (Konflikt mit einem anderen Objekt).
 */
export function assertNoOverlap(heightUnits: number, placements: readonly RackPlacement[]): void {
  const occupied = new Map<number, RackPlacement>(); // HE -> Objekt
  for (const item of placements) {
    if (!Number.isInteger(item.units) || item.units < 1)
      throw new BadRequestException(`${describe(item)}: Seitliche / 0U-Geräte belegen keine Höheneinheit.`);
    if (item.position < 1) {
      throw new BadRequestException(`${describe(item)}: Rack-Position muss mindestens 1 sein.`);
    }
    const top = item.position + item.units - 1;
    if (top > heightUnits) {
      throw new BadRequestException(
        `${describe(item)} (${item.units} HE) passt an Position ${item.position} nicht in ${heightUnits} HE.`,
      );
    }
    for (let u = item.position; u <= top; u++) {
      const other = occupied.get(u);
      if (other) {
        throw new ConflictException(`Überschneidung in HE ${u}: ${describe(item)} kollidiert mit ${describe(other)}.`);
      }
      occupied.set(u, item);
    }
  }
}

/**
 * Prüft, ob `candidate` an seiner Position in das Rack passt, ohne sich mit
 * anderen Objekten zu überschneiden. Das Objekt selbst (gleicher Typ + ID)
 * wird aus der Ist-Belegung ausgenommen (Verschieben/Ändern der Bauhöhe).
 */
export async function assertRackPositionFree(db: RackDb, rackId: number, candidate: RackPlacement): Promise<void> {
  const occupancy = await loadRackOccupancy(db, rackId);
  if (!occupancy) return; // Rack existiert nicht (wird an anderer Stelle mit 404 beantwortet)
  const selfKey = rackItemKey(candidate.type, candidate.id);
  const others = occupancy.items.filter((i) => rackItemKey(i.type, i.id) !== selfKey);
  // Kandidat zuerst: Grenzfehler betreffen ihn; Überschneidungen werden beim
  // späteren Eintrag gemeldet – dafür die Ist-Belegung nach ihm einreihen.
  assertNoOverlap(occupancy.heightUnits, [candidate, ...others]);
}

export interface FreeSlot {
  /** Unterste HE des freien Blocks. */
  position: number;
  /** Höhe des freien Blocks in HE. */
  units: number;
}

/**
 * Freie zusammenhängende HE-Blöcke eines Racks (von unten nach oben). Mit
 * `minUnits` werden nur Blöcke geliefert, in die ein Objekt dieser Bauhöhe passt.
 */
export function computeFreeSlots(heightUnits: number, items: readonly RackPlacement[], minUnits = 1): FreeSlot[] {
  const used = new Array<boolean>(heightUnits + 1).fill(false);
  for (const item of items) {
    const top = Math.min(heightUnits, item.position + item.units - 1);
    for (let u = Math.max(1, item.position); u <= top; u++) used[u] = true;
  }
  const slots: FreeSlot[] = [];
  let start: number | null = null;
  for (let u = 1; u <= heightUnits + 1; u++) {
    const free = u <= heightUnits && !used[u];
    if (free && start == null) start = u;
    if (!free && start != null) {
      const units = u - start;
      if (units >= minUnits) slots.push({ position: start, units });
      start = null;
    }
  }
  return slots;
}

function describe(item: RackPlacement): string {
  return `${RACK_ITEM_LABEL[item.type]} „${item.name}"`;
}
