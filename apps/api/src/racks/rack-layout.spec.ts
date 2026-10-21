import { vi } from 'vitest';
import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  RackDb,
  RackPlacement,
  assertNoOverlap,
  assertRackPositionFree,
  computeFreeSlots,
  loadRackOccupancy,
  rackItemKey,
} from './rack-layout';

const item = (type: RackPlacement['type'], id: number, position: number, units: number): RackPlacement => ({
  type,
  id,
  name: `${type}-${id}`,
  position,
  units,
});

/** Minimaler Prisma-Ersatz: nur rack.findUnique wird von rack-layout benutzt. */
function mockDb(rack: unknown): RackDb & { rack: { findUnique: import("vitest").Mock } } {
  return { rack: { findUnique: vi.fn().mockResolvedValue(rack) } } as unknown as RackDb & {
    rack: { findUnique: import("vitest").Mock };
  };
}

describe('rack-layout', () => {
  describe('assertNoOverlap', () => {
    it('akzeptiert eine überschneidungsfreie Belegung', () => {
      expect(() =>
        assertNoOverlap(12, [item('switch', 1, 1, 1), item('patchpanel', 1, 2, 2), item('rackdevice', 1, 12, 1)]),
      ).not.toThrow();
    });

    it('meldet Positionen < 1 als 400', () => {
      expect(() => assertNoOverlap(12, [item('switch', 1, 0, 1)])).toThrow(BadRequestException);
    });

    it('meldet Überstand über die Rackhöhe als 400', () => {
      expect(() => assertNoOverlap(12, [item('switch', 1, 12, 2)])).toThrow(BadRequestException);
      expect(() => assertNoOverlap(12, [item('switch', 1, 11, 2)])).not.toThrow();
    });

    it('meldet HE-Überschneidungen als 409 mit beiden Namen', () => {
      expect(() => assertNoOverlap(12, [item('switch', 1, 3, 2), item('patchpanel', 7, 4, 1)])).toThrow(
        ConflictException,
      );
      try {
        assertNoOverlap(12, [item('switch', 1, 3, 2), item('patchpanel', 7, 4, 1)]);
      } catch (e) {
        expect((e as Error).message).toContain('HE 4');
        expect((e as Error).message).toContain('patchpanel-7');
        expect((e as Error).message).toContain('switch-1');
      }
    });

    it('erlaubt direkt angrenzende Objekte', () => {
      expect(() => assertNoOverlap(4, [item('switch', 1, 1, 2), item('switch', 2, 3, 2)])).not.toThrow();
    });
  });

  describe('computeFreeSlots', () => {
    it('liefert das ganze Rack, wenn leer', () => {
      expect(computeFreeSlots(6, [])).toEqual([{ position: 1, units: 6 }]);
    });

    it('findet Lücken zwischen Objekten (von unten nach oben)', () => {
      const slots = computeFreeSlots(10, [item('switch', 1, 2, 1), item('patchpanel', 1, 5, 2)]);
      expect(slots).toEqual([
        { position: 1, units: 1 },
        { position: 3, units: 2 },
        { position: 7, units: 4 },
      ]);
    });

    it('filtert nach Mindesthöhe', () => {
      const items = [item('switch', 1, 2, 1), item('patchpanel', 1, 5, 2)];
      expect(computeFreeSlots(10, items, 2)).toEqual([
        { position: 3, units: 2 },
        { position: 7, units: 4 },
      ]);
      expect(computeFreeSlots(10, items, 5)).toEqual([]);
    });

    it('liefert nichts bei vollem Rack', () => {
      expect(computeFreeSlots(2, [item('switch', 1, 1, 2)])).toEqual([]);
    });

    it('ignoriert Anteile außerhalb des Racks (defensiv)', () => {
      expect(computeFreeSlots(3, [item('switch', 1, 3, 5), item('switch', 2, -2, 3)])).toEqual([
        { position: 1, units: 2 },
      ]);
    });
  });

  describe('rackItemKey', () => {
    it('unterscheidet Typ und ID', () => {
      expect(rackItemKey('switch', 1)).toBe('switch:1');
      expect(rackItemKey('switch', 1)).not.toBe(rackItemKey('patchpanel', 1));
    });
  });

  describe('loadRackOccupancy (gemockter Prisma-Client)', () => {
    const rackRow = {
      id: 5,
      heightUnits: 24,
      switches: [
        { id: 1, hostname: 'sw1', rackPosition: 1, rackUnits: 1 },
        { id: 2, hostname: 'sw-unmontiert', rackPosition: null, rackUnits: 1 },
      ],
      patchPanels: [{ id: 3, name: 'PP-A', rackPosition: 2, rackUnits: 2 }],
      rackDevices: [{ id: 4, name: 'USV', rackPosition: 20, rackUnits: 4 }],
    };

    it('bildet nur montierte Objekte (mit Position) ab', async () => {
      const db = mockDb(rackRow);
      const occ = await loadRackOccupancy(db, 5);
      expect(db.rack.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 5 } }));
      expect(occ).toEqual({
        rackId: 5,
        heightUnits: 24,
        items: [
          { type: 'switch', id: 1, name: 'sw1', position: 1, units: 1 },
          { type: 'patchpanel', id: 3, name: 'PP-A', position: 2, units: 2 },
          { type: 'rackdevice', id: 4, name: 'USV', position: 20, units: 4 },
        ],
      });
    });

    it('liefert null für ein unbekanntes Rack', async () => {
      expect(await loadRackOccupancy(mockDb(null), 99)).toBeNull();
    });
  });

  describe('assertRackPositionFree (gemockter Prisma-Client)', () => {
    const rackRow = {
      id: 5,
      heightUnits: 10,
      switches: [{ id: 1, hostname: 'sw1', rackPosition: 1, rackUnits: 2 }],
      patchPanels: [],
      rackDevices: [{ id: 4, name: 'USV', rackPosition: 8, rackUnits: 3 }],
    };

    it('akzeptiert eine freie Position', async () => {
      await expect(assertRackPositionFree(mockDb(rackRow), 5, item('patchpanel', 9, 3, 2))).resolves.toBeUndefined();
    });

    it('meldet Kollision mit einem anderen Objekt als 409', async () => {
      await expect(assertRackPositionFree(mockDb(rackRow), 5, item('patchpanel', 9, 2, 1))).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('nimmt das Objekt selbst aus der Prüfung aus (Verschieben/Bauhöhe ändern)', async () => {
      // sw1 belegt 1-2 und soll auf 2-3 rücken: kollidiert nur mit sich selbst -> erlaubt.
      await expect(assertRackPositionFree(mockDb(rackRow), 5, item('switch', 1, 2, 2))).resolves.toBeUndefined();
      // Gleiche ID, anderer Typ ist ein anderes Objekt -> Kollision.
      await expect(assertRackPositionFree(mockDb(rackRow), 5, item('rackdevice', 1, 2, 2))).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('meldet Überstand als 400 (Grenzfehler betreffen den Kandidaten)', async () => {
      await expect(assertRackPositionFree(mockDb(rackRow), 5, item('patchpanel', 9, 10, 2))).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('prüft nichts, wenn das Rack nicht existiert (404 kommt vom Aufrufer)', async () => {
      await expect(assertRackPositionFree(mockDb(null), 5, item('switch', 1, 0, 99))).resolves.toBeUndefined();
    });
  });
});
