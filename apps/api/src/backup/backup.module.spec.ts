import type { PrismaService } from '../prisma/prisma.service';
import { BackupService } from './backup.module';
import { buildBackupArchive, readBackupFile, type BackupPhoto } from './backup-archive';

// Prueft den heikelsten Teil des Imports: Rack-Fotos werden ueber die IM
// BACKUP enthaltene Rack-ID zugeordnet, obwohl der Import einen neuen Mandanten
// mit NEUEN IDs anlegt. Die Datenbank wird dafuer durch ein Minimal-Doppel
// ersetzt (Unit-Test, keine DB).

const dokument = {
  version: 1,
  tenant: { name: 'Musterstadt', patchPlanningEnabled: true },
  sites: [],
  racks: [
    { id: 7, name: 'Rack A', heightUnits: 42, roomId: null },
    { id: 8, name: 'Rack B', heightUnits: 42, roomId: null },
  ],
};

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01]);
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x02]);

interface FotoAufruf {
  data: { rackId: number; mimeType: string };
}

function prismaDoppel() {
  const fotos: FotoAufruf[] = [];
  let naechsteRackId = 100;
  const tx = {
    $executeRaw: () => Promise.resolve(1),
    tenant: { create: () => Promise.resolve({ id: 42 }) },
    rack: { create: () => Promise.resolve({ id: naechsteRackId++ }), update: () => Promise.resolve({}) },
    rackPhoto: {
      create: (args: FotoAufruf) => {
        fotos.push(args);
        return Promise.resolve({ id: fotos.length });
      },
    },
  };
  const prisma = {
    tenant: { findUnique: () => Promise.resolve(null) },
    $transaction: (cb: (tx: unknown) => Promise<unknown>) => cb(tx),
  };
  return { prisma: prisma as unknown as PrismaService, fotos };
}

describe('BackupService.import – Rack-Fotos', () => {
  it('ordnet Fotos ueber die neu vergebenen Rack-IDs zu', async () => {
    const { prisma, fotos } = prismaDoppel();
    const photos: BackupPhoto[] = [
      { rackId: 7, mimeType: 'image/png', data: png },
      { rackId: 8, mimeType: 'image/jpeg', data: jpeg },
    ];
    // Echter Durchlauf: packen, wieder einlesen, importieren.
    const eingelesen = readBackupFile(buildBackupArchive(dokument, photos));

    const res = (await new BackupService(prisma).import(eingelesen)) as {
      photos: { imported: number; skipped: number };
    };

    expect(res.photos).toEqual({ imported: 2, skipped: 0 });
    // Rack 7 -> 100, Rack 8 -> 101 (Reihenfolge der Anlage im Import).
    expect(fotos.map((f) => f.data.rackId)).toEqual([100, 101]);
    expect(fotos.map((f) => f.data.mimeType)).toEqual(['image/png', 'image/jpeg']);
  });

  it('ueberspringt Fotos zu unbekannten Racks, ohne den Import abzubrechen', async () => {
    const { prisma, fotos } = prismaDoppel();
    const archiv = buildBackupArchive(dokument, [
      { rackId: 7, mimeType: 'image/png', data: png },
      { rackId: 999, mimeType: 'image/png', data: png },
    ]);

    const res = (await new BackupService(prisma).import(readBackupFile(archiv))) as {
      photos: { imported: number; skipped: number };
    };

    expect(res.photos).toEqual({ imported: 1, skipped: 1 });
    expect(fotos).toHaveLength(1);
  });

  it('meldet in der Vorschau, wie viele Fotos zugeordnet werden koennen', () => {
    const { prisma } = prismaDoppel();
    const archiv = buildBackupArchive(dokument, [
      { rackId: 7, mimeType: 'image/png', data: png },
      { rackId: 999, mimeType: 'image/png', data: png },
    ]);

    // Die Vorschau liefert bei unlesbaren Dateien eine kuerzere Form – hier
    // interessiert der vollstaendige Fall.
    const vorschau = new BackupService(prisma).preview(readBackupFile(archiv)) as {
      valid: boolean;
      photos: { total: number; assignable: number };
      notes: string[];
    };

    expect(vorschau.valid).toBe(true);
    expect(vorschau.photos).toEqual({ total: 2, assignable: 1 });
    expect(vorschau.notes.join(' ')).toContain('gehören zu keinem Rack');
  });
});
