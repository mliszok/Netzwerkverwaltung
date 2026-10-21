import { vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { buildCabinetReport, CabinetSwitch, cabinetSwitchSelect } from './cabinet-report';
import { ExportService } from './export.module';
import { DocumentationService } from '../documentation/documentation.module';

type Port = CabinetSwitch['ports'][number];
const room = {
  id: 1,
  name: 'Technikraum',
  floor: { name: '2. OG', building: { id: 1, name: 'Haus A', site: { name: 'Rathaus' } } },
};
function port(overrides: Partial<Port> = {}): Port {
  return {
    id: 1,
    name: 'Gi1/0/1',
    medium: 'COPPER',
    status: 'FREE',
    mode: 'ACCESS',
    description: null,
    vlan: null,
    taggedVlans: [],
    device: null,
    linkedPort: null,
    linkedFrom: null,
    patchPanelPort: null,
    ...overrides,
  };
}
function sw(ports: Port[]): CabinetSwitch {
  return {
    hostname: 'SW-OG2-01',
    kind: 'SWITCH',
    vendor: null,
    model: null,
    managementIp: '192.0.2.12',
    rackPosition: 18,
    rackUnits: 2,
    rack: { name: 'NV-OG2-01', room },
    ports,
  } as CabinetSwitch;
}
const peer = { name: 'SFP1', switch: { hostname: 'SW-CORE', rack: { name: 'Core', room } } } as NonNullable<
  Port['linkedPort']
>;
const panel = {
  number: 1,
  patchPanel: { name: 'PP-A' },
  outlet: null,
  switchPort: null,
  linkedPanelPort: null,
  linkedFromPanelPort: null,
} satisfies NonNullable<Port['patchPanelPort']>;

describe('Schrankdokumentation: Anschlusswege', () => {
  it('sortiert natürlich und stellt SFP-Ports hinter die Kupferports', () => {
    const report = buildCabinetReport(
      sw([
        port({ id: 10, name: 'Gi1/0/10' }),
        port({ id: 2, name: 'Gi1/0/2' }),
        port({ id: 3, name: 'SFP1', medium: 'SFP' }),
        port(),
      ]),
    );
    expect(report.rows.map((r) => r.port)).toEqual(['Gi1/0/1', 'Gi1/0/2', 'Gi1/0/10', 'SFP1']);
    expect(report.rack).toBe('NV-OG2-01 · HE 18 - 19');
  });
  it('exportiert die ferne Dose und alle Geräte einer Patchfeld-Strecke', () => {
    const report = buildCabinetReport(
      sw([
        port({
          status: 'ACTIVE',
          patchPanelPort: {
            ...panel,
            linkedPanelPort: {
              number: 7,
              patchPanel: { name: 'PP-B' },
              switchPort: null,
              outlet: {
                label: 'D-207-01',
                defective: false,
                room: room as never,
                devices: [{ name: 'PC' }, { name: 'Telefon' }],
              },
            },
          },
        }),
      ]),
    );
    expect(report.rows[0]).toMatchObject({
      patch: 'PP-A / 1 > PP-B / 7',
      outlet: 'D-207-01',
      endpoint: 'PC\nTelefon',
      state: 'Belegt',
    });
  });
  it('berücksichtigt die Rückrichtung von Patchfeld-Strecken und Uplinks', () => {
    const report = buildCabinetReport(
      sw([
        port({
          status: 'UPLINK',
          patchPanelPort: {
            ...panel,
            linkedFromPanelPort: { number: 2, patchPanel: { name: 'LWL-Core' }, outlet: null, switchPort: peer },
          },
        }),
        port({ id: 2, name: 'Gi1/0/2', status: 'UPLINK', linkedFrom: peer }),
      ]),
    );
    expect(report.rows[0]).toMatchObject({
      patch: 'PP-A / 1 > LWL-Core / 2',
      endpoint: 'SW-CORE / SFP1',
      state: 'Uplink',
    });
    expect(report.rows[1]).toMatchObject({ patch: 'Direkt', endpoint: 'SW-CORE / SFP1', state: 'Uplink' });
  });
  it('unterscheidet frei, reserviert, fehlende und widersprüchliche Zuordnungen', () => {
    const report = buildCabinetReport(
      sw([
        port(),
        port({ id: 2, name: '2', status: 'RESERVED' }),
        port({ id: 3, name: '3', status: 'ACTIVE' }),
        port({ id: 4, name: '4', patchPanelPort: panel }),
        port({ id: 5, name: '5', status: 'UPLINK' }),
        port({ id: 6, name: '6', status: 'ERROR' }),
      ]),
    );
    expect(Object.fromEntries(report.rows.map((r) => [r.port, r.state]))).toEqual({
      'Gi1/0/1': 'Frei',
      '2': 'Reserviert',
      '3': 'Prüfen',
      '4': 'Prüfen',
      '5': 'Prüfen',
      '6': 'Fehler',
    });
  });
  it('labels an empty patch as patched without confusing it with reserved or active', () => {
    const report = buildCabinetReport(sw([port({ status: 'PATCHED', patchPanelPort: { ...panel, outlet: null } })]));
    expect(report.rows[0].state).toBe('Gepatcht');
    expect(report.rows[0].endpoint).toBe('Ohne Endgerät');
  });
  it('druckt direkte Geräte, Notizen und eindeutige untagged/tagged VLANs', () => {
    const report = buildCabinetReport(
      sw([
        port({
          status: 'ACTIVE',
          mode: 'TRUNK',
          device: { name: 'Gateway', room: room as never },
          description: 'Nicht umpatchen',
          vlan: { vlanId: 99 },
          taggedVlans: [{ vlan: { vlanId: 30 } }, { vlan: { vlanId: 10 } }],
        }),
      ]),
    );
    expect(report.rows[0]).toMatchObject({
      patch: 'Direkt',
      outlet: '-',
      endpoint: 'Gateway\nNotiz: Nicht umpatchen',
      vlan: 'Trunk: 99 U\n10, 30 T',
      state: 'Belegt',
    });
  });
  it('markiert defekte Dosen zur Prüfung', () => {
    const report = buildCabinetReport(
      sw([
        port({
          status: 'ACTIVE',
          patchPanelPort: {
            ...panel,
            outlet: {
              label: 'D-1',
              defective: true,
              room: null,
              devices: [],
            },
          },
        }),
      ]),
    );
    expect(report.rows[0].state).toBe('Prüfen');
    expect(report.rows[0].endpoint).toContain('Dose als defekt markiert');
  });
  it('behält den Gerätenamen bei Switches ohne Ports oder Standort', () => {
    const report = buildCabinetReport({ ...sw([]), rack: null });
    expect(report.hostname).toBe('SW-OG2-01');
    expect(report.rows).toEqual([]);
    expect(report.site).toBe('Standort nicht erfasst');
  });
});

describe('Schrankdokumentation: Mandantentrennung', () => {
  it('fragt ausschließlich im aktiven Mandanten ab und liefert bei fremder/unbekannter ID 404', async () => {
    const findFirst = vi.fn().mockResolvedValue(null);
    const svc = new ExportService(
      { switch: { findFirst } } as never,
      { requireTenantId: () => 7 } as never,
      {} as never,
    );
    await expect(svc.cabinetReport(42)).rejects.toBeInstanceOf(NotFoundException);
    expect(findFirst).toHaveBeenCalledWith({ where: { id: 42, tenantId: 7 }, select: cabinetSwitchSelect });
  });
  it('erzeugt den Bericht für den gefundenen Switch', async () => {
    const svc = new ExportService(
      { switch: { findFirst: vi.fn().mockResolvedValue(sw([])) } } as never,
      { requireTenantId: () => 7 } as never,
      {} as never,
    );
    expect((await svc.cabinetReport(1)).hostname).toBe('SW-OG2-01');
  });
});

describe('Schrankdokumentation: Schrank mit mehreren Switches', () => {
  it('erstellt Berichte mit Zeitstempel und einem zeitunabhängigen Fingerabdruck', async () => {
    const findFirst = vi.fn().mockResolvedValue({
      name: 'NV-OG2-01',
      heightUnits: 42,
      room,
      switches: [sw([]), { ...sw([]), hostname: 'SW-OG2-02' }],
      patchPanels: [],
      rackDevices: [],
    });
    const service = new DocumentationService(
      {
        rack: { findFirst },
        switch: { findMany: vi.fn().mockResolvedValue([]) },
      } as never,
      { requireTenantId: () => 7 } as never,
    );
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-10-09T08:00:00Z'));
      const first = await service.snapshot('rack', 42);
      expect(first.reports).toHaveLength(2);
      expect(first.reports.map((report) => report.createdAt)).toEqual([
        new Date('2026-10-09T08:00:00Z'),
        new Date('2026-10-09T08:00:00Z'),
      ]);
      expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 42, tenantId: 7 } }));
      vi.setSystemTime(new Date('2026-10-09T09:00:00Z'));
      expect((await service.snapshot('rack', 42)).fingerprint).toBe(first.fingerprint);
    } finally {
      vi.useRealTimers();
    }
  });
});
