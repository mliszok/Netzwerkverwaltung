import { CONNECTORS } from './catalog';
import { isRecord, type Values } from './validation';
export const ENDPOINT_ATTRIBUTES: Record<string, string[]> = {
  NETWORK: ['speed', 'poeStandard', 'poeLimit'],
  POWER: ['voltage', 'maxCurrent', 'phase', 'group', 'circuit'],
  KVM: ['video', 'keyboard', 'adapter', 'adapterSerial', 'channel'],
  CONSOLE: ['standard', 'baudRate', 'dataBits', 'parity', 'stopBits'],
  TELEPHONY: ['channels', 'provider'],
};
const numeric = new Set([
  'poeLimit',
  'voltage',
  'maxCurrent',
  'channel',
  'baudRate',
  'dataBits',
  'stopBits',
  'channels',
]);
export function endpointErrors(e: Values): string[] {
  if (
    typeof e.name !== 'string' ||
    !e.name.trim() ||
    e.name.length > 100 ||
    e.name.startsWith('~') ||
    !CONNECTORS[String(e.category)]?.includes(String(e.connector)) ||
    !['INPUT', 'OUTPUT', 'BIDIRECTIONAL'].includes(String(e.direction)) ||
    typeof e.role !== 'string' ||
    e.role.length > 100 ||
    !isRecord(e.attributes) ||
    JSON.stringify(e.attributes).length > 8000
  )
    return ['Ungültiger Anschluss.'];
  const errors: string[] = [];
  for (const [key, value] of Object.entries(e.attributes)) {
    if (
      !ENDPOINT_ATTRIBUTES[String(e.category)]?.includes(key) ||
      !['string', 'number', 'boolean'].includes(typeof value) ||
      (typeof value === 'string' && value.length > 500)
    )
      errors.push(`Ungültige Anschlussangabe: ${key}.`);
    if (
      numeric.has(key) &&
      value !== '' &&
      (typeof value === 'boolean' || !Number.isFinite(Number(value)) || Number(value) < 0)
    )
      errors.push(`${key}: nichtnegative Zahl erforderlich.`);
  }
  return errors;
}
export function connectionError(a: Values, b: Values): string | null {
  if (a.category !== b.category || (a.direction === b.direction && a.direction !== 'BIDIRECTIONAL'))
    return 'Anschlussfunktion oder Richtung passen nicht zusammen.';
  const connectors = [String(a.connector), String(b.connector)].sort().join('|');
  const compatible =
    a.connector === b.connector ||
    ['C13|C14', 'C19|C20'].includes(connectors) ||
    (a.category === 'NETWORK' &&
      ['SFP', 'SFP+', 'SFP28', 'LC', 'SC', 'QSFP', 'QSFP28'].includes(String(a.connector)) &&
      ['SFP', 'SFP+', 'SFP28', 'LC', 'SC', 'QSFP', 'QSFP28'].includes(String(b.connector))) ||
    a.connector === 'Sonstige' ||
    b.connector === 'Sonstige';
  if (!compatible)
    return 'Anschlussformen passen nicht zusammen. Einen passenden Adapter oder Konverter als eigene Gegenstelle dokumentieren.';
  return null;
}
