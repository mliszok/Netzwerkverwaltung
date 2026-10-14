import { BadRequestException } from '@nestjs/common';
import { strFromU8, strToU8, unzipSync, zipSync, type Unzipped, type UnzipFileInfo, type Zippable } from 'fflate';
import { detectImageType, type DetectedImageType } from '../common/upload/image-signature';
import { MAX_PLAN_BYTES, MAX_PREVIEW_BYTES } from '../floor-plans/floor-plan-validation';

// Mandanten-Backup als ZIP-Archiv: `backup.json` (unveraenderter Inhalt wie
// bisher) plus die Rack-Fotos unter `photos/rack-<rackId>.<ext>`. Reine
// JSON-Dateien aelterer Versionen bleiben lesbar – `readBackupFile` erkennt das
// Format an der Signatur und liefert in beiden Faellen dasselbe Ergebnis.
//
// Gepackt/entpackt wird mit `fflate`, das bereits im Projekt liegt (Tests des
// XLSX-Exports). Damit kommt keine neue Bibliothek hinzu; eine eigene
// ZIP-Implementierung (Deflate ueber node:zlib) waere beim LESEN fremder
// Archive deutlich fehleranfaelliger.

/** Name der JSON-Datei im Archiv. */
export const BACKUP_JSON_ENTRY = 'backup.json';
/** Verzeichnis der Rack-Fotos im Archiv. */
export const PHOTO_DIR = 'photos/';

/** Groesstes zulaessiges Archiv (bzw. groesste JSON-Datei) beim Upload. */
export const MAX_ARCHIVE_BYTES = 64 * 1024 * 1024;
/** Groesse von `backup.json` NACH dem Entpacken (Schutz vor Dekompressionsbomben). */
export const MAX_JSON_BYTES = 16 * 1024 * 1024;
/** Groesse je Foto – identisch zum Rack-Foto-Upload (racks.module.ts). */
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
/** Hoechstzahl der Fotos je Archiv. */
export const MAX_PHOTOS = 250;
/** Gesamtgroesse aller entpackten Eintraege (Schutz vor Dekompressionsbomben). */
export const MAX_UNPACKED_BYTES = 128 * 1024 * 1024;

/** Ein Rack-Foto im Archiv; `rackId` ist die ID AUS DEM BACKUP, nicht die spaetere. */
export interface BackupPhoto {
  rackId: number;
  photoId?: number;
  mimeType: DetectedImageType;
  /** Eigener ArrayBuffer – Prisma 7 verlangt fuer `Bytes` genau diese Form. */
  data: Uint8Array<ArrayBuffer>;
}

/** Ergebnis des Einlesens: Dokument, Fotos und nicht abbruchwuerdige Hinweise. */
export interface ReadBackupResult {
  doc: unknown;
  photos: BackupPhoto[];
  /** Uebersprungene Archiv-Eintraege (fremde Dateien, zu gross, falscher Typ). */
  notes: string[];
}

const EXTENSION: Record<DetectedImageType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/bmp': 'bmp',
};

// Erlaubte Eintragsnamen fuer Fotos. Bewusst eng: nur `photos/rack-<zahl>.<ext>`,
// damit weder absolute Pfade (`/etc/…`, `C:\…`) noch Verzeichniswechsel (`..`)
// oder Unterverzeichnisse durchkommen.
const PHOTO_ENTRY = /^photos\/rack-(\d+)(?:-photo-(\d+))?\.[a-z0-9]{1,5}$/;
const PLAN_ENTRY = /^plans\/plan-\d+-(original|preview)\.bin$/;

// ZIP-Signatur "PK\x03\x04" am Dateianfang; alles andere behandeln wir als JSON.
const ZIP_SIGNATURE = [0x50, 0x4b, 0x03, 0x04];

/** Bekannter Bildtyp zu einem gespeicherten MIME-Typ (oder null). */
export function toImageType(mimeType: string): DetectedImageType | null {
  return mimeType in EXTENSION ? (mimeType as DetectedImageType) : null;
}

/** Dateiname eines Fotos im Archiv. */
export function photoEntryName(rackId: number, mimeType: DetectedImageType, photoId?: number): string {
  return `${PHOTO_DIR}rack-${rackId}${photoId == null ? '' : '-photo-' + photoId}.${EXTENSION[mimeType]}`;
}

/** Erkennt an der Signatur, ob die hochgeladene Datei ein ZIP-Archiv ist. */
export function isZipArchive(buf: Uint8Array): boolean {
  return buf.length >= 4 && ZIP_SIGNATURE.every((b, i) => buf[i] === b);
}

/**
 * Packt Backup-Dokument und Rack-Fotos zu einem ZIP-Archiv.
 * Fotos werden mit Stufe 0 abgelegt: PNG/JPEG sind bereits komprimiert, ein
 * zweiter Durchgang kostet nur Rechenzeit.
 */
