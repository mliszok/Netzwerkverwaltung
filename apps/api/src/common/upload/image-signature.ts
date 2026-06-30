// Erkennt den tatsaechlichen Bildtyp anhand der Datei-Signatur (Magic Bytes),
// statt sich auf den vom Client gemeldeten MIME-Typ zu verlassen (der frei
// faelschbar ist). Verhindert das Hochladen beliebiger Dateien mit
// vorgetaeuschtem image/*-Header. Deckt die ueblichen Browser-Bildformate ab.

export type DetectedImageType = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp' | 'image/bmp';

function startsWith(buf: Buffer, bytes: number[], offset = 0): boolean {
  if (buf.length < offset + bytes.length) return false;
  for (let i = 0; i < bytes.length; i++) {
    if (buf[offset + i] !== bytes[i]) return false;
  }
  return true;
}

/**
 * Liefert den erkannten Bild-MIME-Typ oder null, wenn die Signatur zu keinem
 * unterstuetzten Bildformat passt.
 */
export function detectImageType(buf: Buffer): DetectedImageType | null {
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  // JPEG: FF D8 FF
  if (startsWith(buf, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  // GIF: "GIF8"
  if (startsWith(buf, [0x47, 0x49, 0x46, 0x38])) return 'image/gif';
  // BMP: "BM"
  if (startsWith(buf, [0x42, 0x4d])) return 'image/bmp';
  // WEBP: "RIFF" .... "WEBP"
  if (startsWith(buf, [0x52, 0x49, 0x46, 0x46]) && startsWith(buf, [0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  return null;
}
