import { unzipSync, zipSync } from 'fflate';
import { buildBackupArchive, readBackupFile } from '../backup/backup-archive';
import { validateBackupDocument } from '../backup/backup-validation';
import { validPlanArea, validatePlanFiles, previewSize } from './floor-plan-validation';
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1sAAAAASUVORK5CYII=',
  'base64',
);
const content = Buffer.from('%PDF-1.7\nTest').toString('base64');
const plan = {
  id: 7,
  floorId: 3,
  name: 'EG',
  fileName: 'plan.pdf',
  contentType: 'application/pdf',
  content,
  preview: png.toString('base64'),
  width: 1,
  height: 1,
  page: 1,
};
const doc = {
  version: 1,
  sites: [{ id: 1, name: 'Site' }],
  buildings: [{ id: 2, name: 'Building', siteId: 1 }],
  floors: [
    { id: 3, name: 'EG', buildingId: 2 },
    { id: 5, name: 'OG', buildingId: 2 },
  ],
  rooms: [{ id: 4, name: 'Server', floorId: 3 }],
  floorPlans: [plan],
  floorPlanAreas: [{ planId: 7, roomId: 4, x: 0.1, y: 0.1, width: 0.4, height: 0.3 }],
};
describe('floor plan integrity and backup', () => {
  it('rejects nonfinite, out-of-bounds and degenerate areas', () => {
    const a = doc.floorPlanAreas[0];
    expect(validPlanArea(a)).toBe(true);
    for (const patch of [{ x: NaN }, { width: Infinity }, { y: -0.1 }, { height: 0 }, { x: 0.9 }, { roomId: 1.2 }])
      expect(validPlanArea({ ...a, ...patch })).toBe(false);
  });
  it('checks actual image signature and preview dimensions', () => {
    expect(previewSize(png)).toEqual({ width: 1, height: 1 });
    expect(validatePlanFiles(content, 'application/pdf', plan.preview, 1, 1)).toBeNull();
    expect(validatePlanFiles(content, 'image/png', plan.preview, 1, 1)).not.toBeNull();
    expect(validatePlanFiles(content, 'application/pdf', plan.preview, 200, 1)).not.toBeNull();
    expect(validatePlanFiles('a!aa', 'application/pdf', plan.preview, 1, 1)).not.toBeNull();
  });
  it('keeps original, preview and normalized areas in archive round trips', () => {
    expect(validateBackupDocument(doc)).toEqual([]);
    const archive = buildBackupArchive(doc, []),
      files = unzipSync(archive);
    const metadata = JSON.parse(Buffer.from(files['backup.json']).toString());
    expect(metadata.floorPlans[0].content).toBeUndefined();
    expect(files['plans/plan-7-original.bin']).toEqual(new Uint8Array(Buffer.from(content, 'base64')));
    const restored = readBackupFile(archive);
    expect(restored.doc).toEqual(doc);
    expect(validateBackupDocument(restored.doc)).toEqual([]);
    delete files['plans/plan-7-preview.bin'];
    expect(() => readBackupFile(Buffer.from(zipSync(files)))).toThrow('Plandatei fehlt');
  });
  it('rejects room mappings across floors and duplicate room areas before import', () => {
    expect(
      validateBackupDocument({ ...doc, rooms: [{ id: 4, name: 'Other floor', floorId: 5 }] }).some((i) =>
        i.message.includes('Etage'),
      ),
    ).toBe(true);
    expect(
      validateBackupDocument({ ...doc, floorPlanAreas: [...doc.floorPlanAreas, ...doc.floorPlanAreas] }).length,
    ).toBeGreaterThan(0);
  });
  it('round-trips multiple different parts of one room', () => {
    const multiple = {
      ...doc,
      floorPlanAreas: [...doc.floorPlanAreas, { ...doc.floorPlanAreas[0], x: 0.5, width: 0.2 }],
    };
    expect(validateBackupDocument(multiple)).toEqual([]);
    const restored = readBackupFile(buildBackupArchive(multiple, []));
    expect(restored.doc).toEqual(multiple);
    expect(validateBackupDocument(restored.doc)).toEqual([]);
  });
});