export function buildBackupArchive(doc: unknown, photos: BackupPhoto[]): Buffer {
  const entries: Zippable = {};
  let archiveDoc = doc;
  if (doc && typeof doc === 'object' && 'floorPlans' in doc && Array.isArray(doc.floorPlans)) {
    archiveDoc = { ...doc, floorPlans: doc.floorPlans.map((plan: Record<string, unknown>) => {
      const { content, preview, ...meta } = plan;
      const contentEntry = `plans/plan-${plan.id}-original.bin`, previewEntry = `plans/plan-${plan.id}-preview.bin`;
      entries[contentEntry] = [new Uint8Array(Buffer.from(String(content), 'base64')), { level: 0 }];
      entries[previewEntry] = [new Uint8Array(Buffer.from(String(preview), 'base64')), { level: 0 }];
      return { ...meta, contentEntry, previewEntry };
    }) };
  }
  const json = strToU8(JSON.stringify(archiveDoc, null, 2));
  if (json.length > MAX_JSON_BYTES) throw new BadRequestException('Die Sicherungsmetadaten überschreiten 16 MB. Bitte eine Vollsicherung verwenden.');
  entries[BACKUP_JSON_ENTRY] = json;
  for (const p of photos) {
    entries[photoEntryName(p.rackId, p.mimeType, p.photoId)] = [p.data, { level: 0 }];
  }
  const archive = Buffer.from(zipSync(entries, { level: 6 }));
  if (archive.length > MAX_ARCHIVE_BYTES) throw new BadRequestException('Die Sicherung überschreitet 64 MB. Bitte eine Vollsicherung verwenden.');
  // Nie ein Archiv ausgeben, dessen Dateien beim Import ausgelassen würden.
  const checked = readBackupFile(archive);
  if (checked.notes.length) throw new BadRequestException('Die Sicherung überschreitet die Archivgrenzen. Bitte eine Vollsicherung verwenden.');
  return archive;
}

/**
 * Liest eine hochgeladene Sicherung: ZIP-Archiv (`backup.json` + `photos/`)
 * oder – wie bisher – eine reine JSON-Datei. Strukturell geprueft wird das
 * Dokument erst danach (backup-validation.ts); hier geht es nur um Format,
 * Grenzen und die Abwehr praeparierter Archive.
 */
export function readBackupFile(buf: Buffer): ReadBackupResult {
  if (buf.length === 0) throw new BadRequestException('Die Datei ist leer.');
  if (buf.length > MAX_ARCHIVE_BYTES) {
    throw new BadRequestException(`Die Datei ist zu groß (maximal ${mb(MAX_ARCHIVE_BYTES)} MB).`);
  }
  if (!isZipArchive(buf)) return { doc: parseJson(buf), photos: [], notes: [] };

  const notes: string[] = [];
  const files = extract(buf, notes);

  const json = files[BACKUP_JSON_ENTRY];
  if (!json) {
    throw new BadRequestException(`Das Archiv enthält keine „${BACKUP_JSON_ENTRY}".`);
  }
  if (json.length > MAX_JSON_BYTES) {
    throw new BadRequestException(`„${BACKUP_JSON_ENTRY}" ist zu groß (maximal ${mb(MAX_JSON_BYTES)} MB).`);
  }

  const photos: BackupPhoto[] = [];
  for (const [name, data] of Object.entries(files)) {
    if (name === BACKUP_JSON_ENTRY) continue;
    const match = PHOTO_ENTRY.exec(name);
    if (!match) continue; // vom Filter bereits ausgeschlossen – doppelt haelt besser
    const rackId = Number(match[1]);
    // Nach dem Entpacken erneut pruefen: die Groessenangaben im Archiv-Kopf
    // stammen vom Absender und koennen gelogen sein.
    if (data.length > MAX_PHOTO_BYTES) {
      notes.push(`„${name}" übersprungen: größer als ${mb(MAX_PHOTO_BYTES)} MB.`);
      continue;
    }
    // Echter Bildtyp aus der Signatur – wie beim Rack-Foto-Upload; die
    // Dateiendung im Archiv ist nicht massgeblich.
    const mimeType = detectImageType(Buffer.from(data));
    if (!mimeType) {
      notes.push(`„${name}" übersprungen: kein unterstütztes Bild (PNG, JPEG, GIF, WEBP, BMP).`);
      continue;
    }
    photos.push({ rackId, ...(match[2] ? { photoId: Number(match[2]) } : {}), mimeType, data });
  }

  const doc = parseJson(Buffer.from(json));
  if (photos.some(p => p.photoId != null) && (!doc || typeof doc !== 'object' || !('rackPhotos' in doc) || !Array.isArray(doc.rackPhotos))) throw new BadRequestException('Die Metadaten der Fotohistorie fehlen.');
  // A versioned photo must be present exactly once and belong to its declared
  // rack. Reject partial history imports rather than silently dropping proof.
  if (doc && typeof doc === 'object' && 'rackPhotos' in doc && Array.isArray(doc.rackPhotos)) {
    const metadata = doc.rackPhotos as { id?: unknown; rackId?: unknown }[];
    for (const item of metadata) {
      if (!item || photos.filter(p => p.photoId === item.id && p.rackId === item.rackId).length !== 1) throw new BadRequestException('Eine Fotoversion fehlt oder ist doppelt vorhanden. Es wird nichts importiert.');
    }
    if (photos.some(p => p.photoId != null && !metadata.some(item => item?.id === p.photoId && item.rackId === p.rackId))) throw new BadRequestException('Eine Fotoversion hat keine passenden Metadaten.');
  }
  if (doc && typeof doc === 'object' && 'floorPlans' in doc && Array.isArray(doc.floorPlans)) {
    for (const plan of doc.floorPlans) {
      if (!plan || typeof plan !== 'object') continue;
      for (const [field, suffix, max] of [['content', 'original', MAX_PLAN_BYTES], ['preview', 'preview', MAX_PREVIEW_BYTES]] as const) {
        const entry = plan[field + 'Entry'];
        if (entry === undefined) continue;
        if (entry !== `plans/plan-${plan.id}-${suffix}.bin` || !files[entry] || files[entry].length > max) throw new BadRequestException('Eine Plandatei fehlt oder ist ungültig. Es wird nichts importiert.');
        plan[field] = Buffer.from(files[entry]).toString('base64');
        delete plan[field + 'Entry'];
      }
    }
  }
  return { doc, photos, notes };
}

