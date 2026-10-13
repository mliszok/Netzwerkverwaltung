import { detectImageType } from '../common/upload/image-signature';

export const MAX_PLAN_BYTES = 20 * 1024 * 1024;
export const MAX_PREVIEW_BYTES = 8 * 1024 * 1024;
export interface PlanArea {
  roomId: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export function validPlanArea(value: unknown): value is PlanArea {
  if (!value || typeof value !== 'object') return false;
  const a = value as PlanArea;
  return (
    Number.isSafeInteger(a.roomId) &&
    a.roomId > 0 &&
    [a.x, a.y, a.width, a.height].every((v) => typeof v === 'number' && Number.isFinite(v)) &&
    a.x >= 0 &&
    a.y >= 0 &&
    a.width >= 0.001 &&
    a.height >= 0.001 &&
    a.x + a.width <= 1.000001 &&
    a.y + a.height <= 1.000001
  );
}

export function planFileType(bytes: Buffer): string | null {
  if (bytes.subarray(0, 5).toString() === '%PDF-') return 'application/pdf';
  const type = detectImageType(bytes);
  return type === 'image/png' || type === 'image/jpeg' ? type : null;
}

export function previewSize(bytes: Buffer): { width: number; height: number } | null {
  if (bytes.length < 33 || detectImageType(bytes) !== 'image/png' || bytes.subarray(12, 16).toString() !== 'IHDR')
    return null;
  const width = bytes.readUInt32BE(16),
    height = bytes.readUInt32BE(20);
  return width > 0 && height > 0 && width <= 4096 && height <= 4096 && width * height <= 16_777_216
    ? { width, height }
    : null;
}

// Identische Dateiprüfung für Upload und Backup-Import.
export function validatePlanFiles(
  content: unknown,
  type: unknown,
  preview: unknown,
  width: unknown,
  height: unknown,
): string | null {
  const decode = (v: unknown, max: number) => {
    if (typeof v !== 'string' || v.length > Math.ceil(max / 3) * 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(v) || v.length % 4)
      return null;
    const bytes = Buffer.from(v, 'base64');
    return bytes.length > 0 && bytes.length <= max && bytes.toString('base64') === v ? bytes : null;
  };
  const original = decode(content, MAX_PLAN_BYTES),
    image = decode(preview, MAX_PREVIEW_BYTES);
  if (!original || !image || !planFileType(original) || planFileType(original) !== type)
    return 'Planformat oder Dateigröße ungültig (PDF/PNG/JPG, maximal 20 MB; Vorschau maximal 8 MB).';
  const size = previewSize(image);
  if (!size || size.width !== width || size.height !== height)
    return 'PNG-Vorschau und Abmessungen stimmen nicht überein (maximal 4096 × 4096).';
  return null;
}
