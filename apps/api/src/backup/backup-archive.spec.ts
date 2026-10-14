import { BadRequestException } from '@nestjs/common';
import { strToU8, zipSync, type Zippable } from 'fflate';
import {
  buildBackupArchive,
  isZipArchive,
  readBackupFile,
  BACKUP_JSON_ENTRY,
  MAX_PHOTO_BYTES,
  MAX_JSON_BYTES,
  type BackupPhoto,
} from './backup-archive';

// Die Tests packen echte Archive und lesen sie wieder ein (kein Mock der
// ZIP-Bibliothek), damit auch das Format selbst geprueft wird. Die "boesen"
// Archive entstehen direkt ueber zipSync, weil buildBackupArchive nur
// unverdaechtige Namen erzeugt.

const dokument = {
  version: 1,
  tenant: { name: 'Musterstadt' },
  sites: [{ id: 1, name: 'Rathaus' }],
  racks: [
    { id: 7, name: 'Rack A' },
    { id: 8, name: 'Rack B' },
  ],
};

/** Minimal gueltiges PNG/JPEG: nur die Signatur (Magic Bytes) zaehlt. */
const png = (fuellung = 16): Uint8Array<ArrayBuffer> =>
  new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array<number>(fuellung).fill(0x42)]);
const jpeg = (): Uint8Array<ArrayBuffer> => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);

const fotos: BackupPhoto[] = [
  { rackId: 7, mimeType: 'image/png', data: png() },
  { rackId: 8, mimeType: 'image/jpeg', data: jpeg() },
];

/** Baut ein Archiv mit beliebigen (auch unerlaubten) Eintragsnamen. */
function archivMit(eintraege: Zippable): Buffer {
  return Buffer.from(zipSync({ [BACKUP_JSON_ENTRY]: strToU8(JSON.stringify(dokument)), ...eintraege }));
}

describe('buildBackupArchive / readBackupFile', () => {
  it('packt Dokument und Fotos und liest beides unveraendert wieder ein', () => {
    const archiv = buildBackupArchive(dokument, fotos);
    expect(isZipArchive(archiv)).toBe(true);

    const gelesen = readBackupFile(archiv);
    expect(gelesen.doc).toEqual(dokument);
    expect(gelesen.notes).toEqual([]);
    expect(gelesen.photos).toHaveLength(2);
    const nachRack = Object.fromEntries(gelesen.photos.map((p) => [p.rackId, p]));
    expect(nachRack[7].mimeType).toBe('image/png');
    expect(Buffer.from(nachRack[7].data)).toEqual(Buffer.from(png()));
    expect(nachRack[8].mimeType).toBe('image/jpeg');
  });

  it('liest weiterhin reine JSON-Sicherungen (alte Dateien)', () => {
    const gelesen = readBackupFile(Buffer.from(JSON.stringify(dokument)));
    expect(gelesen.doc).toEqual(dokument);
    expect(gelesen.photos).toEqual([]);
  });

  it('akzeptiert ein Archiv ohne photos/-Verzeichnis', () => {
    const gelesen = readBackupFile(buildBackupArchive(dokument, []));
    expect(gelesen.photos).toEqual([]);
    expect(gelesen.notes).toEqual([]);
  });

  it('meldet fehlendes backup.json und ungueltiges JSON', () => {
    expect(() => readBackupFile(Buffer.from(zipSync({ 'photos/rack-7.png': png() })))).toThrow(BadRequestException);
    expect(() => readBackupFile(Buffer.from(zipSync({ [BACKUP_JSON_ENTRY]: strToU8('{kein json') })))).toThrow(
      BadRequestException,
    );
    expect(() => readBackupFile(Buffer.from('kein json'))).toThrow(BadRequestException);
    expect(() => readBackupFile(Buffer.alloc(0))).toThrow(BadRequestException);
  });
});

describe('readBackupFile – Abwehr praeparierter Archive', () => {
  it('rejects missing version files and missing photo-history metadata', () => {
    expect(() => buildBackupArchive({ ...dokument, rackPhotos: [{ id: 1, rackId: 7 }] }, [])).toThrow(BadRequestException);
    expect(() => readBackupFile(archivMit({ 'photos/rack-7-photo-1.png': png() }))).toThrow(BadRequestException);
  });
  it('ignoriert Pfadwechsel (..) und absolute Pfade', () => {
    const archiv = archivMit({
      '../rack-7.png': png(),
      'photos/../../rack-7.png': png(),
      '/etc/rack-7.png': png(),
      'C:\\temp\\rack-7.png': png(),
      'photos/unter/rack-7.png': png(),
    });
    const gelesen = readBackupFile(archiv);
    expect(gelesen.photos).toEqual([]);
    expect(gelesen.notes).toHaveLength(5);
    expect(gelesen.notes.join(' ')).toContain('gehört nicht zur Sicherung');
  });

  it('ignoriert Dateien ausserhalb von photos/ und andere Dateitypen', () => {
    const archiv = archivMit({
      'readme.txt': strToU8('hallo'),
      // Richtiger Name, aber kein Bild: die Endung ist nicht massgeblich,
      // entschieden wird nach der Datei-Signatur.
      'photos/rack-7.png': strToU8('<?php echo 1; ?>'),
      'photos/rack-8.jpg': jpeg(),
    });
    const gelesen = readBackupFile(archiv);
    expect(gelesen.photos.map((p) => p.rackId)).toEqual([8]);
    expect(gelesen.notes.join(' ')).toContain('kein unterstütztes Bild');
  });

  it('ueberspringt zu grosse Fotos', () => {
    const zuGross = new Uint8Array(MAX_PHOTO_BYTES + 1024);
    zuGross.set(png(0));
    const gelesen = readBackupFile(
      archivMit({ 'photos/rack-7.png': [zuGross, { level: 0 }], 'photos/rack-8.jpg': jpeg() }),
    );
    expect(gelesen.photos.map((p) => p.rackId)).toEqual([8]);
    expect(gelesen.notes.join(' ')).toContain('größer als 5 MB');
  });

  it('lehnt eine Dekompressionsbombe ab, bevor sie entpackt wird', () => {
    // Stark komprimierbare Nullbytes: im Archiv wenige Kilobyte, entpackt weit
    // ueber der Grenze fuer backup.json.
    const bombe = Buffer.from(zipSync({ [BACKUP_JSON_ENTRY]: new Uint8Array(MAX_JSON_BYTES + 1024) }, { level: 9 }));
    expect(bombe.length).toBeLessThan(MAX_JSON_BYTES);
    expect(() => readBackupFile(bombe)).toThrow(BadRequestException);
  });
});
