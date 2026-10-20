export const RESOURCE_KINDS = ['device', 'outlet', 'patchpanel', 'port', 'panelport', 'room', 'rack', 'switch', 'rackdevice', 'patchplan', 'tenant'] as const;
export function validateAttachment(content: unknown, contentType: unknown): string | null {
  if (typeof content !== 'string' || content.length > 2_800_000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(content) || content.length % 4) return 'Ungültiger oder zu großer Dateiinhalt (maximal 2 MB).';
  const bytes = Buffer.from(content, 'base64');
  if (!bytes.length || bytes.length > 2 * 1024 * 1024 || bytes.toString('base64') !== content) return 'Ungültiger Dateiinhalt.';
  const accepted = contentType === 'application/pdf' ? bytes.subarray(0, 5).toString() === '%PDF-'
    : contentType === 'image/png' ? bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
    : contentType === 'image/jpeg' ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
    : contentType === 'image/webp' ? bytes.subarray(0,4).toString() === 'RIFF' && bytes.subarray(8,12).toString() === 'WEBP'
    : contentType === 'text/plain' ? !bytes.includes(0) && Buffer.from(bytes.toString('utf8')).equals(bytes) : false;
  return accepted ? null : 'Erlaubt sind PDF, PNG, JPEG, WebP und UTF-8-Text mit passendem Dateiinhalt.';
}
export function validateCable(data: Record<string, unknown>): string | null {
  const allowed = ['cableId', 'type', 'length', 'color', 'measuredAt', 'connectionKey'];
  if (Object.keys(data).some(key => !allowed.includes(key))) return 'Unbekanntes Kabelfeld.';
  for (const key of ['cableId', 'type', 'color', 'connectionKey']) if (data[key] !== undefined && (typeof data[key] !== 'string' || (data[key] as string).length > 255)) return 'Kabelfelder dürfen maximal 255 Zeichen enthalten.';
  if (!String(data.cableId ?? '').trim()) return 'Kabel-ID ist erforderlich.';
  if (data.length !== undefined && (typeof data.length !== 'number' || !Number.isFinite(data.length) || data.length < 0 || data.length > 100_000)) return 'Länge muss zwischen 0 und 100000 Metern liegen.';
  if (data.measuredAt && (typeof data.measuredAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data.measuredAt) || !Number.isFinite(Date.parse(data.measuredAt)))) return 'Messdatum ungültig.';
  return null;
}