/**
 * Entpackt nur die erlaubten Eintraege. Der Filter entscheidet anhand der
 * Kopfdaten – abgelehnte Eintraege werden gar nicht erst dekomprimiert.
 */
function extract(buf: Buffer, notes: string[]): Unzipped {
  let photoCount = 0;
  let planCount = 0;
  let budget = MAX_UNPACKED_BYTES;
  const skip = (name: string, grund: string) => {
    // Nur die ersten Meldungen sammeln – ein Archiv mit tausenden Fremddateien
    // soll die Antwort nicht fluten.
    if (notes.length < 20) notes.push(`„${name}" übersprungen: ${grund}`);
    return false;
  };

  const filter = (file: UnzipFileInfo): boolean => {
    const name = file.name;
    if (name.endsWith('/')) return false; // Verzeichniseintraege brauchen wir nicht
    // Nur "store" (0) und "deflate" (8); alles andere wuerde fflate ohnehin
    // abweisen – hier sauber als Hinweis statt als Ausnahme.
    if (file.compression !== 0 && file.compression !== 8) {
      return skip(name, 'nicht unterstützte Komprimierung.');
    }
    if (file.originalSize > budget) return skip(name, 'Archiv insgesamt zu groß.');
    if (name === BACKUP_JSON_ENTRY) {
      if (file.originalSize > MAX_JSON_BYTES) {
        throw new BadRequestException(`„${BACKUP_JSON_ENTRY}" ist zu groß (maximal ${mb(MAX_JSON_BYTES)} MB).`);
      }
      budget -= file.originalSize;
      return true;
    }
    const plan = PLAN_ENTRY.exec(name);
    if (plan) {
      if (++planCount > 1000 || file.originalSize > (plan[1] === 'original' ? MAX_PLAN_BYTES : MAX_PREVIEW_BYTES)) throw new BadRequestException('Zu viele oder zu große Plandateien im Archiv.');
      budget -= file.originalSize;
      return true;
    }
    if (!PHOTO_ENTRY.test(name)) {
      return skip(name, `gehört nicht zur Sicherung (erwartet „${BACKUP_JSON_ENTRY}" oder „${PHOTO_DIR}…").`);
    }
    if (file.originalSize > MAX_PHOTO_BYTES) {
      return skip(name, `größer als ${mb(MAX_PHOTO_BYTES)} MB.`);
    }
    if (photoCount >= MAX_PHOTOS) return skip(name, `mehr als ${MAX_PHOTOS} Fotos im Archiv.`);
    photoCount++;
    budget -= file.originalSize;
    return true;
  };

  let files: Unzipped;
  try {
    files = unzipSync(new Uint8Array(buf), { filter });
  } catch (e) {
    if (e instanceof BadRequestException) throw e;
    throw new BadRequestException('Das Archiv konnte nicht gelesen werden (beschädigtes oder fremdes ZIP-Format).');
  }

  // Zweite Schranke nach dem Entpacken: die Kopfdaten koennen luegen.
  const total = Object.values(files).reduce((sum, d) => sum + d.length, 0);
  if (total > MAX_UNPACKED_BYTES) {
    throw new BadRequestException(`Das Archiv ist entpackt zu groß (maximal ${mb(MAX_UNPACKED_BYTES)} MB).`);
  }
  return files;
}

function parseJson(buf: Buffer): unknown {
  try {
    return JSON.parse(strFromU8(new Uint8Array(buf)));
  } catch {
    throw new BadRequestException('Die Sicherung enthält kein gültiges JSON.');
  }
}

function mb(bytes: number): number {
  return Math.round(bytes / (1024 * 1024));
}
