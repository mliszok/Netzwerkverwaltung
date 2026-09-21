import { PortMedium, PortMode } from '@prisma/client';
import { planPortRows, PortRowCurrent } from './port-rows';

const port = (id: number, name: string, extra: Partial<PortRowCurrent> = {}): PortRowCurrent => ({
  id,
  name,
  description: null,
  speed: null,
  duplex: null,
  vlanId: null,
  mode: PortMode.ACCESS,
  medium: PortMedium.COPPER,
  ...extra,
});

describe('planPortRows', () => {
  const ports = [port(1, 'Gi1/0/1'), port(2, 'Gi1/0/2'), port(3, 'Gi1/0/3', { description: 'Drucker' })];

  it('meldet unveraenderte Zeilen als skipped (inkl. Trim und leer = null)', () => {
    const { rows, changes } = planPortRows(ports, [
      { id: 1, name: ' Gi1/0/1 ', description: '  ' },
      { id: 3, description: 'Drucker' },
    ]);
    expect(rows.map((r) => r.status)).toEqual(['skipped', 'skipped']);
    expect(changes).toEqual([]);
  });

  it('liefert nur die tatsaechlich geaenderten Felder', () => {
    const { rows, changes } = planPortRows(ports, [
      { id: 1, name: 'Gi1/0/1', description: ' Kopierer ', vlanId: 7, mode: PortMode.ACCESS },
    ]);
    expect(rows).toEqual([{ id: 1, status: 'ok' }]);
    expect(changes).toEqual([
      { id: 1, data: { description: 'Kopierer', vlanId: 7 }, before: { description: null, vlanId: null } },
    ]);
  });

  it('erlaubt den Namenstausch zweier Ports', () => {
    const { rows, changes } = planPortRows(ports, [
      { id: 1, name: 'Gi1/0/2' },
      { id: 2, name: 'Gi1/0/1' },
    ]);
    expect(rows.map((r) => r.status)).toEqual(['ok', 'ok']);
    expect(changes).toHaveLength(2);
  });

  it('erlaubt das Verschieben in einen frei werdenden Namen', () => {
    const { rows } = planPortRows(ports, [
      { id: 1, name: 'Gi1/0/2' },
      { id: 2, name: 'Gi1/0/99' },
    ]);
    expect(rows.map((r) => r.status)).toEqual(['ok', 'ok']);
  });

  it('meldet Konflikt gegen einen unveraenderten Port', () => {
    const { rows, changes } = planPortRows(ports, [
      { id: 1, name: 'Gi1/0/3' },
      { id: 2, description: 'ok' },
    ]);
    expect(rows[0]).toMatchObject({ id: 1, status: 'conflict' });
    expect(rows[0].reason).toContain('bereits vergeben');
    expect(rows[1].status).toBe('ok');
    expect(changes.map((c) => c.id)).toEqual([2]);
  });

  it('meldet Dubletten innerhalb des Requests an beiden Zeilen', () => {
    const { rows } = planPortRows(ports, [
      { id: 1, name: 'Uplink' },
      { id: 2, name: 'Uplink' },
    ]);
    expect(rows.map((r) => r.status)).toEqual(['conflict', 'conflict']);
    expect(rows[0].reason).toContain('mehrfach vergeben');
  });

  it('meldet leere Namen, doppelte IDs und fremde Ports', () => {
    const { rows } = planPortRows(ports, [
      { id: 1, name: '   ' },
      { id: 2, description: 'a' },
      { id: 2, description: 'b' },
      { id: 99, name: 'x' },
    ]);
    expect(rows.map((r) => r.status)).toEqual(['conflict', 'ok', 'conflict', 'conflict']);
  });

  it('unterscheidet Gross-/Kleinschreibung wie der Unique-Index', () => {
    const { rows } = planPortRows(ports, [{ id: 1, name: 'gi1/0/2' }]);
    expect(rows[0].status).toBe('ok');
  });
});
